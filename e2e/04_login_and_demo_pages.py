import os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import BASE as B, google_cookie
from playwright.sync_api import sync_playwright

def ok(label, cond): print(("PASS " if cond else "FAIL ") + label); return cond
good = True
with sync_playwright() as p:
    b = p.chromium.launch(); errs = []
    ctx = b.new_context(viewport={"width":1280,"height":900}); pg = ctx.new_page()
    pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)

    # ---- signed out: only the login screen; protected pages send you back
    pg.goto(B)
    good &= ok("login screen shows Google button", pg.get_by_role("link", name="Sign in with Google").count()==1)
    good &= ok("login screen shows demo button below it", pg.get_by_role("button", name="Use the demo account").count()==1)
    for path in ["/extension","/demo/mail","/demo/chat"]:
        pg.goto(B+path); good &= ok(f"{path} signed out -> login", pg.url.rstrip("/")==B.rstrip("/") and pg.get_by_text("Use the demo account").count()==1)
    pg.get_by_role("link", name="Sign in with Google").click() if False else pg.goto(B+"/api/auth/google")
    good &= ok("Google not configured -> friendly message", pg.get_by_text(re.compile("isn't set up on this server")).count()==1)

    # ---- demo account
    pg.get_by_role("button", name="Use the demo account").click()
    pg.get_by_role("button", name=re.compile("Try the demo")).wait_for(timeout=15000)
    good &= ok("demo lands in the app, header says Demo account", pg.get_by_text("Demo account").first.is_visible() and pg.get_by_role("button", name="Sign out").count()==1)
    pg.goto(B+"/extension")
    good &= ok("extension page has install steps", pg.get_by_role("heading", name="Install the Chrome extension").count()==1 and pg.get_by_text("Load unpacked").count()>=1)
    good &= ok("extension page has no 'what we tested' table", pg.get_by_text("What we tested").count()==0)
    good &= ok("demo sees practice links", pg.get_by_role("link", name="Open the practice mailbox").count()==1 and pg.get_by_role("link", name="Open the practice chat").count()==1)

    for kind, label in [("mail","mailbox"),("chat","chat")]:
        pg.goto(f"{B}/demo/{kind}"); pg.locator("[data-briefready-panel]").wait_for(state="attached", timeout=15000)
        P = lambda name: pg.get_by_role("button", name=re.compile(name)).first
        good &= ok(f"{kind}: panel starts closed (launcher only)", not pg.get_by_role("button", name=re.compile("Check this conversation")).first.is_visible())
        pg.get_by_role("button", name="BriefReady").first.click()
        good &= ok(f"{kind}: panel asks for a pasted message", pg.get_by_label("Paste the client's message").is_visible())
        # copy Asha's newest message with the page's own Copy button, then paste it into the panel
        def copy_latest():
            pg.context.grant_permissions(["clipboard-read","clipboard-write"], origin=B)
            pg.locator("[data-from=client]").last.get_by_role("button", name="Copy").click(); pg.wait_for_timeout(300)
            return pg.evaluate("navigator.clipboard.readText()")
        first = copy_latest()
        pg.get_by_label("Paste the client's message").fill(first)
        P("Check this message").click(); pg.get_by_text("Questions to send").wait_for(timeout=40000)
        P("Lock as agreed scope").click(); pg.get_by_text(re.compile("Agreed scope locked on")).wait_for()
        pg.get_by_role("button", name="Client writes again").click(); pg.wait_for_timeout(2500 if kind=="chat" else 1000)
        second = copy_latest(); good &= ok(f"{kind}: copied the new client message", "live chat" in second)
        pg.get_by_label("Paste the client's new message").fill(second)
        P("Check for changes").click(); pg.get_by_text(re.compile("beyond what was agreed")).first.wait_for(timeout=40000)
        tags = pg.locator(".tag").all_inner_texts(); good &= ok(f"{kind}: flags {tags}", "Something extra" in tags and "Date changed" in tags)
        pg.screenshot(path=f"e2e/out/04-{kind}.png")
        # you can reply like in a real app
        if kind=="mail":
            pg.get_by_role("button", name=re.compile("Reply")).click(); pg.get_by_label("Write a reply").fill("Thanks Asha, I'll look at that.")
            pg.get_by_role("button", name="Send", exact=True).click()
        else:
            pg.get_by_label("Type a message").fill("Thanks Asha, I'll look at that."); pg.get_by_label("Send").click()
        good &= ok(f"{kind}: my reply appears in the thread", pg.locator("[data-from=me]", has_text="I'll look at that").count()==1)
        # another conversation has its own state (no lock), and coming back keeps the lock
        pg.get_by_role("button", name=re.compile("Ravi")).first.click(); pg.wait_for_timeout(1000)
        pg.get_by_role("button", name=re.compile("Asha")).first.click(); pg.wait_for_timeout(1000)
        good &= ok(f"{kind}: the lock is still there after switching conversations", pg.get_by_text(re.compile("Agreed scope locked on")).count()==1)
        pg.reload(); pg.locator("[data-briefready-panel]").wait_for(state="attached")
        good &= ok(f"{kind}: refresh keeps the conversation as it was", pg.locator("[data-from=client]", has_text="live chat").count()==1 and pg.locator("[data-from=me]", has_text="I'll look at that").count()==1)
        pg.get_by_role("button", name="Start over").click(); pg.wait_for_timeout(800)
        good &= ok(f"{kind}: start over resets the conversation", pg.locator("[data-from=client]", has_text="live chat").count()==0)
        pg.get_by_role("button", name="BriefReady").first.click()
        good &= ok(f"{kind}: start over also clears the panel", pg.get_by_text(re.compile("Agreed scope locked on")).count()==0)

    # ---- a Google user: extension steps yes, practice apps no
    ctx2 = b.new_context(viewport={"width":1280,"height":900}); ctx2.add_cookies([google_cookie(os.environ.get("AUTH_SECRET","briefready-dev-only-secret-do-not-use-in-production"))])
    g = ctx2.new_page(); g.goto(B)
    good &= ok("google user reaches the app", g.get_by_role("button", name=re.compile("Try the demo")).count()==1)
    g.goto(B+"/extension")
    good &= ok("google user sees install steps but no practice links", g.get_by_text("Load unpacked").count()>=1 and g.get_by_role("link", name="Open the practice mailbox").count()==0)
    g.goto(B+"/demo/mail"); good &= ok("google user cannot open the practice mailbox", g.get_by_role("link", name="Open the practice mailbox").count()==0 and g.url.rstrip("/")==B.rstrip("/"))
    # forged cookie is refused
    ctx3 = b.new_context(); ctx3.add_cookies([{**google_cookie("wrong-secret-wrong-secret"),}]); f = ctx3.new_page(); f.goto(B)
    good &= ok("forged session cookie is refused", f.get_by_text("Use the demo account").count()==1)
    # sign out
    pg.goto(B); pg.get_by_role("button", name="Sign out").click(); pg.get_by_text("Use the demo account").wait_for(timeout=10000)
    good &= ok("sign out returns to the login screen", True)
    good &= ok("no console or page errors", not errs)
    if errs: print(errs[:4])
    b.close()
sys.exit(0 if good else 1)
