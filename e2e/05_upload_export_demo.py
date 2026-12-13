import os
import re, csv, io
import sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import login
from playwright.sync_api import sync_playwright
import os
B=os.environ.get("BASE_URL","http://localhost:3111")
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={"width":1280,"height":900}, accept_downloads=True); pg=ctx.new_page(); errs=[]; login(pg)
    pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
    pg.goto(B)
    # empty submit
    pg.get_by_role("button", name="Check this request").click()
    print("empty submit msg:", pg.get_by_text("Paste the client's message first.").count()>=1)
    # file uploads
    f=pg.locator("#message-file")
    for name in ["doc.pdf","bad.txt","empty.txt"]:
        f.set_input_files(f"e2e/fixtures/{name}"); print(name, "->", pg.locator("[role=alert]").first.inner_text()[:80])
    f.set_input_files("e2e/fixtures/mail.eml"); print("eml status:", pg.locator("[role=status]").first.inner_text()[:90])
    print("textarea has subject:", "Subject: Booking portal" in pg.locator("#client-message").input_value())
    # double click on submit
    btn=pg.get_by_role("button", name="Check this request"); btn.dblclick()
    pg.get_by_text("Conversation with the client").wait_for(timeout=40000)
    print("results shown; recent sessions in storage:", pg.evaluate("Object.keys(localStorage).length"))
    pg.reload(); pg.get_by_text("Conversation with the client").wait_for(timeout=10000); print("refresh keeps results: True")
    # exports
    pg.get_by_role("tab", name=re.compile("^Brief")).click()
    with pg.expect_download() as d: pg.get_by_role("button", name="Download .md").click()
    dl=d.value; txt=open(dl.path(),encoding="utf8").read(); print("md:", dl.suggested_filename, "| starts:", txt.splitlines()[0])
    with pg.expect_download() as d: pg.get_by_role("button", name="Tasks .csv").click()
    dl=d.value; raw=open(dl.path(),encoding="utf8").read(); rows=list(csv.reader(io.StringIO(raw)))
    print("csv:", dl.suggested_filename, "| header:", rows[0], "| rows:", len(rows)-1, "| first:", rows[1][:1] if len(rows)>1 else None)
    # print layout shows only the brief
    pg.emulate_media(media="print"); 
    vis=pg.evaluate("""() => { const vis = e => getComputedStyle(e).visibility==='visible' && e.getBoundingClientRect().height>0;
       return {header: vis(document.querySelector('header')||document.body.firstElementChild), brief: vis(document.querySelector('.print-area')), buttons: [...document.querySelectorAll('.print-area button')].filter(vis).length} }""")
    print("print view:", vis); pg.screenshot(path="e2e/out/s5-print.png"); pg.emulate_media(media="screen")
    pg.screenshot(path="e2e/out/s5-brief.png")
    # demo button on a fresh visit
    pg2 = ctx.new_page(); pg2.goto(B)
    pg2.evaluate("localStorage.clear()"); pg2.reload()
    pg2.get_by_role("button", name=re.compile("Try the demo")).click()
    pg2.get_by_text("Conversation with the client").wait_for(timeout=40000); print("demo button works")
    print("errors:", errs[:3]); b.close()
