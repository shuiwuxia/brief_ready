import os
import re, sys, time, json
import sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import login
from playwright.sync_api import sync_playwright
import os
BASE=os.environ.get("BASE_URL","http://localhost:3111")
MSG="Hi there, we need a simple, modern booking portal for our clinic ASAP. Patients should book online and we want it easy to manage."
with sync_playwright() as p:
    b = p.chromium.launch()
    owner = b.new_context(viewport={"width":1440,"height":900}); pg = owner.new_page(); login(pg)
    errs=[]; pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.fill("#client-message", MSG); pg.get_by_role("button", name=re.compile("check", re.I)).first.click()
    pg.wait_for_selector("text=Overview", timeout=30000)
    pg.get_by_role("tab", name=re.compile("Questions")).click()
    pg.wait_for_selector("text=Or send one link instead of an email", timeout=10000)
    pg.screenshot(path="e2e/out/s2-owner-before.png")
    pg.get_by_label("Your name (shown to your client, optional)").fill("Asha")
    btn = pg.get_by_role("button", name=re.compile("Create link for"))
    print("create button:", btn.inner_text())
    btn.dblclick()   # double click on purpose
    pg.wait_for_selector("text=Your answer link is ready", timeout=10000)
    url = pg.get_by_role("textbox", name="Answer link").input_value(); print("link:", url)
    pg.screenshot(path="e2e/out/s2-owner-link.png")
    # client in a separate browser context (no shared storage)
    client = b.new_context(viewport={"width":420,"height":900}); cp = client.new_page()
    cp.goto(url); cp.wait_for_selector("text=A few quick questions", timeout=15000)
    cp.screenshot(path="e2e/out/s2-client-form.png", full_page=True)
    labels = cp.locator("label[for^=q-]").all_inner_texts(); print("questions:", labels)
    # refresh keeps a draft
    cp.locator("textarea").first.fill("Draft survives refresh") if cp.locator("textarea").count() else None
    cp.reload(); cp.wait_for_selector("text=A few quick questions")
    print("draft kept:", cp.locator("textarea").first.input_value() if cp.locator("textarea").count() else "n/a")
    json.dump({"url":url}, open("e2e/out/link.json","w"))
    print("errors:", errs[:5])
    b.close()
