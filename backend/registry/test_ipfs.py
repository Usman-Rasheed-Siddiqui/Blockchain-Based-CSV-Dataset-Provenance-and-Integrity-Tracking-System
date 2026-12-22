"""IPFS manifests: what goes into them, the Pinata upload, and registration with and without IPFS."""

import json
from io import StringIO
from unittest.mock import MagicMock, patch

import requests
from django.core.management import CommandError, call_command
from django.test import TestCase, override_settings

from registry import ipfs
from registry.models import Dataset, Researcher, RowHash

from .test_helpers import fake_receipt, make_dataset
from .test_register import Base
from .test_sync import OK_STATUS

CID = "bafkreidvbhs33ighmljlvr7zbv2ywwzcmp5adtf4kqvlly67cy56bdtmve"
ON = override_settings(PINATA_JWT="secret-jwt-value", PINATA_GATEWAY="gw.example.com")


def pinata_answer(status=200, body=None):
    res = MagicMock()
    res.status_code = status
    res.json.return_value = body if body is not None else {"data": {"cid": CID}}
    return res


class ManifestContent(TestCase):
    def build(self, **extra):
        return ipfs.build_manifest(
            file_hash="0xABCD",
            name="  Weather ",
            description=" daily ",
            row_count=60,
            parent_hash=None,
            merkle_root=None,
            **extra,
        )

    def test_private_manifest_has_no_row_details(self):
        m = self.build()
        self.assertNotIn("rowDetails", m)
        self.assertEqual((m["name"], m["description"], m["fileHash"], m["rows"]), ("Weather", "daily", "0xabcd", 60))
        self.assertIsNone(m["parentHash"])
        self.assertIsNone(m["merkleRoot"])

    def test_public_manifest_has_the_salt_and_sorted_row_hashes(self):
        m = self.build(salt="0xAA", public_hashes=[b"\x09" * 32, b"\x01" * 32])
        self.assertEqual(m["rowDetails"]["salt"], "0xaa")
        self.assertEqual(m["rowDetails"]["rowHashes"], ["0x" + "01" * 32, "0x" + "09" * 32])

    def test_the_same_manifest_always_gives_the_same_bytes(self):
        a = ipfs.to_bytes({"b": 1, "a": 2})
        b = ipfs.to_bytes({"a": 2, "b": 1})
        self.assertEqual(a, b)
        self.assertEqual(json.loads(a), {"a": 2, "b": 1})

    def test_a_saved_dataset_gives_the_same_manifest_as_when_it_was_registered(self):
        ali = Researcher.objects.create(google_sub="a", email="a@example.com", full_name="Ali")
        d = make_dataset(ali, range(100), "Weather", day=0)
        m = ipfs.manifest_for(d)
        self.assertEqual((m["name"], m["rows"], m["fileHash"]), ("Weather", d.row_count, d.file_hash))
        self.assertNotIn("rowDetails", m)  # make_dataset keeps the rows private


@ON
class PinataUpload(TestCase):
    def test_sends_a_public_file_with_the_key_and_returns_the_cid(self):
        with patch("registry.ipfs.requests.post", return_value=pinata_answer()) as post:
            self.assertEqual(ipfs.pin_bytes(b"{}", "x.json"), CID)
        kwargs = post.call_args.kwargs
        self.assertEqual(kwargs["headers"], {"Authorization": "Bearer secret-jwt-value"})
        self.assertEqual(kwargs["data"]["network"], "public")
        self.assertEqual(post.call_args.args[0], "https://uploads.pinata.cloud/v3/files")

    def test_every_failure_becomes_a_clear_message_without_the_key(self):
        cases = [
            (patch("registry.ipfs.requests.post", side_effect=requests.ConnectTimeout("boom")), "Could not reach"),
            (patch("registry.ipfs.requests.post", return_value=pinata_answer(401)), "did not accept our key"),
            (patch("registry.ipfs.requests.post", return_value=pinata_answer(500)), "could not save"),
            (patch("registry.ipfs.requests.post", return_value=pinata_answer(200, {"oops": 1})), "could not read"),
            (patch("registry.ipfs.requests.post", return_value=pinata_answer(200, {"data": {"cid": ""}})), "could not read"),
        ]
        for fake, words in cases:
            with fake, self.assertRaises(ipfs.IpfsError) as raised:
                ipfs.pin_bytes(b"{}", "x.json")
            self.assertIn(words, str(raised.exception))
            self.assertNotIn("secret-jwt-value", str(raised.exception))

    @override_settings(PINATA_JWT="")
    def test_refuses_when_ipfs_is_not_set_up(self):
        with self.assertRaises(ipfs.IpfsError):
            ipfs.pin_bytes(b"{}", "x.json")


