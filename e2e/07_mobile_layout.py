import os
import re
import sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import login
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={"width":375,"height":780}); pg=ctx.new_page(); login(pg)
    pg.goto(os.environ.get("BASE_URL","http://localhost:3111")); pg.screenshot(path="e2e/out/m-home.png", full_page=True)
    ov=lambda: pg.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
    print("home overflow:", ov())
    pg.get_by_role("button", name=re.compile("Try the demo")).click(); pg.get_by_text("Conversation with the client").wait_for(timeout=40000)
    for t in ["Brief","Questions","Changes"]:
        pg.get_by_role("tab", name=re.compile("^"+t)).click(); pg.wait_for_timeout(300); print(t,"overflow:", ov())
    pg.get_by_role("tab", name=re.compile("^Brief")).click(); pg.screenshot(path="e2e/out/m-brief.png")
    for path in ["/extension","/demo/mail","/demo/chat"]:
        pg.goto(os.environ.get("BASE_URL","http://localhost:3111")+path); pg.wait_for_timeout(800); print(path,"overflow:", ov())
    pg.screenshot(path="e2e/out/m-demo.png"); b.close()
