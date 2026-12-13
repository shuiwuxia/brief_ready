"""Shared helpers for the browser journeys."""
import os, urllib.request

BASE = os.environ.get("BASE_URL", "http://localhost:3111")

def demo_cookie():
    """Signs in to the demo account the same way the button does and returns the cookie for Playwright."""
    req = urllib.request.Request(BASE + "/api/auth/demo", method="POST", data=b"")
    with urllib.request.urlopen(req) as r:
        raw = r.headers.get("set-cookie", "")
    name, value = raw.split(";")[0].split("=", 1)
    host = BASE.split("//")[1].split(":")[0]
    return {"name": name, "value": value, "domain": host, "path": "/"}

def login(page):
    """Gives this page's browser context a demo-account session."""
    page.context.add_cookies([demo_cookie()])
    return page

def google_cookie(secret, name="Test User", email="test@example.com"):
    """A signed 'google' session, built with the server's secret, to test what a Google user sees (no real Google call)."""
    import base64, hashlib, hmac, json, time
    b = lambda x: base64.urlsafe_b64encode(x).rstrip(b"=").decode()
    body = b(json.dumps({"kind": "google", "name": name, "email": email, "exp": int(time.time()) + 3600}).encode())
    mac = b(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest())
    host = BASE.split("//")[1].split(":")[0]
    return {"name": "br_session", "value": f"{body}.{mac}", "domain": host, "path": "/"}
