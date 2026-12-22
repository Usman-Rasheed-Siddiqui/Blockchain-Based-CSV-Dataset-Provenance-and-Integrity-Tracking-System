from unittest.mock import patch

from django.conf import settings
from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from registry import chain, csvtools
from registry.models import Alert, Dataset, Researcher, RowHash
from registry.views import CheckThrottle, RegisterThrottle

from .test_helpers import csv_bytes, fake_receipt, make_dataset, upload

URL = "/api/datasets/"
CHECK = "/api/datasets/check/"


class Base(TestCase):
    def setUp(self):
        cache.clear()  # the rate limits live in the cache
        self.ali = Researcher.objects.create(google_sub="a", email="ali@example.com", full_name="Ali")
        self.sara = Researcher.objects.create(google_sub="s", email="sara@example.com", full_name="Sara")
        self.omar = Researcher.objects.create(google_sub="o", email="omar@example.com", full_name="Omar")
        self.client = APIClient()
        self.client.force_authenticate(self.sara)  # Sara is the one registering
        patcher = patch("registry.views.chain.register_dataset", return_value=fake_receipt())
        self.chain = patcher.start()
        self.addCleanup(patcher.stop)

    def register(self, ids, name="Weather", description="daily", **extra):
        return self.client.post(
            URL,
            {"file": upload(csv_bytes(ids)), "name": name, "description": description, **extra},
            format="multipart",
        )

    def check(self, ids, **extra):
        return self.client.post(CHECK, {"file": upload(csv_bytes(ids)), **extra}, format="multipart")