class RegisterWithIpfs(Base):
    def test_without_ipfs_nothing_is_uploaded_and_the_chain_gets_no_manifest(self):
        with patch("registry.ipfs.requests.post") as post:
            res = self.register(range(30))
        self.assertEqual(res.status_code, 201)
        post.assert_not_called()
        self.assertEqual(self.chain.call_args.kwargs["manifest_uri"], "")
        self.assertEqual(Dataset.objects.get().manifest_cid, "")

    @ON
    def test_the_manifest_is_uploaded_first_and_its_address_goes_on_the_chain(self):
        with patch("registry.ipfs.requests.post", return_value=pinata_answer()) as post:
            res = self.register(range(30), name="Weather")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(self.chain.call_args.kwargs["manifest_uri"], f"ipfs://{CID}")
        self.assertEqual(Dataset.objects.get().manifest_cid, CID)
        self.assertEqual(res.json()["dataset"]["manifest_cid"], CID)
        sent = json.loads(post.call_args.kwargs["files"]["file"][1])
        self.assertEqual((sent["name"], sent["rows"]), ("Weather", 30))
        self.assertNotIn("rowDetails", sent)  # the owner did not allow row details

    @ON
    def test_row_details_are_in_the_manifest_only_when_the_owner_allowed_them(self):
        with patch("registry.ipfs.requests.post", return_value=pinata_answer()) as post:
            self.register(range(30), rows_public="true")
        sent = json.loads(post.call_args.kwargs["files"]["file"][1])
        details = sent["rowDetails"]
        self.assertEqual(len(details["rowHashes"]), 30)
        self.assertEqual(details["salt"], Dataset.objects.get().public_salt)
        self.assertEqual(sent["merkleRoot"], Dataset.objects.get().merkle_root)

    @ON
    def test_the_private_fingerprints_and_the_csv_never_leave(self):
        with patch("registry.ipfs.requests.post", return_value=pinata_answer()) as post:
            self.register(range(30), rows_public="true")
        uploaded = post.call_args.kwargs["files"]["file"][1].decode()
        self.assertNotIn("City5", uploaded)  # a value from the CSV
        for row_hash in RowHash.objects.filter(dataset=Dataset.objects.get()).values_list("row_hash", flat=True)[:5]:
            self.assertNotIn(bytes(row_hash).hex(), uploaded)  # the private (keyed) fingerprints

    @ON
    def test_if_ipfs_fails_nothing_is_registered(self):
        with patch("registry.ipfs.requests.post", side_effect=requests.ConnectTimeout("down")):
            with self.assertLogs("registry.views", level="ERROR"):
                res = self.register(range(30))
        self.assertEqual(res.status_code, 503)
        self.assertIn("Pinata", res.json()["detail"])
        self.chain.assert_not_called()
        self.assertEqual(Dataset.objects.count(), 0)


@ON
class SyncWithIpfs(TestCase):
    def setUp(self):
        ali = Researcher.objects.create(google_sub="a", email="ali@example.com", full_name="Ali")
        self.d = make_dataset(ali, range(100), "Weather", day=0)

    def run_sync(self):
        with patch("registry.chain.status", return_value=OK_STATUS), patch(
            "registry.chain.get_dataset", return_value=None
        ), patch("registry.chain.register_dataset", return_value=fake_receipt(block_number=3)) as write, patch(
            "registry.ipfs.requests.post", return_value=pinata_answer()
        ) as post:
            call_command("sync_chain", stdout=StringIO())
        return write, post

    def test_a_dataset_without_a_manifest_gets_one_when_it_is_written_back(self):
        write, post = self.run_sync()
        post.assert_called_once()
        self.assertEqual(write.call_args.kwargs["manifest_uri"], f"ipfs://{CID}")
        self.d.refresh_from_db()
        self.assertEqual(self.d.manifest_cid, CID)

    def test_a_dataset_that_has_a_manifest_keeps_it(self):
        Dataset.objects.filter(pk=self.d.pk).update(manifest_cid="bafyalreadyhere")
        write, post = self.run_sync()
        post.assert_not_called()
        self.assertEqual(write.call_args.kwargs["manifest_uri"], "ipfs://bafyalreadyhere")


class CheckPinata(TestCase):
    @override_settings(PINATA_JWT="")
    def test_says_what_is_missing(self):
        with self.assertRaisesMessage(CommandError, "PINATA_JWT is empty"):
            call_command("check_pinata", stdout=StringIO())

    @ON
    def test_uploads_then_reads_it_back(self):
        back = MagicMock(status_code=200, content=b'{"verichain":"connection test"}')
        out = StringIO()
        with patch("registry.ipfs.requests.post", return_value=pinata_answer()), patch(
            "registry.management.commands.check_pinata.requests.get", return_value=back
        ) as get:
            call_command("check_pinata", stdout=out)
        self.assertEqual(get.call_args.args[0], f"https://gw.example.com/ipfs/{CID}")
        self.assertIn("IPFS is ready", out.getvalue())
        self.assertNotIn("secret-jwt-value", out.getvalue())

    @ON
    def test_a_wrong_gateway_is_reported(self):
        with patch("registry.ipfs.requests.post", return_value=pinata_answer()), patch(
            "registry.management.commands.check_pinata.requests.get", side_effect=requests.ConnectionError("x")
        ), patch("registry.management.commands.check_pinata.time.sleep"):
            with self.assertRaisesMessage(CommandError, "PINATA_GATEWAY"):
                call_command("check_pinata", stdout=StringIO())
