"""Login helpers: who is the current researcher? (session cookie)

How it works:
  1. The browser sends a Google "ID token" to /api/auth/google/.
  2. We check that token with Google, then store the researcher's id in the
     Django session. Django sends the browser a `sessionid` cookie.
  3. On every later request the cookie comes back, and this class turns it
     into `request.user` (a Researcher).
"""

from rest_framework.authentication import SessionAuthentication

from .models import Researcher

SESSION_KEY = "researcher_id"


class ResearcherSession(SessionAuthentication):
    """Reads the logged-in researcher from the session cookie.

    SessionAuthentication gives us CSRF protection for free: for a logged-in
    user, any POST/PUT/DELETE must also carry the CSRF token header.
    """

    def authenticate(self, request):
        researcher_id = request._request.session.get(SESSION_KEY)
        if not researcher_id:
            return None
        researcher = Researcher.objects.filter(pk=researcher_id).first()
        if researcher is None:
            return None
        self.enforce_csrf(request)
        return (researcher, None)
