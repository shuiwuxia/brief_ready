import os
import re, tempfile, os, time
import sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import login
from playwright.sync_api import sync_playwright
ROOT=os.environ.get("ROOT",os.getcwd())
EXT=f"{ROOT}/extension/dist"
GMAIL=WA="<p>fixture page standing in for the real site</p>"
def page_html(body): return f"<!doctype html><html><head><meta charset='utf-8'><title>fixture</title></head><body>{body}</body></html>"

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), channel="chromium", headless=True, viewport={"width":1280,"height":900},
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=15000)
    print("extension loaded, service worker:", sw.url.split("/")[-1])
    sw.evaluate("chrome.storage.sync.set({apiBase: '"+os.environ.get('BASE_URL','http://localhost:3111')+"'})")
    ctx.route("https://mail.google.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body=page_html(GMAIL)))
    ctx.route("https://web.whatsapp.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body=page_html(WA)))
    errs=[]

    MSG1 = "Hi, we need a booking portal for our clinic. Our budget is Rs. 50,000 and we want it live by 15 March 2027."
    MSG2 = "Thanks! Can you also add a live chat feature for patients? We now need it live by 1 March 2027."
    for label, url, name in [("gmail", "https://mail.google.com/mail/u/0/#inbox/abc", "Gmail"), ("whatsapp", "https://web.whatsapp.com/", "WhatsApp Web")]:
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(url); pg.locator("[data-briefready-panel]").wait_for(state="attached", timeout=15000)
        pg.get_by_role("button", name="BriefReady").first.click()
        print(f"[{label}] panel mentions the site:", pg.get_by_text(re.compile(name)).count()>=1)
        pg.get_by_label("Paste the client's message").fill(MSG1)
        pg.get_by_role("button", name="Check this message").click(); pg.get_by_text("Questions to send").wait_for(timeout=40000)
        print(f"[{label}] audit through the background worker OK")
        pg.get_by_role("button", name="Lock as agreed scope").click(); pg.get_by_text(re.compile("Agreed scope locked on")).wait_for()
        pg.get_by_label("Paste the client's new message").fill(MSG2)
        pg.get_by_role("button", name="Check for changes").click(); pg.get_by_text(re.compile("beyond what was agreed")).first.wait_for(timeout=40000)
        print(f"[{label}] flags:", pg.locator(".tag").all_inner_texts())
        pg.reload(); pg.locator("[data-briefready-panel]").wait_for(state="attached"); pg.get_by_role("button", name="BriefReady").first.click(); pg.wait_for_timeout(800)
        print(f"[{label}] lock survives reload:", pg.get_by_text(re.compile("Agreed scope locked on")).count()==1)
        pg.screenshot(path=f"e2e/out/06-{label}.png")

    # ---------------- a site the extension must NOT touch ----------------
    other = ctx.new_page(); ctx.route("https://example.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body=page_html("<p>hello</p>")))
    other.goto("https://example.com/"); other.wait_for_timeout(800)
    print("[other site] panel injected:", other.locator("[data-briefready-panel]").count())
    # toolbar click path: send the toggle message the background sends
    print("errors:", errs[:5]); ctx.close()
