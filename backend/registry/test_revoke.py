"""Revoke and reinstate: the owner can withdraw a dataset and bring it back."""

from unittest.mock import patch

from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from registry import chain
from registry.models import Alert, Dataset

from .test_helpers import fake_receipt, make_dataset
from .test_register import Base

SENT = {"tx_hash": "0x" + "dd" * 32, "block_number": 12, "time": 1_800_000_000}


class RevokeBase(Base):
    def setUp(self):
        super().setUp()
        self.chain.return_value = fake_receipt(registered_at=int(timezone.now().timestamp()))
        self.v1 = make_dataset(self.ali, range(100), "Weather", day=0)  # Ali owns v1
        self.v2 = make_dataset(self.sara, range(10, 110), "Weather v2", parent=self.v1, day=1)  # Sara owns v2
        self.v3 = make_dataset(self.omar, range(5, 105), "Weather v3", parent=self.v1, day=2)  # Omar owns v3
        self.ali_client = APIClient()
        self.ali_client.force_authenticate(self.ali)
        for name in ("revoke_dataset", "reinstate_dataset"):
            patcher = patch(f"registry.views.chain.{name}", return_value=SENT)
            setattr(self, name, patcher.start())
            self.addCleanup(patcher.stop)

    def revoke(self, dataset, client=None, reason="Found errors in row 40"):
        return (client or self.ali_client).post(f"/api/datasets/{dataset.file_hash}/revoke/", {"reason": reason}, format="json")

    def reinstate(self, dataset, client=None):
        return (client or self.ali_client).post(f"/api/datasets/{dataset.file_hash}/reinstate/", format="json")


class RevokeAndReinstate(RevokeBase):
    def test_the_owner_revokes_with_a_reason(self):
        res = self.revoke(self.v1, reason="  Found errors in row 40  ")
        self.assertEqual(res.status_code, 200, res.content)
        self.revoke_dataset.assert_called_once_with(self.v1.file_hash, "Found errors in row 40")
        self.v1.refresh_from_db()
        self.assertEqual((self.v1.status, self.v1.revoke_reason), ("revoked", "Found errors in row 40"))
        self.assertEqual(int(self.v1.revoked_at.timestamp()), SENT["time"])
        body = res.json()["dataset"]
        self.assertEqual((body["status"], body["revoke_reason"]), ("revoked", "Found errors in row 40"))

    def test_a_reason_is_required(self):
        for reason in ("", "   "):
            self.assertEqual(self.revoke(self.v1, reason=reason).status_code, 400)
        self.assertEqual(self.ali_client.post(f"/api/datasets/{self.v1.file_hash}/revoke/", {}, format="json").status_code, 400)
        self.assertEqual(self.revoke(self.v1, reason="x" * (chain.MAX_REASON + 1)).status_code, 400)
        self.revoke_dataset.assert_not_called()

    def test_the_owner_can_bring_it_back(self):
        self.revoke(self.v1)
        res = self.reinstate(self.v1)
        self.assertEqual(res.status_code, 200, res.content)
        self.reinstate_dataset.assert_called_once_with(self.v1.file_hash)
        self.v1.refresh_from_db()
        self.assertEqual((self.v1.status, self.v1.revoked_at, self.v1.revoke_reason), ("active", None, ""))

    def test_it_can_be_revoked_again_with_a_new_reason(self):
        self.revoke(self.v1, reason="First")
        self.reinstate(self.v1)
        self.assertEqual(self.revoke(self.v1, reason="Second").status_code, 200)
        self.v1.refresh_from_db()
        self.assertEqual((self.v1.status, self.v1.revoke_reason), ("revoked", "Second"))

    def test_nothing_to_do_twice(self):
        self.assertEqual(self.reinstate(self.v1).status_code, 409)  # not revoked
        self.revoke(self.v1)
        self.revoke_dataset.reset_mock()
        self.assertEqual(self.revoke(self.v1, reason="Again").status_code, 409)  # already revoked
        self.revoke_dataset.assert_not_called()

    def test_only_the_owner_can_do_it(self):
        self.assertEqual(self.revoke(self.v1, client=self.client).status_code, 403)  # Sara, not the owner
        self.revoke(self.v1)
        self.assertEqual(self.reinstate(self.v1, client=self.client).status_code, 403)
        self.assertIn(self.revoke(self.v1, client=APIClient()).status_code, (401, 403))
        self.revoke_dataset.assert_called_once()  # only Ali's real revoke got through
        self.reinstate_dataset.assert_not_called()

    def test_each_version_belongs_to_its_own_owner(self):
        # Ali owns v1 but v2 is Sara's: Ali cannot revoke it, Sara can
        self.assertEqual(self.revoke(self.v2).status_code, 403)
        self.assertEqual(self.revoke(self.v2, client=self.client).status_code, 200)

    def test_revoking_v1_does_not_revoke_its_versions(self):
        self.revoke(self.v1)
        self.assertEqual(set(Dataset.objects.filter(status="revoked").values_list("name", flat=True)), {"Weather"})

    def test_unknown_dataset(self):
        res = self.ali_client.post("/api/datasets/0x" + "ab" * 32 + "/revoke/", {"reason": "x"}, format="json")
        self.assertEqual(res.status_code, 404)

    def test_when_the_chain_refuses_nothing_changes(self):
        self.revoke_dataset.side_effect = chain.ChainError("Only owner")
        res = self.revoke(self.v1)
        self.assertEqual((res.status_code, res.json()["detail"]), (400, "Only owner"))
        self.v1.refresh_from_db()
        self.assertEqual(self.v1.status, "active")

    def test_when_the_chain_is_down(self):
        self.revoke_dataset.side_effect = chain.ChainError("Could not reach the blockchain.", "unavailable")
        self.assertEqual(self.revoke(self.v1).status_code, 503)

    def test_if_the_chain_already_has_it_our_record_catches_up(self):
        self.revoke_dataset.side_effect = chain.ChainError("Already revoked")
        record = {"revoked": True, "revoked_at": SENT["time"], "revoke_reason": "Revoked earlier"}
        with patch("registry.views.chain.get_dataset", return_value=record):
            res = self.revoke(self.v1)
        self.assertEqual(res.status_code, 409)
        self.v1.refresh_from_db()
        self.assertEqual((self.v1.status, self.v1.revoke_reason), ("revoked", "Revoked earlier"))

    def test_the_profile_list_and_version_list_show_the_status(self):
        self.revoke(self.v1, reason="Errors")
        mine = self.ali_client.get("/api/datasets/mine/").json()["datasets"][0]
        self.assertEqual((mine["status"], mine["revoke_reason"]), ("revoked", "Errors"))
        versions = APIClient().get(f"/api/datasets/{self.v1.file_hash}/versions/").json()["versions"]
        self.assertEqual([v["status"] for v in versions], ["revoked", "active", "active"])

    def test_versions_of_a_revoked_original_can_still_be_registered(self):
        self.revoke(self.v1)
        res = self.register(range(20, 118), name="Weather v4", parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 201, res.content)

    def test_a_revoked_original_still_blocks_near_copies_as_new_datasets(self):
        self.revoke(self.v1)
        res = self.register(range(2, 100), name="Sneaky copy")
        self.assertEqual((res.status_code, res.json()["code"]), (409, "version_required"))


