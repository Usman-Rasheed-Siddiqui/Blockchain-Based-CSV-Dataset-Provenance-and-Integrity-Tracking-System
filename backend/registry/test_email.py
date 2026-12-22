"""Email alerts: sending in the background, and the send_test_email command."""

from io import StringIO
from unittest.mock import patch

from django.core import mail
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from registry.models import Alert

from .test_helpers import make_dataset
from .test_register import Base


class RunsAtOnce:
    """Stands in for threading.Thread so the test does not have to wait for a real thread."""

    def __init__(self, target, args=(), daemon=None):
        self.target, self.args = target, args

    def start(self):
        self.target(*self.args)


@override_settings(EMAIL_IN_BACKGROUND=True)
class BackgroundEmail(Base):
    def setUp(self):
        super().setUp()
        self.v1 = make_dataset(self.ali, range(100), "Weather", day=0)

    def test_the_request_does_not_wait_for_the_email(self):
        with self.captureOnCommitCallbacks(execute=False) as callbacks:
            res = self.register(range(10, 110), name="Weather v2", parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 201)
        self.assertEqual(len(callbacks), 1)  # the email is queued for after the save...
        self.assertEqual(len(mail.outbox), 0)  # ...and nothing was sent while answering
        self.assertIsNone(Alert.objects.get().emailed_at)

    def test_the_email_goes_out_once_the_save_is_final(self):
        with patch("registry.notify.threading.Thread", RunsAtOnce):
            with self.captureOnCommitCallbacks(execute=True):
                self.register(range(10, 110), name="Weather v2", parent_hash=self.v1.file_hash)
        self.assertEqual([m.to for m in mail.outbox], [["ali@example.com"]])
        self.assertIsNotNone(Alert.objects.get().emailed_at)

    def test_a_broken_mail_server_in_the_background_breaks_nothing(self):
        with patch("registry.notify.threading.Thread", RunsAtOnce), patch(
            "registry.mailing.EmailMultiAlternatives.send", side_effect=OSError("smtp down")
        ):
            with self.assertLogs("registry.notify", level="ERROR"):
                with self.captureOnCommitCallbacks(execute=True):
                    res = self.register(range(10, 110), name="Weather v2", parent_hash=self.v1.file_hash)
        self.assertEqual(res.status_code, 201)
        self.assertIsNone(Alert.objects.get().emailed_at)


class SendTestEmail(TestCase):
    @override_settings(EMAIL_HOST="")
    def test_sends_one_email(self):
        out = StringIO()
        call_command("send_test_email", "me@example.com", stdout=out)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["me@example.com"])
        self.assertIn("NO mail server set", out.getvalue())

    @override_settings(EMAIL_HOST="smtp.example.com", EMAIL_HOST_USER="me@example.com", EMAIL_HOST_PASSWORD="secret")
    def test_never_prints_the_password(self):
        out = StringIO()
        call_command("send_test_email", "me@example.com", stdout=out)
        self.assertIn("smtp.example.com", out.getvalue())
        self.assertNotIn("secret", out.getvalue())

    def test_shows_the_real_error(self):
        with patch("registry.mailing.EmailMultiAlternatives.send", side_effect=OSError("login refused")):
            with self.assertRaisesMessage(CommandError, "login refused"):
                call_command("send_test_email", "me@example.com", stdout=StringIO())


class LookOfTheEmails(Base):
    """The alert emails: plain text AND themed HTML, with the logo inside."""

    def setUp(self):
        super().setUp()
        self.v1 = make_dataset(self.ali, range(100), "Weather", day=0)

    def html_of(self, message):
        return next(body for body, kind in message.alternatives if kind == "text/html")

    def test_an_alert_has_a_text_part_an_html_part_and_the_logo(self):
        self.register(range(10, 110), name="Weather v2", parent_hash=self.v1.file_hash)
        message = mail.outbox[0]
        self.assertIn("Weather v2", message.body)
        self.assertIn("90%", message.body)
        html = self.html_of(message)
        self.assertIn("#15bcdf", html)  # the site's cyan
        self.assertIn("cid:logo", html)
        self.assertIn("Weather v2", html)
        self.assertEqual([a.get_content_type() for a in message.attachments], ["image/png"])
        self.assertEqual(message.attachments[0]["Content-ID"], "<logo>")

    def test_the_html_email_has_the_link_to_the_profile(self):
        self.register(range(10, 110), name="Weather v2", parent_hash=self.v1.file_hash)
        self.assertIn('href="http://localhost:5173/profile"', self.html_of(mail.outbox[0]))

    def test_names_cannot_put_html_or_links_into_an_email(self):
        evil = '<a href="https://evil.example">click</a><script>alert(1)</script>'
        self.register(range(10, 110), name=evil, parent_hash=self.v1.file_hash)
        html = self.html_of(mail.outbox[0])
        self.assertNotIn("evil.example\"", html)
        self.assertNotIn("<script>", html)
        self.assertIn("&lt;script&gt;", html)

    @override_settings(DEFAULT_FROM_EMAIL="Verichain <verichain2@gmail.com>")
    def test_the_message_id_uses_the_senders_domain_not_this_computers_name(self):
        self.register(range(10, 110), name="Weather v2", parent_hash=self.v1.file_hash)
        self.assertTrue(mail.outbox[0].extra_headers["Message-ID"].endswith("@gmail.com>"))

    def test_a_name_with_line_breaks_cannot_break_the_subject(self):
        self.register(range(10, 110), name="Weather\nv2", parent_hash=self.v1.file_hash)
        self.assertNotIn("\n", mail.outbox[0].subject)
