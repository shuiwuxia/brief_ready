"""The demo sign-in shows its login details; the practice mailbox folders, compose, star and spam all work."""
import os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import BASE, demo_cookie
from playwright.sync_api import sync_playwright

ok = True
def check(name, cond):
    global ok; print(("PASS " if cond else "FAIL ") + name); ok = ok and bool(cond)

with sync_playwright() as p:
    b = p.chromium.launch(); errs = []
    # 1. sign-in screen
    ctx = b.new_context(viewport={"width": 1280, "height": 900}); pg = ctx.new_page()
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE)
    check("login screen shows the demo email and password", pg.get_by_text("demo@briefready.app").count() >= 1 and pg.get_by_text("demo1234").count() >= 1)
    check("fields are filled in", pg.input_value("#demo-email") == "demo@briefready.app" and pg.input_value("#demo-password") == "demo1234")
    pg.fill("#demo-password", "wrong"); pg.get_by_role("button", name="Use the demo account").click()
    pg.wait_for_selector("text=That isn't the demo login", timeout=8000); check("wrong password gets a clear message", True)
    pg.fill("#demo-password", "demo1234"); pg.get_by_role("button", name="Use the demo account").click()
    pg.wait_for_selector("#client-message", timeout=15000); check("correct details sign in", True)
    check("account chip says Demo account", pg.get_by_text("Demo account").count() >= 1)
    # 2. mailbox
    pg.goto(BASE + "/demo/mail"); pg.wait_for_selector("text=Booking portal for our clinic", timeout=15000)
    check("account name visible in the mailbox", pg.get_by_text("Demo account").count() >= 1)
    nav = pg.get_by_label("Folders").first
    nav.get_by_role("button", name=re.compile("^Spam")).click()
    check("Spam folder has the two spam mails", pg.get_by_text("You have won a free holiday").count() >= 1 and pg.get_by_text("Cheap watches").count() >= 1)
    nav.get_by_role("button", name=re.compile("^Starred")).click()
    check("Starred is empty at first", pg.get_by_text("No starred conversations").count() == 1)
    nav.get_by_role("button", name=re.compile("^Sent")).click()
    check("Sent shows the reply already sent", pg.get_by_text("Re: Booking portal for our clinic").count() >= 1)
    # compose + send
    pg.get_by_role("button", name=re.compile("Compose")).first.click()
    pg.get_by_role("textbox", name="To", exact=True).fill("friend@example.org"); pg.get_by_role("textbox", name="Subject").fill("Hello from the demo"); pg.get_by_role("textbox", name="Message", exact=True).fill("Just testing the mailbox.")
    pg.get_by_role("button", name="Send", exact=True).click(); pg.wait_for_selector("text=Message sent", timeout=5000)
    check("sent mail appears in Sent", pg.get_by_text("Hello from the demo").count() >= 1)
    # empty compose refused
    pg.get_by_role("button", name=re.compile("Compose")).first.click(); pg.get_by_role("button", name="Send", exact=True).click()
    check("empty message is refused politely", pg.get_by_text("Add who it is to").count() == 1)
    # close with content saves a draft
    pg.get_by_role("textbox", name="To", exact=True).fill("a@b.co"); pg.get_by_role("textbox", name="Subject").fill("Half written"); pg.get_by_label("Close and save draft").click()
    nav.get_by_role("button", name=re.compile("^Drafts")).click()
    check("closed message is saved as a draft", pg.get_by_text("Half written").count() >= 1)
    pg.get_by_text("Half written").first.click(); pg.get_by_role("button", name="Discard").click()
    check("draft can be discarded", pg.get_by_text("Half written").count() == 0)
    # star + spam
    nav.get_by_role("button", name=re.compile("^Inbox")).click()
    pg.get_by_text("Booking portal for our clinic").first.click()
    pg.get_by_role("button", name=re.compile("Star this conversation")).click()
    nav.get_by_role("button", name=re.compile("^Starred")).click()
    check("starred conversation is listed under Starred", pg.get_by_text("Booking portal for our clinic").count() >= 1)
    nav.get_by_role("button", name=re.compile("^Inbox")).click()
    pg.get_by_text("Lunch on Friday?").first.click(); pg.get_by_role("button", name="Report spam").click()
    check("reported mail leaves the Inbox", pg.get_by_role("button", name=re.compile("Lunch on Friday")).count() == 0)
    nav.get_by_role("button", name=re.compile("^Spam")).click()
    check("and shows up in Spam", pg.get_by_text("Lunch on Friday?").count() >= 1)
    pg.get_by_text("Lunch on Friday?").first.click(); pg.get_by_role("button", name="Not spam").click()
    nav.get_by_role("button", name=re.compile("^Inbox")).click()
    check("Not spam brings it back", pg.get_by_text("Lunch on Friday?").count() >= 1)
    # search
    pg.get_by_label("Search mail").first.fill("invoice")
    check("search filters the list", pg.get_by_text("Invoice #204").count() >= 1 and pg.get_by_text("This week in design").count() == 0)
    # state survives a reload
    pg.get_by_label("Search mail").first.fill(""); pg.reload(); pg.wait_for_selector("text=Booking portal for our clinic", timeout=15000)
    nav = pg.get_by_label("Folders").first; nav.get_by_role("button", name=re.compile("^Sent")).click()
    check("sent mail survives a reload", pg.get_by_text("Hello from the demo").count() >= 1)
    # mobile
    m = b.new_context(viewport={"width": 390, "height": 800}); m.add_cookies([demo_cookie()]); mp = m.new_page()
    mp.on("pageerror", lambda e: errs.append(str(e)))
    mp.goto(BASE + "/demo/mail"); mp.wait_for_selector("h1:has-text('Booking portal')", timeout=15000)
    mp.get_by_role("button", name=re.compile("‹ Inbox")).click()
    mp.get_by_role("tab", name="Spam").click(); check("mobile: folder tabs work", mp.get_by_text("Cheap watches").count() >= 1)
    check("mobile: Compose button present", mp.get_by_role("button", name=re.compile("Compose")).count() >= 1)
    check("mobile: no sideways scroll", mp.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
    mp.screenshot(path="e2e/out/mail-mobile.png")
    pg.screenshot(path="e2e/out/mail-desktop.png")
    check("no page errors", not errs); b.close()
sys.exit(0 if ok else 1)
