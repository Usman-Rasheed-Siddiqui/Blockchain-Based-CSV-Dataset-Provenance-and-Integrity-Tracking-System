from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase, override_settings
from web3.exceptions import ContractLogicError, Web3Exception

from registry import chain

GOOD_HASH = "0x" + "ab" * 32


class ValidationTests(SimpleTestCase):
    """These checks happen BEFORE the chain is touched, so no node is needed."""

    def test_bad_hash_is_refused(self):
        for bad in ["", "abc", "0x12", "0x" + "AB" * 32, "0x" + "zz" * 32]:
            with self.assertRaises(chain.ChainError, msg=bad):
                chain.get_dataset(bad)
            with self.assertRaises(chain.ChainError, msg=bad):
                chain.register_dataset(bad, "Name")

    def test_empty_or_blank_name_is_refused(self):
        for name in ["", "   ", "\n\t"]:
            with self.assertRaisesMessage(chain.ChainError, "give the dataset a name"):
                chain.register_dataset(GOOD_HASH, name)

    def test_too_long_text_is_refused(self):
        with self.assertRaisesMessage(chain.ChainError, "name is too long"):
            chain.register_dataset(GOOD_HASH, "x" * (chain.MAX_NAME + 1))
        with self.assertRaisesMessage(chain.ChainError, "description is too long"):
            chain.register_dataset(GOOD_HASH, "ok", "x" * (chain.MAX_DESCRIPTION + 1))

    def test_bad_row_count_is_refused(self):
        for rows in [-1, 2**32]:
            with self.assertRaises(chain.ChainError):
                chain.register_dataset(GOOD_HASH, "ok", row_count=rows)

    @override_settings(CHAIN_SIGNER_KEY="")
    def test_cannot_register_without_a_signer_key(self):
        with self.assertRaisesMessage(chain.ChainError, "not set up"):
            chain.register_dataset(GOOD_HASH, "ok")


class FakeChainTests(SimpleTestCase):
    def test_status_when_node_is_down(self):
        w3 = MagicMock()
        type(w3.eth).chain_id = property(lambda self: (_ for _ in ()).throw(Web3Exception("down")))
        with patch.object(chain, "_w3", return_value=w3):
            self.assertEqual(chain.status(), {"connected": False, "ok": False})

    def test_read_when_node_is_down_gives_friendly_error(self):
        contract = MagicMock()
        contract.functions.verifyDataset.return_value.call.side_effect = Web3Exception("down")
        with patch.object(chain, "_contract", return_value=contract):
            with self.assertRaisesMessage(chain.ChainError, "Could not reach the blockchain"):
                chain.get_dataset(GOOD_HASH)

    def test_read_unregistered_returns_none(self):
        contract = MagicMock()
        contract.functions.verifyDataset.return_value.call.return_value = (False, False, None)
        with patch.object(chain, "_contract", return_value=contract):
            self.assertIsNone(chain.get_dataset(GOOD_HASH))

    def test_read_registered_returns_readable_record(self):
        record = ("0xOwner", 1700000000, 0, b"\x00" * 32, b"\x11" * 32, 7, "Weather", "desc", "", "")
        contract = MagicMock()
        contract.functions.verifyDataset.return_value.call.return_value = (True, False, record)
        with patch.object(chain, "_contract", return_value=contract):
            d = chain.get_dataset(GOOD_HASH)
        self.assertEqual((d["name"], d["row_count"], d["revoked"]), ("Weather", 7, False))
        self.assertEqual(d["merkle_root"], "0x" + "11" * 32)

    def _fake_write(self, estimate_error=None):
        w3 = MagicMock()
        w3.eth.get_transaction_count.return_value = 5
        w3.eth.gas_price = 0
        w3.eth.get_block.return_value = {"timestamp": 1700000123}
        w3.eth.wait_for_transaction_receipt.return_value = {
            "status": 1,
            "blockNumber": 9,
            "transactionHash": bytes.fromhex("cd" * 32),
        }
        signer = MagicMock(address="0xSigner")
        contract = MagicMock()
        fn = contract.functions.registerDataset.return_value
        fn.estimate_gas.return_value = 100000
        if estimate_error:
            fn.estimate_gas.side_effect = estimate_error
        return w3, signer, contract

    def test_register_sends_signed_transaction_and_returns_receipt_info(self):
        w3, signer, contract = self._fake_write()
        with (
            patch.object(chain, "_w3", return_value=w3),
            patch.object(chain, "_signer", return_value=signer),
            patch.object(chain, "_contract", return_value=contract),
        ):
            out = chain.register_dataset(GOOD_HASH, "  Weather  ", " first version ", row_count=3)

        sent = contract.functions.registerDataset.call_args.args[0]
        self.assertEqual(sent[0], bytes.fromhex("ab" * 32))  # file hash
        self.assertEqual(sent[3:6], (3, "Weather", "first version"))  # trimmed
        signer.sign_transaction.assert_called_once()  # the server signed it
        w3.eth.send_raw_transaction.assert_called_once()
        self.assertEqual(out["block_number"], 9)
        self.assertEqual(out["registered_at"], 1700000123)
        self.assertEqual(out["tx_hash"], "0x" + "cd" * 32)
        self.assertEqual(out["signer"], "0xSigner")

    def test_contract_refusal_becomes_readable_message(self):
        w3, signer, contract = self._fake_write(
            estimate_error=ContractLogicError("execution reverted: Dataset already registered")
        )
        with (
            patch.object(chain, "_w3", return_value=w3),
            patch.object(chain, "_signer", return_value=signer),
            patch.object(chain, "_contract", return_value=contract),
        ):
            with self.assertRaisesMessage(chain.ChainError, "Dataset already registered"):
                chain.register_dataset(GOOD_HASH, "Weather")
        w3.eth.send_raw_transaction.assert_not_called()  # nothing was sent

    def test_failed_receipt_is_an_error(self):
        w3, signer, contract = self._fake_write()
        w3.eth.wait_for_transaction_receipt.return_value = {
            "status": 0,
            "blockNumber": 9,
            "transactionHash": b"\x00" * 32,
        }
        with (
            patch.object(chain, "_w3", return_value=w3),
            patch.object(chain, "_signer", return_value=signer),
            patch.object(chain, "_contract", return_value=contract),
        ):
            with self.assertRaises(chain.ChainError):
                chain.register_dataset(GOOD_HASH, "Weather")

    def test_reason_is_found_in_both_message_styles(self):
        self.assertEqual(chain._reason(Exception("execution reverted: Name is empty")), "Name is empty")
        self.assertEqual(
            chain._reason(Exception("VM Exception: reverted with reason string 'Only owner'")), "Only owner"
        )
        self.assertIn("rejected", chain._reason(Exception("something odd")))
