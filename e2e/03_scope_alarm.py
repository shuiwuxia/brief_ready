import os
import re, time
import sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import login
from playwright.sync_api import sync_playwright
import os
B=os.environ.get("BASE_URL","http://localhost:3111")
MSG="Hi, we need a booking portal for our clinic. Our budget is ₹50,000. We need it live by 15 March 2027."
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={"width":1440,"height":1000}); pg=ctx.new_page(); login(pg)
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
    pg.goto(B); pg.fill("#client-message", MSG); pg.get_by_role("button", name=re.compile("Check this request")).click()
    pg.wait_for_selector("text=Overview", timeout=30000)
    # Brief tab shows the callout; lock from there
    pg.get_by_role("tab", name="Brief").click()
    pg.get_by_role("button", name="Lock as agreed scope").first.click()
    pg.wait_for_selector("text=Agreed scope locked on")
    print("locked:", pg.locator("text=/\\d+ agreed points?/").first.inner_text())
    pg.screenshot(path="e2e/out/s3-locked.png")

    box = pg.get_by_label("Check a new message")
    box.fill("Looks great! Can you also add a live chat feature? And we now need it live by 1 March 2027. __FAKE_BAD_FLAG__")
    btn = pg.get_by_role("button", name="Check against agreed scope"); btn.dblclick()
    pg.get_by_text(re.compile("things go beyond")).first.wait_for(timeout=30000)
    print("headline:", pg.get_by_text(re.compile("beyond what was agreed|Nothing goes beyond")).first.inner_text())
    print("flag kinds:", pg.get_by_text(re.compile("^(Something extra|Date changed|Budget changed|Conflicts with what was agreed)$")).all_inner_texts())
    print("discard note:", pg.get_by_text(re.compile("discarded because")).first.inner_text())
    print("date line:", pg.get_by_text(re.compile("Agreed: .*Now:")).first.inner_text())
    pg.get_by_role("radio", name=re.compile("This is included")).click()
    inc = pg.get_by_label("Reply text").input_value(); pg.get_by_role("radio", name=re.compile("more time or budget")).click()
    ext = pg.get_by_label("Reply text").input_value()
    print("included reply has chat:", "live chat" in inc, "| extra reply mentions agreed date:", "15 March 2027" in ext)
    pg.screenshot(path="e2e/out/s3-flags.png", full_page=False)
    print("entries after double click:", pg.locator("section button[aria-expanded]").count())

    # same message again -> still one entry
    box.fill("Looks great! Can you also add a live chat feature? And we now need it live by 1 March 2027. __FAKE_BAD_FLAG__")
    pg.get_by_role("button", name="Check against agreed scope").click(); pg.wait_for_timeout(2500)
    print("entries after re-check same text:", pg.locator("section button[aria-expanded]").count())

    # harmless message
    box.fill("Thanks, this looks great!"); pg.get_by_role("button", name="Check against agreed scope").click()
    pg.wait_for_selector("text=Nothing goes beyond what was agreed"); print("harmless OK; entries:", pg.locator("section button[aria-expanded]").count())

    # AI down -> code-only rules
    box.fill("__FAKE_AI_DOWN__ We now need it live by 1 February 2027."); pg.get_by_role("button", name="Check against agreed scope").click()
    pg.get_by_text(re.compile("We checked dates, amounts")).first.wait_for(timeout=40000)
    print("degraded banner:", pg.get_by_text(re.compile("We checked dates, amounts")).first.inner_text()[:200].replace("\n"," "))
    pg.screenshot(path="e2e/out/s3-degraded.png")

    # refresh keeps everything
    pg.reload(); pg.wait_for_selector("text=Overview"); pg.get_by_role("tab", name=re.compile("Changes")).click()
    print("after refresh entries:", pg.locator("section button[aria-expanded]").count(), "| still locked:", pg.locator("text=Agreed scope locked on").count()==1)
    print("tab badge:", pg.get_by_role("tab", name=re.compile("Changes")).inner_text())

    # adding a reply with a lock auto-checks it
    pg.get_by_role("button", name=re.compile("Add the client's reply")).click()
    pg.get_by_label(re.compile("reply", re.I)).last.fill("Also, can you add a gallery page? Thanks")
    pg.get_by_role("button", name="Update results").click()
    pg.wait_for_selector("text=/Reply added|goes beyond what was agreed/", timeout=40000); pg.wait_for_timeout(6000)
    print("auto-check tab:", pg.get_by_role("tab", name=re.compile("Changes")).get_attribute("aria-selected"), "| entries:", pg.locator("section button[aria-expanded]").count())
    pg.screenshot(path="e2e/out/s3-auto.png")

    # remove lock
    pg.on("dialog", lambda d: d.accept())
    pg.get_by_role("button", name="Remove").click(); pg.wait_for_selector("text=Protect what you agreed")
    print("removed OK"); print("errors:", errs[:6]); b.close()
