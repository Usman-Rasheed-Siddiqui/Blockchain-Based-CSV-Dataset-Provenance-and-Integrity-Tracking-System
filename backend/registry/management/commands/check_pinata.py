"""
Check that the IPFS storage service (Pinata) works.

    python manage.py check_pinata

It uploads a tiny public test file, then reads it back through your gateway. The key is
never printed.
"""

import time

import requests
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from registry import ipfs


class Command(BaseCommand):
    help = "Upload a tiny test file to Pinata and read it back through the gateway."

    def handle(self, *args, **options):
        if not ipfs.enabled():
            raise CommandError("PINATA_JWT is empty. Add it to .env (and restart this program).")
        self.stdout.write(f"Gateway: {settings.PINATA_GATEWAY or '(none set, using ipfs.io)'}")

        text = b'{"verichain":"connection test"}'
        try:
            cid = ipfs.pin_bytes(text, "verichain-connection-test.json")
        except ipfs.IpfsError as e:
            raise CommandError(f"Upload failed: {e}") from e
        self.stdout.write(self.style.SUCCESS(f"Upload works. The file's address (CID) is {cid}"))

        url = ipfs.gateway_url(cid)
        self.stdout.write(f"Reading it back from {url}")
        last = ""
        for attempt in range(4):  # a new file can take a few seconds to show up
            try:
                res = requests.get(url, timeout=15)
                if res.status_code == 200 and res.content == text:
                    self.stdout.write(self.style.SUCCESS("Gateway works. IPFS is ready."))
                    return
                last = f"the gateway answered {res.status_code}"
            except requests.RequestException as e:
                last = type(e).__name__
            time.sleep(2)
        raise CommandError(
            f"The upload worked, but reading it back failed ({last}). Check PINATA_GATEWAY in .env "
            "(it looks like your-name-123.mypinata.cloud)."
        )
