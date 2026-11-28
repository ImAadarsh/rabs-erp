#!/usr/bin/env python3
"""Fill Rabs Development Sheet tabs from requirement-docs/sheet-tabs/*.csv via Playwright."""

import csv
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

SPREADSHEET_ID = "1fBU4DOQazP_Gi7a8d2DgKc0rM5ATdiDwoq3aoDbHHt0"
TAB_DIR = Path(__file__).resolve().parent / "sheet-tabs"

# gid from sheet URLs (update if tabs are recreated)
TAB_GIDS = {
    "1 Enquiry - Customer": 0,
    "2 Appointment": 1260420578,
    "3 Measure": 1827470535,
    "4 Quotation": 1967212532,
    "5 Accepted Quote": 1439623367,
}


def csv_to_tsv(path: Path) -> str:
    lines = []
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.reader(f):
            lines.append("\t".join(row))
    return "\n".join(lines)


def main() -> int:
    tabs = list(TAB_GIDS.items())
    if len(sys.argv) > 1:
        tabs = [(t, TAB_GIDS[t]) for t in sys.argv[1:] if t in TAB_GIDS]

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": 1400, "height": 900},
            permissions=["clipboard-read", "clipboard-write"],
        )
        page = context.new_page()

        for title, gid in tabs:
            path = TAB_DIR / f"{title}.csv"
            if not path.exists():
                print(f"SKIP missing {path}")
                continue
            tsv = csv_to_tsv(path)
            url = f"https://docs.google.com/spreadsheets/d/{SPREADSHEET_ID}/edit?gid={gid}#gid={gid}"
            print(f"Filling {title} ({len(tsv.splitlines())} rows)...")
            page.goto(url, wait_until="networkidle", timeout=120_000)
            page.wait_for_timeout(4000)

            # Name box -> A1
            name_box = page.locator("#t-name-box")
            name_box.click(timeout=30_000)
            name_box.fill("A1")
            page.keyboard.press("Enter")
            page.wait_for_timeout(500)

            page.evaluate(
                """async (text) => {
                  await navigator.clipboard.writeText(text);
                }""",
                tsv,
            )
            page.keyboard.press("Meta+v")
            page.wait_for_timeout(3000)

            # Verify via gviz export in same session
            verify_url = (
                f"/spreadsheets/d/{SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid={gid}&range=A1:F1"
            )
            head = page.evaluate(
                """async (u) => {
                  const r = await fetch(u, {credentials: 'include'});
                  return (await r.text()).slice(0, 200);
                }""",
                verify_url,
            )
            print(f"  verify A1 row: {head[:120].replace(chr(10), ' ')}")

        browser.close()
    print("Done.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