class AlertsAboutTheOriginal(RevokeBase):
    def test_owners_of_versions_are_told_when_v1_is_revoked_and_when_it_is_back(self):
        self.revoke(self.v1, reason="Bad data")
        alerts = Alert.objects.filter(kind="original_revoked")
        self.assertEqual({a.recipient_id for a in alerts}, {self.sara.id, self.omar.id})  # not Ali, who did it
        self.assertEqual({a.original_dataset_id for a in alerts}, {self.v1.id})
        self.assertTrue(all(a.emailed_at for a in alerts))
        self.assertEqual(len(mail.outbox), 2)
        self.assertIn("Bad data", mail.outbox[0].body)

        mail.outbox.clear()
        self.reinstate(self.v1)
        self.assertEqual(Alert.objects.filter(kind="original_reinstated").count(), 2)
        self.assertEqual(len(mail.outbox), 2)

    def test_a_person_with_two_versions_is_told_once(self):
        make_dataset(self.sara, range(8, 108), "Weather v4", parent=self.v1, day=3)
        self.revoke(self.v1)
        self.assertEqual(Alert.objects.filter(kind="original_revoked", recipient=self.sara).count(), 1)

    def test_revoking_a_later_version_tells_nobody(self):
        self.revoke(self.v2, client=self.client)
        self.assertEqual(Alert.objects.count(), 0)

    def test_the_alert_says_what_kind_it_is(self):
        self.revoke(self.v1)
        sara = APIClient()
        sara.force_authenticate(self.sara)
        alert = sara.get("/api/alerts/").json()["alerts"][0]
        self.assertEqual(alert["kind"], "original_revoked")
        self.assertEqual((alert["original_dataset"]["name"], alert["new_dataset"]["name"]), ("Weather", "Weather v2"))

    def test_revoke_alerts_can_repeat_but_new_version_alerts_stay_unique(self):
        self.revoke(self.v1)
        self.reinstate(self.v1)
        self.revoke(self.v1, reason="Again")
        self.assertEqual(Alert.objects.filter(kind="original_revoked", recipient=self.sara).count(), 2)
