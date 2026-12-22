"""
Check that the blockchain node is running and has the CURRENT contract.

    python manage.py check_chain

It only reads from the node, it never writes anything.
"""

from django.conf import settings
from django.core.management.base import BaseCommand
from eth_utils.abi import function_abi_to_4byte_selector
from web3 import Web3

from registry.chain import ABI

# the functions the app calls (their exact shape comes from registry_abi.json)
NEEDED = ["registerDataset", "revokeDataset", "reinstateDataset"]


class Command(BaseCommand):
    help = "Check that the node is running and the deployed contract is up to date."

    def handle(self, *args, **options):
        w3 = Web3(Web3.HTTPProvider(settings.CHAIN_RPC_URL, request_kwargs={"timeout": 5}))
        try:
            block = w3.eth.block_number
        except Exception:
            self.stdout.write(self.style.ERROR(f"NO node answers at {settings.CHAIN_RPC_URL}. Start it first."))
            return
        self.stdout.write(f"Node is running at {settings.CHAIN_RPC_URL} (block {block}).")

        address = Web3.to_checksum_address(settings.REGISTRY_ADDRESS)
        code = w3.eth.get_code(address).hex()
        if code in ("", "0x"):
            self.stdout.write(self.style.ERROR(f"NO contract at {address}. Deploy it (see the steps in the README)."))
            return
        self.stdout.write(f"A contract exists at {address}.")

        # Every public function starts with a 4-byte "selector" in the compiled code.
        # If the selector is there, the node's contract has that function.
        missing = []
        for name in NEEDED:
            entry = next(item for item in ABI if item.get("type") == "function" and item["name"] == name)
            selector = function_abi_to_4byte_selector(entry).hex()
            found = selector in code
            self.stdout.write(f"  {name}: {'yes' if found else 'MISSING'}")
            if not found:
                missing.append(name)

        if missing:
            self.stdout.write(self.style.ERROR("The contract on this node is OUT OF DATE. Redeploy it with --reset."))
        else:
            self.stdout.write(self.style.SUCCESS("The contract is up to date."))
