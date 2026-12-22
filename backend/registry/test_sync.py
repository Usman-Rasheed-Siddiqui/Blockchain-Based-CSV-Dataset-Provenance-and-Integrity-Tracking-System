from io import StringIO
from unittest.mock import patch

from django.core.management import CommandError, call_command
from django.test import TestCase

from registry import chain
from registry.models import Researcher

from .test_helpers import fake_receipt, make_dataset

OK_STATUS = {"connected": True, "chain_id": 31337, "contract_found": True, "ok": True}


class SyncChain(TestCase):
    def setUp(self):
        ali = Researcher.objects.create(google_sub="a", email="ali@example.com", full_name="Ali")
        sara = Researcher.objects.create(google_sub="s", email="sara@example.com", full_name="Sara")
        self.v1 = make_dataset(ali, range(100), "Weather", day=0)
        self.v2 = make_dataset(sara, range(10, 110), "Weather v2", parent=self.v1, day=1)
        self.other = make_dataset(ali, range(500, 560), "Other", day=2)

    def run_command(self, known=(), revoked=(), status=OK_STATUS, **options):
        """Run sync_chain against a pretend chain that already knows the hashes in `known`."""
        out = StringIO()
        with patch("registry.chain.status", return_value=status), patch(
            "registry.chain.get_dataset", side_effect=lambda h: {"name": "x", "revoked": h in revoked} if h in known else None
        ), patch("registry.chain.register_dataset", return_value=fake_receipt(block_number=3)) as write, patch(
            "registry.chain.revoke_dataset", return_value={}
        ) as revoke, patch("registry.chain.reinstate_dataset", return_value={}) as reinstate:
            call_command("sync_chain", stdout=out, **options)
        self.revoke, self.reinstate = revoke, reinstate
        return write, out.getvalue()

    def test_writes_everything_missing_oldest_first_with_the_right_parent(self):
        write, out = self.run_command()
        self.assertEqual([c.args[1] for c in write.call_args_list], ["Weather", "Weather v2", "Other"])
        self.assertEqual(write.call_args_list[0].kwargs["parent_hash"], chain.ZERO_HASH)
        self.assertEqual(write.call_args_list[1].kwargs["parent_hash"], self.v1.file_hash)
        self.assertEqual(write.call_args_list[1].kwargs["row_count"], self.v2.row_count)
        self.assertIn("3 changed, 0 already", out)

    def test_updates_the_saved_transaction_details(self):
        self.run_command()
        self.v2.refresh_from_db()
        self.assertEqual((self.v2.tx_hash, self.v2.block_number), ("0x" + "ee" * 32, 3))
        self.assertEqual(self.v2.contract_address, "0xContract")

    def test_leaves_datasets_the_chain_already_knows(self):
        write, out = self.run_command(known={self.v1.file_hash})
        self.assertEqual([c.args[1] for c in write.call_args_list], ["Weather v2", "Other"])
        self.assertIn("2 changed, 1 already", out)
        self.v1.refresh_from_db()
        self.assertEqual(self.v1.tx_hash, "0x1")  # untouched

    def test_dry_run_writes_nothing(self):
        write, out = self.run_command(dry_run=True)
        write.assert_not_called()
        self.assertIn("3 would be changed", out)
        self.v1.refresh_from_db()
        self.assertEqual(self.v1.tx_hash, "0x1")

    def test_a_revoked_dataset_is_revoked_again_after_it_is_written(self):
        self.v2.status = "revoked"
        self.v2.revoke_reason = "Errors in row 4"
        self.v2.save()
        write, _ = self.run_command()
        self.revoke.assert_called_once_with(self.v2.file_hash, "Errors in row 4")
        self.reinstate.assert_not_called()

    def test_fixes_a_difference_in_revoked_state_on_datasets_the_chain_already_has(self):
        self.v1.status = "revoked"
        self.v1.revoke_reason = "Wrong"
        self.v1.save()
        # the chain has all three; it thinks v2 is revoked but our record says active, and v1 the other way round
        write, out = self.run_command(known={self.v1.file_hash, self.v2.file_hash, self.other.file_hash}, revoked={self.v2.file_hash})
        write.assert_not_called()
        self.revoke.assert_called_once_with(self.v1.file_hash, "Wrong")
        self.reinstate.assert_called_once_with(self.v2.file_hash)
        self.assertIn("2 changed, 1 already right", out)

    def test_refuses_when_the_node_is_not_running(self):
        with self.assertRaisesMessage(CommandError, "Is the node running"):
            self.run_command(status={"connected": False, "ok": False})

    def test_refuses_when_the_contract_is_not_deployed(self):
        with self.assertRaisesMessage(CommandError, "Deploy it first"):
            self.run_command(status={**OK_STATUS, "contract_found": False})

    def test_stops_with_a_clear_message_when_the_chain_refuses(self):
        with patch("registry.chain.status", return_value=OK_STATUS), patch(
            "registry.chain.get_dataset", return_value=None
        ), patch("registry.chain.register_dataset", side_effect=chain.ChainError("Name is empty")):
            with self.assertRaisesMessage(CommandError, "Stopped at “Weather”: Name is empty"):
                call_command("sync_chain", stdout=StringIO())
