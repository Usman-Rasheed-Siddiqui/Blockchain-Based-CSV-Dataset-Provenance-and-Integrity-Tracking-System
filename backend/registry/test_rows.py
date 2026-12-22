"""The public row list, the Merkle root, and "what changed" for the owner of v1."""

from django.utils import timezone
from rest_framework.test import APIClient
from web3 import Web3

from registry import chain, csvtools, merkle
from registry.models import Dataset, RowHash

from .test_helpers import csv_bytes, fake_receipt, make_dataset
from .test_register import Base, upload


def keccak(b: bytes) -> bytes:
    return bytes(Web3.keccak(b))


class MerkleTree(Base):
    def test_one_leaf_is_its_own_root(self):
        leaf = keccak(b"a")
        self.assertEqual(merkle.merkle_root([leaf]), leaf)

    def test_two_leaves_hash_the_smaller_first(self):
        a, b = sorted([keccak(b"a"), keccak(b"b")])
        self.assertEqual(merkle.merkle_root([b, a]), keccak(a + b))

    def test_odd_leaf_moves_up_unchanged(self):
        a, b, c = sorted([keccak(b"a"), keccak(b"b"), keccak(b"c")])
        pair = keccak(a + b)
        low, high = sorted([pair, c])
        self.assertEqual(merkle.merkle_root([c, a, b]), keccak(low + high))

    def test_order_of_leaves_does_not_matter_and_a_change_does(self):
        leaves = [keccak(bytes([i])) for i in range(9)]
        self.assertEqual(merkle.merkle_root(leaves), merkle.merkle_root(list(reversed(leaves))))
        self.assertNotEqual(merkle.merkle_root(leaves), merkle.merkle_root(leaves[:-1] + [keccak(b"x")]))

    def test_empty_list_is_refused(self):
        with self.assertRaises(ValueError):
            merkle.merkle_root([])


class PublicFingerprints(Base):
    def test_same_row_same_salt_gives_the_same_fingerprint_even_with_extra_spaces(self):
        salt = b"\x01" * 16
        self.assertEqual(
            csvtools.public_fingerprint(salt, ["a", " b"]), csvtools.public_fingerprint(salt, ["a ", "b"])
        )

    def test_another_salt_gives_another_fingerprint(self):
        cells = ["2025-03-01", "Karachi", "33"]
        self.assertNotEqual(
            csvtools.public_fingerprint(b"\x01" * 16, cells), csvtools.public_fingerprint(b"\x02" * 16, cells)
        )

    def test_only_made_when_asked(self):
        data = csv_bytes(range(30))
        self.assertIsNone(csvtools.analyze(data).public_rows)
        with_salt = csvtools.analyze(data, b"\x01" * 16)
        self.assertEqual(len(with_salt.public_rows), with_salt.unique_rows)
        self.assertEqual([i for i, _ in with_salt.public_rows], [i for i, _ in with_salt.rows])


