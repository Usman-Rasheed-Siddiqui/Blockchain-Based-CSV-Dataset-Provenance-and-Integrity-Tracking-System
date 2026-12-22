"""
Builds the emails Verichain sends, in the look of the website.

Every email is sent as plain text AND as HTML (the mail app picks one). The HTML uses
tables and inline styles because mail apps ignore normal CSS files, and web fonts, so the
Quantico font falls back to Arial Narrow. The logo travels inside the email itself.

Everything that comes from users (dataset names, reasons) is escaped, so nobody can
put HTML or links of their own into an email we send.
"""

from dataclasses import dataclass, field
from email.mime.image import MIMEImage
from email.utils import make_msgid, parseaddr
from html import escape
from pathlib import Path

from django.conf import settings
from django.core.mail import EmailMultiAlternatives

BRAND = "Verichain"
LOGO = Path(__file__).parent / "email_assets" / "logo.png"

# the website's colours (frontend/src/styles/theme.css)
ACCENT, ACCENT_BORDER = "#15bcdf", "#0fa3c2"
PAGE, HEAD, BODY, DARK = "#f2f1f0", "#2b3033", "#6b6f72", "#1a1c1e"
FONT = "'Quantico','Arial Narrow',Arial,sans-serif"


@dataclass
class Mail:
    subject: str
    heading: str
    paragraphs: list[str]  # plain sentences, in order
    facts: list[tuple[str, str]] = field(default_factory=list)  # label, value
    button: tuple[str, str] | None = None  # label, link
    note: str = ""  # small print under the button


def _text(m: Mail) -> str:
    parts = [m.heading.upper(), "", *[p + "\n" for p in m.paragraphs]]
    if m.facts:
        parts += [f"{label}: {value}" for label, value in m.facts] + [""]
    if m.button:
        parts += [f"{m.button[0]}: {m.button[1]}", ""]
    if m.note:
        parts += [m.note, ""]
    parts.append(BRAND)
    return "\n".join(parts)


def _html(m: Mail) -> str:
    e = escape
    paragraphs = "".join(
        f'<p style="margin:0 0 16px;font:15px/1.65 {FONT};color:{BODY};">{e(p)}</p>' for p in m.paragraphs
    )
    facts = ""
    if m.facts:
        rows = "".join(
            f'<tr><td style="padding:7px 18px 7px 0;font:700 11px {FONT};letter-spacing:.12em;'
            f'text-transform:uppercase;color:{BODY};vertical-align:top;white-space:nowrap;width:130px;">{e(label)}</td>'
            f'<td style="padding:7px 0;font:15px/1.5 {FONT};color:{HEAD};word-break:break-word;">{e(value)}</td></tr>'
            for label, value in m.facts
        )
        facts = (
            f'<table role="presentation" cellpadding="0" cellspacing="0" width="100%" '
            f'style="margin:6px 0 24px;border-top:1px solid #e3e1df;border-bottom:1px solid #e3e1df;">{rows}</table>'
        )
    button = ""
    if m.button:
        button = (
            f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 8px;"><tr>'
            f'<td bgcolor="{ACCENT}" style="background:{ACCENT};border:1px solid {ACCENT_BORDER};">'
            f'<a href="{e(m.button[1], quote=True)}" style="display:inline-block;padding:15px 30px;font:700 14px {FONT};'
            f'letter-spacing:.14em;text-transform:uppercase;color:{DARK};text-decoration:none;">{e(m.button[0])}</a>'
            f"</td></tr></table>"
        )
    note = f'<p style="margin:14px 0 0;font:13px/1.6 {FONT};color:{BODY};">{e(m.note)}</p>' if m.note else ""

    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>{e(m.subject)}</title></head>
<body style="margin:0;padding:0;background:{PAGE};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="{PAGE}" style="background:{PAGE};">
<tr><td align="center" style="padding:32px 12px;">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;">
    <tr><td style="padding:0 0 18px;">
      <img src="cid:logo" width="36" height="36" alt="" style="vertical-align:middle;border:0;border-radius:18px;">
      <span style="vertical-align:middle;margin-left:10px;font:700 18px {FONT};letter-spacing:.14em;text-transform:uppercase;color:{DARK};">{BRAND}</span>
    </td></tr>
    <tr><td style="background:#ffffff;border-left:6px solid {ACCENT};padding:30px 32px;">
      <h1 style="margin:0 0 18px;font:700 24px/1.15 {FONT};letter-spacing:.02em;text-transform:uppercase;color:{HEAD};">{e(m.heading)}</h1>
      {paragraphs}{facts}{button}{note}
    </td></tr>
    <tr><td style="background:{DARK};padding:18px 32px;font:12px/1.6 {FONT};color:#9a9ea1;">
      {BRAND}: trust the dataset behind your research.<br>
      You get this email because you registered a dataset on {BRAND}.
    </td></tr>
  </table>
</td></tr></table>
</body></html>"""


def build(m: Mail, to: str) -> EmailMultiAlternatives:
    subject = " ".join(m.subject.split())  # one line, whatever the dataset name contains
    message = EmailMultiAlternatives(subject, _text(m), to=[to])
    message.attach_alternative(_html(m), "text/html")
    # Django would build the Message-ID from this computer's name (like "UAS-LEGION"), which
    # spam filters dislike. Use the sender's own domain, as normal mail does.
    domain = parseaddr(settings.DEFAULT_FROM_EMAIL)[1].partition("@")[2]
    if domain:
        message.extra_headers["Message-ID"] = make_msgid(domain=domain)
    message.mixed_subtype = "related"  # lets the HTML point at the inline logo
    if LOGO.exists():
        logo = MIMEImage(LOGO.read_bytes(), _subtype="png")
        logo.add_header("Content-ID", "<logo>")
        logo.add_header("Content-Disposition", "inline", filename="verichain.png")
        message.attach(logo)
    return message
