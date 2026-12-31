import sys, asyncio
from playwright.sync_api import sync_playwright
# usage: shot.py out.png in.html width height [rtl]
html, out, w, h = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=2)
    pg.goto("file://" + html); pg.wait_for_timeout(300)
    pg.screenshot(path=out, full_page=len(sys.argv) > 5 and sys.argv[5] == "full")
    b.close()
