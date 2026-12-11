import sys, os
from playwright.sync_api import sync_playwright

OUT = "/tmp/v2-out1"
SHOTS = "/home/hatch/workspace/make-fun/token-radar-v2/screenshots"
CHROME = os.path.expanduser("~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome")
base = f"file://{OUT}/dashboard/index.html"

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1: board — scroll so controls + top rows fill the frame
    page.goto(base)
    page.wait_for_selector("tbody tr")
    page.wait_for_timeout(400)
    rows = page.eval_on_selector_all("tbody tr", "els => els.length")
    print("board rows rendered:", rows)
    page.eval_on_selector("section[aria-label='Ranked board']", "el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 16)")
    page.wait_for_timeout(300)
    page.screenshot(path=f"{SHOTS}/1-board.png")

    # 2: detail — open rank #1, scroll dialog to the farm plan
    page.goto(base)
    page.wait_for_selector("tbody tr")
    page.click("tbody tr:first-child")
    page.wait_for_selector("#detail[open]")
    page.wait_for_timeout(300)
    steps = page.eval_on_selector_all(".steps li", "els => els.length")
    print("detail steps:", steps)
    page.eval_on_selector("#detail", "el => { el.scrollTop = 0; }")
    page.wait_for_timeout(300)
    page.screenshot(path=f"{SHOTS}/2-detail.png")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)

    # 3: filtered — Risk Curators category (largest watchlist cluster)
    page.goto(base + "#cat=Risk%20Curators")
    page.wait_for_selector("tbody tr")
    page.wait_for_timeout(300)
    page.eval_on_selector("section[aria-label='Ranked board']", "el => el.scrollIntoView()")
    page.wait_for_timeout(300)
    line = page.eval_on_selector(".result-line", "el => el.textContent")
    print("filtered:", line)
    page.screenshot(path=f"{SHOTS}/3-filtered.png")

    # 4: methodology (instant scroll: the page's smooth scrolling would
    # otherwise still be travelling when the shutter fires)
    page.goto(base)
    page.wait_for_selector("tbody tr")
    page.evaluate("document.documentElement.style.scrollBehavior = 'auto'")
    page.eval_on_selector("section[aria-label='Methodology']", "el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 16)")
    page.wait_for_timeout(600)
    check = page.eval_on_selector(".checkline", "el => el.textContent")
    print("self-check:", check)
    page.screenshot(path=f"{SHOTS}/4-method.png")

    print("console errors:", errors)
    browser.close()
print("done")
