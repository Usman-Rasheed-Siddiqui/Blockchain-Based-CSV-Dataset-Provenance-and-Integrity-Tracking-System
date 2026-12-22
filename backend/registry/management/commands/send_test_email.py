"""
Send one test email, to check that the email settings work.

    python manage.py send_test_email you@example.com

It sends right away (not in the background) and shows the real error if it fails.
The password is never printed.
"""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from registry import mailing


class Command(BaseCommand):
    help = "Send a test email with the current email settings."

    def add_arguments(self, parser):
        parser.add_argument("to", help="the address to send the test email to")

    def handle(self, *args, to, **options):
        if settings.EMAIL_HOST:
            where = f"{settings.EMAIL_HOST}:{settings.EMAIL_PORT} as {settings.EMAIL_HOST_USER or '(no login)'}"
        else:
            where = "NO mail server set (EMAIL_HOST is empty): the email is only printed below, not sent"
        self.stdout.write(f"Sending from {settings.DEFAULT_FROM_EMAIL} via {where}")

        try:
            mailing.build(
                mailing.Mail(
                    subject="Verichain test email",
                    heading="Email alerts work",
                    paragraphs=["If you can read this, Verichain can send you alerts."],
                    facts=[("Sent from", settings.DEFAULT_FROM_EMAIL)],
                    button=("Open Verichain", settings.FRONTEND_URL),
                ),
                to,
            ).send()
        except Exception as e:
            raise CommandError(f"Could not send: {e}") from e

        if settings.EMAIL_HOST:
            self.stdout.write(self.style.SUCCESS(f"Sent to {to}. Check the inbox (and the spam folder)."))
        else:
            self.stdout.write(self.style.WARNING("Nothing was really sent. Set EMAIL_HOST in .env to send for real."))
