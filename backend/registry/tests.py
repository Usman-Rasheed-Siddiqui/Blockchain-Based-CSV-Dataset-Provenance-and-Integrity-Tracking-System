from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Alert, Dataset, Researcher

GOOD = {
    "sub": "google-123",
    "email": "ali@example.com",
    "email_verified": True,
    "name": "Ali Khan",
    "picture": "https://example.com/a.png",
}


@override_settings(GOOGLE_CLIENT_ID="test-client-id")
class AuthTests(TestCase):
    def setUp(self):
        # enforce_csrf_checks=True makes the test client behave like a real browser
        self.client = APIClient(enforce_csrf_checks=True)

    def login(self, info=GOOD):
        with patch("registry.views.id_token.verify_oauth2_token", return_value=info):
            return self.client.post(
                "/api/auth/google/", {"credential": "fake"}, format="json"
            )

    def csrf_headers(self):
        self.client.get("/api/auth/me/")  # sets the csrftoken cookie
        return {"HTTP_X_CSRFTOKEN": self.client.cookies["csrftoken"].value}

    def test_anonymous_me_is_null(self):
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(res.json()["user"])
        self.assertIn("csrftoken", res.cookies)

    def test_login_creates_researcher_and_session(self):
        res = self.login()
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["user"]["email"], "ali@example.com")
        self.assertEqual(Researcher.objects.count(), 1)
        self.assertIn("sessionid", res.cookies)
        self.assertTrue(res.cookies["sessionid"]["httponly"])
        self.assertEqual(self.client.get("/api/auth/me/").json()["user"]["full_name"], "Ali Khan")

    def test_second_login_updates_same_researcher(self):
        self.login()
        self.login({**GOOD, "name": "Ali K."})
        self.assertEqual(Researcher.objects.count(), 1)
        self.assertEqual(Researcher.objects.get().full_name, "Ali K.")

    def test_bad_token_is_rejected(self):
        with patch(
            "registry.views.id_token.verify_oauth2_token", side_effect=ValueError("bad")
        ):
            res = self.client.post("/api/auth/google/", {"credential": "x"}, format="json")
        self.assertEqual(res.status_code, 401)
        self.assertEqual(Researcher.objects.count(), 0)
        self.assertIsNone(self.client.get("/api/auth/me/").json()["user"])

    def test_unverified_email_is_rejected(self):
        res = self.login({**GOOD, "email_verified": False})
        self.assertEqual(res.status_code, 401)
        self.assertEqual(Researcher.objects.count(), 0)

    def test_missing_credential(self):
        res = self.client.post("/api/auth/google/", {}, format="json")
        self.assertEqual(res.status_code, 400)

    @override_settings(GOOGLE_CLIENT_ID="")
    def test_not_configured(self):
        res = self.client.post("/api/auth/google/", {"credential": "x"}, format="json")
        self.assertEqual(res.status_code, 503)

    def test_logout_needs_csrf_token(self):
        self.login()
        res = self.client.post("/api/auth/logout/")
        self.assertEqual(res.status_code, 403)  # no CSRF header -> refused
        self.assertIsNotNone(self.client.get("/api/auth/me/").json()["user"])  # still in

    def test_logout_with_csrf_token_ends_session(self):
        self.login()
        res = self.client.post("/api/auth/logout/", **self.csrf_headers())
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(self.client.get("/api/auth/me/").json()["user"])


def make_dataset(owner, letter, name):
    return Dataset.objects.create(
        file_hash="0x" + letter * 64,
        name=name,
        owner=owner,
        tx_hash="0x1",
        block_number=1,
        chain_id=31337,
        contract_address="0x1",
        registered_at=timezone.now(),
    )