class RegisterBasics(Base):
    def test_must_be_signed_in(self):
        anon = APIClient()
        self.assertEqual(anon.post(URL, {"file": upload(csv_bytes(range(30))), "name": "x"}, format="multipart").status_code, 403)
        self.assertEqual(anon.post(CHECK, {"file": upload(csv_bytes(range(30)))}, format="multipart").status_code, 403)
        self.chain.assert_not_called()

    def test_registers_a_new_dataset_from_the_uploaded_csv(self):
        data = csv_bytes(range(40))
        res = self.client.post(
            URL, {"file": upload(data), "name": "  Weather  ", "description": "daily"}, format="multipart"
        )
        self.assertEqual(res.status_code, 201, res.content)
        d = Dataset.objects.get()
        self.assertEqual((d.owner, d.name, d.row_count), (self.sara, "Weather", 40))
        self.assertEqual(d.file_hash, csvtools.file_fingerprint(data))  # worked out by the SERVER
        self.assertEqual(RowHash.objects.filter(dataset=d).count(), 40)
        self.assertEqual(d.registered_at.timestamp(), 1700000123)  # the time the CHAIN recorded
        args, kwargs = self.chain.call_args
        self.assertEqual(args[0], d.file_hash)
        self.assertEqual((kwargs["parent_hash"], kwargs["row_count"]), (chain.ZERO_HASH, 40))
        self.assertEqual(Alert.objects.count(), 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_the_csv_itself_is_not_kept_anywhere_in_the_database(self):
        self.register(range(25))
        row_bytes = b"".join(bytes(r.row_hash) for r in RowHash.objects.all())
        self.assertNotIn(b"City", row_bytes)
        self.assertTrue(all(len(bytes(r.row_hash)) == 32 for r in RowHash.objects.all()))

    def test_repeated_rows_are_stored_once(self):
        data = b"id,city\n" + b"1,A\n" * 5 + b"2,B\n"
        res = self.client.post(URL, {"file": upload(data), "name": "Dups"}, format="multipart")
        self.assertEqual(res.status_code, 201, res.content)
        d = Dataset.objects.get()
        self.assertEqual((d.row_count, RowHash.objects.filter(dataset=d).count()), (6, 2))

    def test_bad_requests_are_refused_and_nothing_is_touched(self):
        good = upload(csv_bytes(range(30)))
        cases = [
            {"name": "no file"},
            {"file": good, "name": ""},
            {"file": upload(csv_bytes(range(30))), "name": "   "},
            {"file": upload(csv_bytes(range(30))), "name": "x" * (chain.MAX_NAME + 1)},
            {"file": upload(csv_bytes(range(30))), "name": "ok", "description": "x" * (chain.MAX_DESCRIPTION + 1)},
            {"file": upload(csv_bytes(range(30))), "name": "ok", "parent_hash": "nope"},
            {"file": upload(b"id,city\n"), "name": "header only"},
            {"file": upload(csv_bytes(range(30))), "name": "ok", "parent_hash": "0x" + "11" * 32},
        ]
        for payload in cases:
            res = self.client.post(URL, payload, format="multipart")
            self.assertEqual(res.status_code, 400, payload)
            self.assertIn("detail", res.json())
        self.chain.assert_not_called()
        self.assertEqual((Dataset.objects.count(), RowHash.objects.count()), (0, 0))

    @override_settings(CSV_MAX_BYTES=200)
    def test_file_too_big(self):
        res = self.register(range(100))
        self.assertEqual(res.status_code, 400)
        self.assertIn("too big", res.json()["detail"])

    def test_exact_same_file_is_a_duplicate(self):
        make_dataset(self.ali, range(30), "Ali's")
        res = self.register(range(30))
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.json()["code"], "duplicate")
        self.assertEqual(res.json()["existing"]["name"], "Ali's")
        self.chain.assert_not_called()

    def test_duplicate_found_only_by_the_chain(self):
        self.chain.side_effect = chain.ChainError("Dataset already registered", "exists")
        res = self.register(range(30))
        self.assertEqual((res.status_code, res.json()["code"]), (409, "duplicate"))
        self.assertEqual(Dataset.objects.count(), 0)

    def test_chain_down_saves_nothing(self):
        self.chain.side_effect = chain.ChainError("Could not reach the blockchain. Please try again.", "unavailable")
        res = self.register(range(30))
        self.assertEqual(res.status_code, 503)
        self.assertEqual((Dataset.objects.count(), RowHash.objects.count()), (0, 0))

    def test_database_failure_after_chain_success_is_reported_and_rolled_back(self):
        with patch("registry.views.RowHash.objects.bulk_create", side_effect=RuntimeError("db down")):
            with self.assertLogs("registry.views", level="ERROR") as logs:
                res = self.register(range(30))
        self.assertEqual(res.status_code, 500)
        self.assertIn("registered on the blockchain", res.json()["detail"])
        self.assertEqual(Dataset.objects.count(), 0)  # no half-saved dataset
        self.assertIn("tx=", logs.output[0])  # logged, so it can be repaired by hand

    def test_rate_limits(self):
        with patch.object(RegisterThrottle, "get_rate", return_value="2/hour"):
            codes = [self.register(range(i * 100, i * 100 + 30)).status_code for i in range(3)]
        self.assertEqual(codes, [201, 201, 429])
        with patch.object(CheckThrottle, "get_rate", return_value="1/hour"):
            codes = [self.check(range(900, 930)).status_code for _ in range(2)]
        self.assertEqual(codes, [200, 429])

    def test_appears_in_my_datasets(self):
        self.register(range(30))
        item = self.client.get("/api/datasets/mine/").json()["datasets"][0]
        self.assertEqual((item["name"], item["tx_hash"]), ("Weather", "0x" + "ee" * 32))


