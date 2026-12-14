"""A Google user's briefs follow them to a second device; a demo user's do not. No real Google call: the session cookie is signed with the test secret."""
import os, re, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import BASE, google_cookie, login
from playwright.sync_api import sync_playwright

SECRET = os.environ.get("AUTH_SECRET", "e2e-test-secret-0123456789abcdef")
EMAIL = f"sync-{int(time.time())}@example.com"
MSG = "Hi, we need a booking portal for our clinic. Patients book online, budget 50000 rupees, live by 15 March 2027."
ok = True
def check(name, cond):
    global ok; print(("PASS " if cond else "FAIL ") + name); ok = ok and bool(cond)

with sync_playwright() as p:
    b = p.chromium.launch()
    errs = []
    # device 1: laptop
    c1 = b.new_context(viewport={"width": 1440, "height": 900}); c1.add_cookies([google_cookie(SECRET, "Sync User", EMAIL)])
    a = c1.new_page(); a.on("pageerror", lambda e: errs.append(str(e)))
    a.goto(BASE); a.fill("#client-message", MSG); a.get_by_role("button", name=re.compile("check", re.I)).first.click()
    a.wait_for_selector("text=Overview", timeout=30000)
    a.wait_for_timeout(3500)  # the copy goes to the account about a second after each change
    # device 2: phone, fresh browser, same account
    c2 = b.new_context(viewport={"width": 390, "height": 800}); c2.add_cookies([google_cookie(SECRET, "Sync User", EMAIL)])
    ph = c2.new_page(); ph.on("pageerror", lambda e: errs.append(str(e)))
    ph.goto(BASE)
    try:
        ph.wait_for_selector("text=Your recent briefs", timeout=15000); seen = True
    except Exception: seen = False
    check("second device shows the brief made on the first", seen)
    if seen:
        ph.get_by_text(re.compile("booking portal", re.I)).first.click()
        try: ph.wait_for_selector("text=Overview", timeout=10000); opened = True
        except Exception: opened = False
        check("it opens with the full brief", opened)
    # the saved-where wording matches the account type
    c5 = b.new_context(); c5.add_cookies([google_cookie(SECRET, "Sync User", "fresh-" + EMAIL)]); pg2 = c5.new_page(); pg2.goto(BASE); pg2.wait_for_selector("#client-message", timeout=15000); pg2.wait_for_timeout(1000)
    check("Google user is told briefs are also on the account", pg2.get_by_text("Saved on this device and your account").count() == 1)
    check("no 'only in this browser' for a Google user", pg2.get_by_text("Saved only in this browser").count() == 0)
    check("no stale 'no account needed' line", pg2.get_by_text("No account or sign-up needed").count() == 0)
    # a different Google account sees nothing
    c3 = b.new_context(); c3.add_cookies([google_cookie(SECRET, "Other", "other-" + EMAIL)])
    o = c3.new_page(); o.goto(BASE); o.wait_for_timeout(4000)
    check("another account does not see it", o.get_by_text("Your recent briefs").count() == 0)
    # demo account is never synced
    c4 = b.new_context(); d = c4.new_page(); login(d); d.goto(BASE); d.wait_for_timeout(4000)
    check("demo account does not see it", d.get_by_text("Your recent briefs").count() == 0)
    check("demo user is told briefs stay in this browser", d.get_by_text("Saved only in this browser").count() == 1)
    # API is closed to demo / signed-out
    r = b.new_context().request.get(BASE + "/api/briefs"); check("signed-out API call gets 401", r.status == 401)
    r = c4.request.get(BASE + "/api/briefs"); check("demo API call gets 401", r.status == 401)
    check("no page errors", not errs)
    b.close()
sys.exit(0 if ok else 1)
