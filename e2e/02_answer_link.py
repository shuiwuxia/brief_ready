import os
import re, time, json, datetime
import sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import login
from playwright.sync_api import sync_playwright
import os
BASE=os.environ.get("BASE_URL","http://localhost:3111")
MSG="Hi there, we need a simple, modern booking portal for our clinic ASAP. Patients should book online and we want it easy to manage."
def score(pg):
    t = pg.locator("text=/Not ready|Almost ready|Ready|Blocked/").first.inner_text()
    return pg.locator("div").filter(has_text=re.compile(r"^\d{1,3}$")).first.inner_text() if False else t
with sync_playwright() as p:
    b = p.chromium.launch()
    owner = b.new_context(viewport={"width":1440,"height":900}); pg = owner.new_page(); login(pg)
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.fill("#client-message", MSG); pg.get_by_role("button", name=re.compile("Check this request")).click()
    pg.wait_for_selector("text=Overview", timeout=30000)
    before = pg.get_by_role("button", name=re.compile(r"Send \d+ questions")).inner_text()
    pg.get_by_role("tab", name=re.compile("Questions")).click()
    pg.get_by_label("Your name (shown to your client, optional)").fill("Asha")
    pg.get_by_role("button", name=re.compile("Create link for")).click()
    pg.wait_for_selector("text=Your answer link is ready")
    url = pg.get_by_role("textbox", name="Answer link").input_value()

    client = b.new_context(viewport={"width":420,"height":900}); cp = client.new_page()
    cp.goto(url); cp.wait_for_selector("text=A few quick questions")
    # empty submit gives a friendly message
    cp.get_by_role("button", name="Send my answers").click()
    print("empty submit msg:", cp.locator("p[role=alert]").inner_text())
    cp.locator("select").first.select_option("INR"); cp.get_by_placeholder("For example 50000").fill("60,000")
    d = (datetime.date.today()+datetime.timedelta(days=60)); cp.locator("input[type=date]").fill(d.isoformat())
    cp.get_by_placeholder("Type your answer").nth(0).fill("Dr. Asha Rao")   # sign-off question
    cp.get_by_label("Website").check(); cp.get_by_label("Android app").check()
    # second question text areas left blank on purpose; payments -> not sure
    cp.get_by_label("Not sure yet").last.check()
    btn = cp.get_by_role("button", name="Send my answers"); btn.dblclick()   # double click on purpose
    cp.wait_for_selector("text=Thank you!", timeout=15000); cp.screenshot(path="e2e/out/s2-client-thanks.png")
    # refresh after submit: must say already sent, never a blank form
    cp.reload(); cp.wait_for_selector("text=Already sent", timeout=10000); print("reload after submit: Already sent OK")

    # owner tab picks it up by itself
    t0=time.time()
    pg.wait_for_selector("text=Your client answered", timeout=30000); print("owner saw answers after %.1fs" % (time.time()-t0))
    pg.wait_for_selector("text=Their answers were added", timeout=30000)
    pg.screenshot(path="e2e/out/s2-owner-answered.png")
    thread = pg.locator("section[aria-label='Conversation with the client']").inner_text()
    print("thread has reply:", "answer link" in thread, "|", [l for l in thread.splitlines() if re.search(r"Budget|Deadline|Platform|Decision", l)][:5])
    pg.get_by_role("tab", name="Overview").click()
    print("summary:", pg.locator("text=/Not ready|Almost ready|Ready to quote|Blocked/").first.inner_text())
    after = pg.get_by_role("button", name=re.compile(r"Send \d+ questions|Open brief|Brief")).first.inner_text()
    print("button before/after:", before, "->", after)
    # refresh the owner page: no duplicate reply
    pg.reload(); pg.wait_for_selector("text=Overview"); time.sleep(10)
    thread2 = pg.locator("section[aria-label='Conversation with the client']").inner_text()
    print("reply count after refresh+wait:", thread2.count("answer link"))
    # a stolen/guessed owner key does nothing
    r = pg.request.get(BASE+"/api/links/"+url.rsplit("/",1)[1]+"/result", headers={"x-owner-key":"wrong"}); print("wrong key ->", r.status)
    print("errors:", errs[:5]); b.close()