class SeventyPercentRule(Base):
    """A new file that shares >= 70% of its rows with an existing dataset must be a version."""

    def setUp(self):
        super().setUp()
        self.original = make_dataset(self.ali, range(100), "Weather")  # Ali's, 100 rows

    def test_70_percent_exactly_must_be_a_version(self):
        res = self.register(range(30, 130))  # shares 70 of 100
        self.assertEqual(res.status_code, 409, res.content)
        body = res.json()
        self.assertEqual(body["code"], "version_required")
        self.assertEqual(body["match"]["percent"], 70.0)
        self.assertEqual((body["match"]["name"], body["match"]["owner_name"]), ("Weather", "Ali"))
        self.assertEqual(body["match"]["file_hash"], self.original.file_hash)
        self.assertNotIn("ali@example.com", res.content.decode())
        self.chain.assert_not_called()

    def test_69_percent_is_an_independent_dataset(self):
        res = self.register(range(31, 131))  # shares 69 of 100
        self.assertEqual(res.status_code, 201, res.content)
        self.assertIsNone(Dataset.objects.get(name="Weather", owner=self.sara).parent)
        self.assertEqual(Alert.objects.count(), 0)

    def test_adding_many_rows_to_someones_dataset_is_caught_too(self):
        # 100 old rows + 400 new ones: only 20% of the NEW file, but 100% of the old one
        res = self.register(range(500))
        self.assertEqual((res.status_code, res.json()["code"]), (409, "version_required"))

    def test_removing_rows_from_someones_dataset_is_caught_too(self):
        res = self.register(range(0, 80))  # 80 of Ali's rows, nothing else
        self.assertEqual((res.status_code, res.json()["code"]), (409, "version_required"))

    def test_tiny_files_are_never_compared(self):
        small = make_dataset(self.ali, range(10), "Tiny")
        res = self.register(range(1, 11))  # shares 9 of 10 rows, but fewer than 20 unique rows
        self.assertEqual(res.status_code, 201, res.content)
        self.assertIsNone(Dataset.objects.get(owner=self.sara).parent)
        self.assertTrue(small.id)

    def test_header_alone_does_not_count_as_a_match(self):
        other = csv_bytes(range(1000, 1040))  # same header "id,city,temp", completely different rows
        res = self.client.post(URL, {"file": upload(other), "name": "Other"}, format="multipart")
        self.assertEqual(res.status_code, 201, res.content)

    def test_your_own_near_copy_must_also_be_a_version(self):
        self.client.force_authenticate(self.ali)
        res = self.register(range(5, 105))
        self.assertEqual((res.status_code, res.json()["code"]), (409, "version_required"))
        self.assertTrue(res.json()["match"]["mine"])

    def test_check_endpoint_says_what_would_happen_and_saves_nothing(self):
        new = self.check(range(300, 340)).json()
        self.assertEqual((new["status"], new["can_register"], new["row_count"]), ("new", True, 40))
        must = self.check(range(30, 130)).json()
        self.assertEqual((must["status"], must["can_register"], must["match"]["percent"]), ("version_required", False, 70.0))
        dup = self.check(range(100)).json()
        self.assertEqual((dup["status"], dup["existing"]["name"]), ("duplicate", "Weather"))
        ok = self.check(range(30, 130), parent_hash=self.original.file_hash).json()
        self.assertEqual((ok["status"], ok["can_register"], ok["parent"]["percent"]), ("version", True, 70.0))
        self.chain.assert_not_called()
        self.assertEqual(Dataset.objects.count(), 1)