class RegisterWithPublicRows(Base):
    def test_ticking_the_box_publishes_the_rows_and_writes_the_root_to_the_chain(self):
        res = self.register(range(30), rows_public="true")
        self.assertEqual(res.status_code, 201, res.content)
        d = Dataset.objects.get()
        self.assertTrue(d.rows_public)
        self.assertRegex(d.public_salt, r"^0x[0-9a-f]{32}$")
        self.assertEqual(RowHash.objects.filter(dataset=d, public_hash__isnull=False).count(), 30)
        sent = self.chain.call_args.kwargs["merkle_root"]
        self.assertEqual(sent, d.merkle_root)
        self.assertNotEqual(sent, chain.ZERO_HASH)

    def test_without_the_box_nothing_is_published(self):
        self.assertEqual(self.register(range(30)).status_code, 201)
        d = Dataset.objects.get()
        self.assertFalse(d.rows_public)
        self.assertEqual((d.public_salt, d.merkle_root), ("", ""))
        self.assertEqual(self.chain.call_args.kwargs["merkle_root"], chain.ZERO_HASH)
        self.assertEqual(RowHash.objects.filter(dataset=d, public_hash__isnull=False).count(), 0)

    def test_each_dataset_gets_its_own_salt(self):
        self.register(range(30), rows_public="true")
        self.register(range(100, 130), name="Other", rows_public="true")
        salts = set(Dataset.objects.values_list("public_salt", flat=True))
        self.assertEqual(len(salts), 2)

    def test_the_list_checks_out_against_the_root_and_matches_what_a_browser_would_work_out(self):
        self.register(range(30), rows_public="true")
        d = Dataset.objects.get()
        body = APIClient().get(f"/api/datasets/{d.file_hash}/rows/").json()
        hashes = [bytes.fromhex(h[2:]) for h in body["hashes"]]
        self.assertEqual(hashes, sorted(hashes))
        self.assertEqual("0x" + merkle.merkle_root(hashes).hex(), body["merkle_root"])
        # what a browser works out for the first row, with the published salt
        salt = bytes.fromhex(body["salt"][2:])
        first_row = csvtools.public_fingerprint(salt, ["0", "City0", "0"])
        self.assertIn(first_row, hashes)

    def test_rows_endpoint_is_closed_when_the_owner_did_not_allow_it(self):
        self.register(range(30))
        d = Dataset.objects.get()
        res = APIClient().get(f"/api/datasets/{d.file_hash}/rows/")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()["code"], "not_public")

    def test_rows_endpoint_unknown_dataset(self):
        self.assertEqual(APIClient().get("/api/datasets/0x" + "ab" * 32 + "/rows/").status_code, 404)

    def test_the_rows_flag_is_in_the_profile_and_version_list(self):
        self.register(range(30), rows_public="true")
        d = Dataset.objects.get()
        self.assertTrue(self.client.get("/api/datasets/mine/").json()["datasets"][0]["rows_public"])
        v = self.client.get(f"/api/datasets/{d.file_hash}/versions/").json()["versions"][0]
        self.assertTrue(v["rows_public"])