class AlertTests(TestCase):
    def setUp(self):
        self.ali = Researcher.objects.create(google_sub="a", email="ali@example.com", full_name="Ali")
        self.sara = Researcher.objects.create(google_sub="s", email="sara@example.com", full_name="Sara")
        self.original = make_dataset(self.ali, "a", "Weather")
        self.copy = make_dataset(self.sara, "b", "Weather v2")
        self.alert = Alert.objects.create(
            recipient=self.ali,
            original_dataset=self.original,
            new_dataset=self.copy,
            shared_rows=96,
            overlap_percent=96,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.ali)

    def test_must_be_signed_in(self):
        anon = APIClient()
        for method, url in [
            ("get", "/api/alerts/"),
            ("post", "/api/alerts/mark-read/"),
            ("post", f"/api/alerts/{self.alert.id}/hide/"),
            ("delete", f"/api/alerts/{self.alert.id}/"),
            ("get", "/api/datasets/mine/"),
        ]:
            self.assertEqual(getattr(anon, method)(url).status_code, 403, url)
        self.assertTrue(Alert.objects.filter(pk=self.alert.pk).exists())

    def test_list_shows_alert_without_other_persons_email(self):
        res = self.client.get("/api/alerts/")
        data = res.json()
        self.assertEqual(len(data["alerts"]), 1)
        self.assertEqual(data["unread"], 1)
        a = data["alerts"][0]
        self.assertEqual(a["new_dataset"]["owner_name"], "Sara")
        self.assertEqual(a["overlap_percent"], 96.0)
        self.assertNotIn("sara@example.com", res.content.decode())

    def test_mark_read(self):
        res = self.client.post("/api/alerts/mark-read/")
        self.assertEqual(res.json()["unread"], 0)
        self.alert.refresh_from_db()
        self.assertTrue(self.alert.is_read)

    def test_hide_removes_from_sidebar_but_keeps_row(self):
        res = self.client.post(f"/api/alerts/{self.alert.id}/hide/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.client.get("/api/alerts/?scope=sidebar").json()["alerts"], [])
        # still on the profile page (scope=all is the default)
        self.assertEqual(len(self.client.get("/api/alerts/").json()["alerts"]), 1)
        self.assertEqual(Alert.objects.count(), 1)

    def test_delete_removes_row_for_good(self):
        res = self.client.delete(f"/api/alerts/{self.alert.id}/")
        self.assertEqual(res.status_code, 204)
        self.assertEqual(Alert.objects.count(), 0)
        self.assertEqual(Dataset.objects.count(), 2)  # datasets untouched

    def test_cannot_touch_someone_elses_alert(self):
        other = APIClient()
        other.force_authenticate(self.sara)
        self.assertEqual(other.post(f"/api/alerts/{self.alert.id}/hide/").status_code, 404)
        self.assertEqual(other.delete(f"/api/alerts/{self.alert.id}/").status_code, 404)
        self.assertEqual(other.get("/api/alerts/").json()["alerts"], [])
        self.alert.refresh_from_db()
        self.assertTrue(self.alert.in_sidebar)

    def test_my_datasets_only_lists_my_own(self):
        names = [d["name"] for d in self.client.get("/api/datasets/mine/").json()["datasets"]]
        self.assertEqual(names, ["Weather"])

    def test_delete_needs_csrf_token_for_a_real_session(self):
        browser = APIClient(enforce_csrf_checks=True)
        browser_user = {**GOOD, "sub": "google-browser", "email": "browser@example.com"}
        with patch("registry.views.id_token.verify_oauth2_token", return_value=browser_user):
            with override_settings(GOOGLE_CLIENT_ID="test-client-id"):
                browser.post("/api/auth/google/", {"credential": "x"}, format="json")
        me = Researcher.objects.get(email="browser@example.com")
        alert = Alert.objects.create(
            recipient=me,
            original_dataset=make_dataset(me, "c", "Mine"),
            new_dataset=self.copy,
            shared_rows=1,
            overlap_percent=96,
        )
        self.assertEqual(browser.delete(f"/api/alerts/{alert.id}/").status_code, 403)
        self.assertTrue(Alert.objects.filter(pk=alert.pk).exists())
        browser.get("/api/auth/me/")
        token = browser.cookies["csrftoken"].value
        self.assertEqual(browser.delete(f"/api/alerts/{alert.id}/", HTTP_X_CSRFTOKEN=token).status_code, 204)