class Versions(Base):
    def setUp(self):
        super().setUp()
        self.v1 = make_dataset(self.ali, range(100), "Weather", day=0)

    def test_registering_a_version_of_someone_elses_dataset(self):
        res = self.register(range(10, 110), name="Weather v2", parent_hash=self.v1.file_hash)  # 90% shared
        self.assertEqual(res.status_code, 201, res.content)
        v2 = Dataset.objects.get(name="Weather v2")
        self.assertEqual((v2.parent, v2.owner, v2.similar_to), (self.v1, self.sara, self.v1))
        self.assertEqual(float(v2.similarity_percent), 90.0)
        self.assertEqual(self.chain.call_args.kwargs["parent_hash"], self.v1.file_hash)

    def test_the_original_owner_gets_an_alert_and_an_email(self):
        self.register(range(10, 110), name="Weather v2", parent_hash=self.v1.file_hash)
        alert = Alert.objects.get()
        self.assertEqual((alert.recipient, alert.original_dataset, alert.shared_rows), (self.ali, self.v1, 90))
        self.assertEqual(float(alert.overlap_percent), 90.0)
        self.assertIsNotNone(alert.emailed_at)
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["ali@example.com"])
        self.assertIn("Sara", message.body)
        self.assertIn("90%", message.body)
        self.assertNotIn("sara@example.com", message.subject + message.body)  # never her email

    def test_only_the_owner_of_the_original_is_told(self):
        v2 = make_dataset(self.sara, range(10, 110), "Weather v2", parent=self.v1, day=1)  # Sara's version
        self.client.force_authenticate(self.omar)
        res = self.register(range(20, 120), name="Weather v3", parent_hash=v2.file_hash)  # Omar adds a version
        self.assertEqual(res.status_code, 201, res.content)
        told = {(a.recipient.full_name, a.original_dataset.name) for a in Alert.objects.all()}
        self.assertEqual(told, {("Ali", "Weather")})  # v1's owner; every version is based on v1
        self.assertEqual([m.to[0] for m in mail.outbox], ["ali@example.com"])

    def test_your_own_new_version_tells_nobody(self):
        self.client.force_authenticate(self.ali)
        res = self.register(range(10, 110), name="Weather v2", parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual((Alert.objects.count(), len(mail.outbox)), (0, 0))

    def test_you_may_change_your_own_dataset_by_a_lot_and_still_call_it_a_version(self):
        self.client.force_authenticate(self.ali)
        res = self.register([*range(0, 25), *range(500, 575)], name="Weather rebuilt", parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 201, res.content)  # only 25% shared: allowed for your own dataset
        self.assertEqual(Dataset.objects.get(name="Weather rebuilt").parent, self.v1)

    def test_even_your_own_dataset_cannot_get_an_unrelated_file_as_a_version(self):
        self.client.force_authenticate(self.ali)
        res = self.register(range(500, 540), name="Not a version", parent_hash=self.v1.file_hash)  # 0% shared
        self.assertEqual(res.status_code, 400)
        self.assertIn("shares only 0.0%", res.json()["detail"])
        self.assertIn("new dataset", res.json()["detail"])
        self.assertEqual(res.json()["code"], "not_related")
        self.chain.assert_not_called()
        self.assertFalse(Dataset.objects.filter(name="Not a version").exists())

    def test_a_version_of_someone_elses_dataset_must_really_be_built_on_it(self):
        res = self.register([*range(0, 40), *range(500, 560)], name="Partly", parent_hash=self.v1.file_hash)  # 40%
        self.assertEqual(res.status_code, 400)
        self.assertIn("at least 70%", res.json()["detail"])
        self.assertIn("40.0%", res.json()["detail"])
        self.chain.assert_not_called()
        self.assertEqual(Alert.objects.count(), 0)

    def test_cannot_launder_someone_elses_data_as_a_version_of_your_own_dataset(self):
        mine = make_dataset(self.sara, range(1000, 1040), "Sara's own")
        res = self.register(range(100), name="Sneaky", parent_hash=mine.file_hash)  # really Ali's data
        # (the file is identical to Ali's dataset, so it is simply a duplicate)
        self.assertEqual(res.status_code, 409)
        res = self.register(range(10, 110), name="Sneaky 2", parent_hash=mine.file_hash)  # 90% of Ali's
        self.assertEqual((res.status_code, res.json()["code"]), (409, "version_required"))
        self.assertEqual(res.json()["match"]["name"], "Weather")

    def test_unknown_parent_is_refused(self):
        res = self.register(range(500, 540), parent_hash="0x" + "11" * 32)
        self.assertEqual(res.status_code, 400)

    def test_an_email_problem_does_not_break_registration(self):
        with patch("registry.mailing.EmailMultiAlternatives.send", side_effect=OSError("smtp down")):
            with self.assertLogs("registry.notify", level="ERROR"):
                res = self.register(range(10, 110), name="Weather v2", parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 201)
        alert = Alert.objects.get()
        self.assertIsNone(alert.emailed_at)  # the in-app alert still exists

    def test_anyone_can_see_the_version_family_without_logging_in(self):
        v2 = make_dataset(self.sara, range(10, 110), "Weather v2", parent=self.v1, day=1)
        v3 = make_dataset(self.omar, range(20, 120), "Weather v3", parent=v2, day=2)
        v2b = make_dataset(self.omar, range(0, 90), "Weather v2 (other branch)", parent=self.v1, day=3)

        anon = APIClient()
        res = anon.get(f"/api/datasets/{v3.file_hash}/versions/")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual((body["version"], body["total"]), (3, 4))
        rows = {v["name"]: v for v in body["versions"]}
        self.assertEqual([v["version"] for v in body["versions"]], [1, 2, 3, 4])
        self.assertEqual(rows["Weather"]["based_on"], None)
        self.assertEqual(rows["Weather v2"]["based_on"], 1)
        self.assertEqual(rows["Weather v3"]["based_on"], 2)
        self.assertEqual(rows["Weather v2 (other branch)"]["based_on"], 1)
        self.assertEqual([v["name"] for v in body["versions"] if v["is_this"]], ["Weather v3"])
        self.assertEqual(rows["Weather v3"]["owner_name"], "Omar")
        self.assertNotIn("@example.com", res.content.decode())
        self.assertFalse(any(v["mine"] for v in body["versions"]))
        self.assertTrue(v2b.id)

        # the same family is seen from any member; the original is v1 of 4
        first = anon.get(f"/api/datasets/{self.v1.file_hash.upper().replace('0X', '0x')}/versions/").json()
        self.assertEqual((first["version"], first["total"]), (1, 4))

    def test_signed_in_users_see_which_versions_are_theirs(self):
        make_dataset(self.sara, range(10, 110), "Weather v2", parent=self.v1, day=1)
        body = self.client.get(f"/api/datasets/{self.v1.file_hash}/versions/").json()
        self.assertEqual({v["name"]: v["mine"] for v in body["versions"]}, {"Weather": False, "Weather v2": True})

    def test_a_dataset_on_its_own_is_version_1_of_1(self):
        body = APIClient().get(f"/api/datasets/{self.v1.file_hash}/versions/").json()
        self.assertEqual((body["version"], body["total"], len(body["versions"])), (1, 1, 1))

    def test_unknown_dataset_is_404(self):
        self.assertEqual(APIClient().get(f"/api/datasets/0x{'22' * 32}/versions/").status_code, 404)


class OriginalHashRule(Base):
    """
    "Register a version" means: give the hash of the original (v1). The server finds
    that dataset's family and compares the file with v1 ONLY. Every version is based
    on v1, so a family cannot drift away from it.
    """

    def setUp(self):
        super().setUp()
        self.v1 = make_dataset(self.ali, range(100), "Weather", day=0)  # Ali's original
        self.v2 = make_dataset(self.omar, range(10, 110), "Weather v2", parent=self.v1, day=1)  # Omar's version

    def test_a_version_is_based_on_the_original_and_compared_with_it_only(self):
        res = self.register(range(15, 115), name="Weather v3", parent_hash=self.v1.file_hash)  # 85% of v1
        self.assertEqual(res.status_code, 201, res.content)
        v3 = Dataset.objects.get(name="Weather v3")
        self.assertEqual(v3.parent, self.v1)  # v1, although it is 95% like v2
        self.assertEqual(self.chain.call_args.kwargs["parent_hash"], self.v1.file_hash)
        self.assertEqual(res.json()["version"], 3)
        self.assertEqual({a.recipient.full_name for a in Alert.objects.all()}, {"Ali"})  # only v1's owner

    def test_any_hash_of_the_family_leads_to_the_original(self):
        res = self.register(range(15, 115), name="Weather v3", parent_hash=self.v2.file_hash)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Dataset.objects.get(name="Weather v3").parent, self.v1)

    def test_being_close_to_a_later_version_is_not_enough(self):
        # 20% of v1 but 30% of v2: it only counts against v1
        res = self.register(range(80, 180), name="Drift", parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()["code"], "not_related")
        self.assertIn("original (v1)", res.json()["detail"])
        self.assertIn("20.0%", res.json()["detail"])
        self.chain.assert_not_called()

    def test_a_family_cannot_drift_away_from_v1_step_by_step(self):
        self.client.force_authenticate(self.ali)  # Ali owns v1, so 20% of v1 is enough for him
        step1 = self.register([*range(0, 30), *range(1000, 1070)], name="Step 1", parent_hash=self.v1.file_hash)
        self.assertEqual(step1.status_code, 201, step1.content)  # 30% of v1
        # 100% of Step 1's new rows, but only 10% of v1: not accepted, Step 1 is not a yardstick
        step2 = self.register([*range(0, 10), *range(1000, 1090)], name="Step 2", parent_hash=self.v1.file_hash)
        self.assertEqual((step2.status_code, step2.json()["code"]), (400, "not_related"))
        self.assertFalse(Dataset.objects.filter(name="Step 2").exists())

    def test_register_new_has_no_way_around_the_rule_and_suggests_the_original(self):
        res = self.register(range(15, 115))  # no parent_hash: "register a new dataset"
        self.assertEqual((res.status_code, res.json()["code"]), (409, "version_required"))
        body = res.json()
        self.assertEqual((body["match"]["name"], body["match"]["version"]), ("Weather", 1))
        self.assertEqual((body["original"]["file_hash"], body["original"]["version"]), (self.v1.file_hash, 1))
        self.chain.assert_not_called()

    def test_check_tells_the_version_and_the_number_it_will_get(self):
        body = self.check(range(15, 115), parent_hash=self.v1.file_hash).json()
        self.assertEqual((body["status"], body["can_register"], body["next_version"]), ("version", True, 3))
        self.assertEqual((body["parent"]["name"], body["parent"]["version"]), ("Weather", 1))
        self.assertEqual(body["parent"]["percent"], 85.0)
        self.assertEqual((body["original"]["name"], body["original"]["version"]), ("Weather", 1))

    def test_unknown_original_hash(self):
        res = self.register(range(15, 115), parent_hash="0x" + "11" * 32)
        self.assertEqual(res.status_code, 400)
        self.assertIn("original", res.json()["detail"])

    def test_a_file_that_is_not_built_on_the_family_is_refused(self):
        res = self.register(range(500, 560), name="Unrelated", parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 400)
        self.assertIn("at least 70%", res.json()["detail"])  # Sara has no version in this family
        self.chain.assert_not_called()

    def test_the_same_file_is_a_new_dataset_when_registered_without_the_original(self):
        res = self.register(range(500, 560), name="Fresh")  # unrelated, "register a new dataset"
        self.assertEqual(res.status_code, 201, res.content)
        self.assertIsNone(Dataset.objects.get(name="Fresh").parent)

    def test_the_owner_of_v1_needs_only_20_percent_of_it(self):
        self.client.force_authenticate(self.ali)
        res = self.register([*range(0, 40), *range(1000, 1060)], name="Ali's rework", parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 201, res.content)  # 40% of v1
        self.assertEqual(Dataset.objects.get(name="Ali's rework").parent, self.v1)

    def test_owning_a_later_version_gives_no_discount(self):
        self.client.force_authenticate(self.omar)  # Omar owns v2, but not the original
        res = self.register([*range(0, 40), *range(1000, 1060)], name="Omar's rework", parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 400)  # 40% of v1: anyone but the owner of v1 needs 70%
        self.assertIn("at least 70%", res.json()["detail"])
        self.assertIn("new dataset", res.json()["detail"])

    def test_one_proper_version_does_not_unlock_loose_ones(self):
        ok = self.register(range(15, 115), name="Proper", parent_hash=self.v1.file_hash)  # Sara, 85% of v1
        self.assertEqual(ok.status_code, 201, ok.content)
        loose = self.register(range(80, 180), name="Loose", parent_hash=self.v1.file_hash)  # 20% of v1
        self.assertEqual((loose.status_code, loose.json()["code"]), (400, "not_related"))

    def test_the_minimum_is_exactly_twenty_percent(self):
        self.client.force_authenticate(self.ali)
        low = self.register([*range(0, 19), *range(2000, 2081)], name="19", parent_hash=self.v1.file_hash)
        self.assertEqual(low.status_code, 400)
        ok = self.register([*range(0, 20), *range(2000, 2080)], name="20", parent_hash=self.v1.file_hash)
        self.assertEqual(ok.status_code, 201, ok.content)

    def test_check_tells_the_researcher_before_anything_is_written(self):
        res = self.check(range(500, 560), parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()["code"], "not_related")

    def test_a_file_that_is_already_registered_on_its_own_can_not_become_a_version(self):
        separate = make_dataset(self.sara, range(1000, 1100), "Separate")  # its own family
        for hash_given in (self.v1.file_hash, self.v2.file_hash, None):
            res = self.register(range(1000, 1100), name="Copy", **({"parent_hash": hash_given} if hash_given else {}))
            self.assertEqual((res.status_code, res.json()["code"]), (409, "duplicate"), hash_given)
            self.assertEqual(res.json()["existing"]["file_hash"], separate.file_hash)
        self.chain.assert_not_called()
        self.assertFalse(Dataset.objects.filter(name="Copy").exists())

    def test_a_hash_from_one_family_cannot_hide_a_match_with_another_family(self):
        other = make_dataset(self.sara, range(1000, 1100), "Elsewhere")  # a different family
        self.client.force_authenticate(self.omar)
        res = self.register(range(1000, 1090), name="Sneaky", parent_hash=self.v1.file_hash)  # really Sara's data
        self.assertEqual((res.status_code, res.json()["code"]), (409, "version_required"))
        self.assertEqual(res.json()["original"]["file_hash"], other.file_hash)