class OwnerOfV1SeesChanges(Base):
    """Ali owns v1 (rows 0-99). Sara registers a version with rows 10-109 and says NO to public rows."""

    def setUp(self):
        super().setUp()
        self.chain.return_value = fake_receipt(registered_at=int(timezone.now().timestamp()))  # after v1
        self.v1 = make_dataset(self.ali, range(100), "Weather", day=0)
        res = self.register(range(10, 110), name="Weather v2", parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 201, res.content)
        self.v2 = Dataset.objects.get(name="Weather v2")
        self.assertFalse(self.v2.rows_public)
        self.ali_client = APIClient()
        self.ali_client.force_authenticate(self.ali)

    def changes(self, client, dataset=None):
        return client.get(f"/api/datasets/{(dataset or self.v2).file_hash}/changes/")

    def test_the_owner_of_v1_sees_which_rows_even_though_the_maker_said_no(self):
        res = self.changes(self.ali_client)
        self.assertEqual(res.status_code, 200, res.content)
        body = res.json()
        self.assertEqual((body["version"], body["shared"], body["percent"]), (2, 90, 90.0))
        self.assertEqual((body["added_count"], body["removed_count"]), (10, 10))
        # row numbers as a spreadsheet shows them (header = row 1)
        self.assertEqual(body["removed_rows"], list(range(2, 12)))  # rows 0-9 of v1 are gone
        self.assertEqual(body["added_rows"], list(range(92, 102)))  # the last 10 rows of the new file
        self.assertFalse(body["truncated"])

    def who(self):
        """(v1 owner, maker of v2, another researcher, visitor)"""
        omar = APIClient()
        omar.force_authenticate(self.omar)
        return self.ali_client, self.client, omar, APIClient()

    def allow(self, v1, v2):
        Dataset.objects.filter(id=self.v1.id).update(rows_public=v1)
        Dataset.objects.filter(id=self.v2.id).update(rows_public=v2)

    def expect(self, *allowed):
        clients = self.who()
        self.assertEqual([self.changes(c).status_code == 200 for c in clients], list(allowed))
        # the version list shows the button to exactly the same people
        flags = [
            c.get(f"/api/datasets/{self.v1.file_hash}/versions/").json()["versions"][1]["can_see_changes"]
            for c in clients
        ]
        self.assertEqual(flags, list(allowed))

    def test_when_v1_said_no_only_the_owner_of_v1_sees_it(self):
        self.allow(v1=False, v2=False)
        self.expect(True, False, False, False)
        res = self.changes(self.client)  # Sara, who made the version
        self.assertEqual(res.status_code, 403)
        self.assertIn("original (v1)", res.json()["detail"])

    def test_when_v1_said_no_a_version_marked_public_stays_closed(self):
        self.allow(v1=False, v2=True)
        self.expect(True, False, False, False)
        res = APIClient().get(f"/api/datasets/{self.v2.file_hash}/rows/")
        self.assertEqual(res.status_code, 403)

    def test_when_v1_said_yes_the_maker_sees_their_own_version(self):
        self.allow(v1=True, v2=False)
        self.expect(True, True, False, False)
        self.assertIn("this version", self.changes(APIClient()).json()["detail"])

    def test_when_both_said_yes_everyone_sees_it(self):
        self.allow(v1=True, v2=True)
        self.expect(True, True, True, True)

    def test_the_maker_of_one_version_does_not_see_another_persons_version(self):
        self.allow(v1=True, v2=False)
        v3 = make_dataset(self.omar, range(5, 105), "Weather v3", parent=self.v1, day=31)
        self.assertEqual(self.changes(self.client, v3).status_code, 403)  # Sara made v2, not v3

    def test_v1_itself_has_nothing_to_compare(self):
        self.assertEqual(self.changes(self.ali_client, self.v1).status_code, 400)

    def test_unknown_dataset(self):
        res = self.ali_client.get("/api/datasets/0x" + "cd" * 32 + "/changes/")
        self.assertEqual(res.status_code, 404)

    def test_works_for_a_later_version_too_and_always_compares_with_v1(self):
        res = self.register(range(50, 150), name="Weather v3", parent_hash=self.v1.file_hash)
        # Sara is not v1's owner, so this must be 70% of v1: only 50% shared -> refused
        self.assertEqual(res.status_code, 400)
        v3 = make_dataset(self.omar, range(5, 105), "Weather v3", parent=self.v1, day=31)  # registered after v2
        body = self.changes(self.ali_client, v3).json()
        self.assertEqual((body["version"], body["added_count"], body["removed_count"]), (3, 5, 5))

    def test_a_version_cannot_be_made_public_when_v1_said_no(self):
        before = Dataset.objects.count()
        self.chain.reset_mock()
        res = self.register(range(12, 112), name="Loud v3", parent_hash=self.v1.file_hash, rows_public="true")
        self.assertEqual(res.status_code, 400, res.content)
        self.assertEqual(res.json()["code"], "rows_not_allowed")
        self.assertEqual(Dataset.objects.count(), before)
        self.chain.assert_not_called()

    def test_a_version_can_be_made_public_when_v1_said_yes(self):
        Dataset.objects.filter(id=self.v1.id).update(rows_public=True)
        res = self.register(range(12, 112), name="Loud v3", parent_hash=self.v1.file_hash, rows_public="true")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertTrue(Dataset.objects.get(name="Loud v3").rows_public)

    def test_the_check_says_whether_a_version_may_be_made_public(self):
        for allowed in (False, True):
            Dataset.objects.filter(id=self.v1.id).update(rows_public=allowed)
            res = self.client.post(
                "/api/datasets/check/",
                {"file": upload(csv_bytes(range(13, 113))), "parent_hash": self.v1.file_hash},
                format="multipart",
            )
            self.assertEqual(res.json()["rows_public_allowed"], allowed, res.content)

    def test_version_list_shows_counts_to_everyone_and_the_button_flag_only_to_v1_owner(self):
        for who, expect in ((APIClient(), False), (self.client, False), (self.ali_client, True)):
            body = who.get(f"/api/datasets/{self.v1.file_hash}/versions/").json()
            v1, v2 = body["versions"]
            self.assertIsNone(v1["change"])
            self.assertEqual(v2["change"], {"shared": 90, "added": 10, "removed": 10, "percent": 90.0})
            self.assertFalse(v1["can_see_changes"])
            self.assertEqual(v2["can_see_changes"], expect)
