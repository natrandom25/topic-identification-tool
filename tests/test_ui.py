"""Click through the tool in a real browser and check that each step feeds the next.
Run:  python tests/test_ui.py   (needs: pip install playwright, and Chrome installed)
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PAGE = (ROOT / "dist" / "Topic_Identification_Tool.html").as_uri()
SHOTS = ROOT / "tests" / "shots"
SHOTS.mkdir(exist_ok=True)
fails = []


def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + (" :: " + str(extra) if (extra and not cond) else ""))
    if not cond:
        fails.append(name)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 1366, "height": 850})
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.goto(PAGE)
    pg.wait_for_selector("#main .page")

    # Start page: context
    pg.fill("#ctx-ctx-area", "Digital Marketing")
    pg.fill("#ctx-ctx-name", "Asha Rao")
    pg.fill("#ctx-ctx-background", "8 years in banking")
    pg.screenshot(path=str(SHOTS / "01_start.png"))
    pg.click("text=Continue to Step 1")

    # Step 1
    pg.wait_for_selector("#promptPre")
    txt = pg.inner_text("#promptPre")
    check("s1 prompt has area", "Digital Marketing" in txt)
    check("s1 prompt has context line", "8 years in banking" in txt)
    check("s1 prompt has no unresolved tokens", "{{" not in txt)
    check("s1 years default", "2026 to 2030" in txt)
    pg.fill("#cmpA", "1. AI in marketing\n2. Influencer ecosystems\n3. Voice commerce\n4. Privacy paradox")
    pg.fill("#cmpB", "- AI-driven marketing\n- Voice commerce\n- Metaverse marketing\n- Privacy paradox in consumers")
    chips = pg.inner_text("#cmpRes")
    check("compare finds matches", "3 of 4" in chips or "2 of 4" in chips, chips[:120])
    pg.click("#cmpRes .chip.both >> nth=0")
    dom = pg.input_value("#dec-s1-domain")
    check("chip fills domain", len(dom) > 2, dom)
    pg.fill("#dec-s1-reason", "Emerging, two tools agree")
    pg.fill("#out-s1-0", "Tool one answer text here with a few words")
    pg.select_option("[data-k=tool][data-i='0']", "ChatGPT")
    pg.screenshot(path=str(SHOTS / "02_step1.png"), full_page=True)
    check("trail shows domain", dom[:10] in pg.inner_text("#trail"))
    pg.click("#nextBtn")

    # Step 2 carries domain
    pg.wait_for_selector("#in-s2-domain")
    check("s2 domain carried", pg.input_value("#in-s2-domain") == dom)
    check("s2 badge says carried", "carried from Step 1" in pg.inner_text("#bd-s2-domain"))
    check("s2 prompt includes domain", dom in pg.inner_text("#promptPre"))
    pg.fill("#in-s2-domain", "Something else")
    check("s2 badge says edited", "edited" in pg.inner_text("#bd-s2-domain"))
    pg.click("#bd-s2-domain button")
    check("use carried restores", pg.input_value("#in-s2-domain") == dom)
    pg.fill("#dec-s2-subdomain", "Voice commerce trust")
    pg.select_option("#dec-s2-maturity", "Emerging")
    pg.fill("#dec-s2-reason", "Growing, data reachable")
    pg.click("text=Skip to Step 4")

    # Step 4 carries subdomain
    pg.wait_for_selector("#in-s4-subdomain")
    check("s4 subdomain carried", pg.input_value("#in-s4-subdomain") == "Voice commerce trust")
    check("s4 leads block omitted when empty", "GAP LEADS" not in pg.inner_text("#promptPre"))
    pg.fill("#dec-s4-gap", "Few studies test why trust in voice assistants differs by age")
    pg.fill("#dec-s4-title", "Trust in voice commerce across age groups")
    pg.fill("#dec-s4-reason", "Mechanism gap not a new country")
    pg.click("#nextBtn")

    # Step 5
    pg.wait_for_selector("#in-s5-gap")
    check("s5 gap carried", "trust in voice assistants" in pg.input_value("#in-s5-gap"))
    pg.fill("#dec-s5-rq", "How does age moderate trust in voice commerce?")
    pg.click("#nextBtn")

    # Reality check
    pg.wait_for_selector("#paperList")
    check("sA gap carried", "voice assistants" in pg.input_value("#in-sA-gap"))
    check("sA rq carried", "age moderate" in pg.input_value("#in-sA-rq"))
    pg.click("text=Add a paper")
    pg.fill("#p0title", "A real paper")
    pg.select_option("#p0exists", "Yes")
    check("paper not verified without reason", "not verified" in pg.inner_text("[data-okpaper='0']").lower())
    pg.fill("#p0why", "Studies adults only")
    check("paper verified with reason", pg.inner_text("[data-okpaper='0']").strip().lower() == "verified")
    check("meter shows 1 of 5", "1 of 5" in pg.inner_text("#m5t"))
    pg.select_option("#dec-sA-verdict", "Gap is already covered")
    check("covered warning shows", "already covered" in pg.inner_text("#coveredNote"))
    pg.select_option("#dec-sA-verdict", "Gap is still open")
    pg.fill("#dec-sA-evidence", "Nothing found on age and voice trust")
    pg.screenshot(path=str(SHOTS / "03_reality.png"), full_page=True)
    pg.click("#nextBtn")

    # Step 8
    pg.wait_for_selector("#scoreSum")
    check("s8 title carried", "Trust in voice commerce" in pg.input_value("#in-s8-title"))
    p8 = pg.inner_text("#promptPre")
    check("s8 prompt has gap and rq blocks", "RESEARCH GAP" in p8 and "RESEARCH QUESTION" in p8)
    pg.fill("#sc-1-all", "9")
    pg.fill("#sc-2-all", "5")
    pg.fill("#sc-1-nov", "8")
    pg.fill("#sc-2-nov", "5")
    s = pg.inner_text("#scoreSum")
    check("8+ warning", "not a pass" in s, s)
    check("tools differ warning", "differ by more than 2" in s, s)
    check("ready lists verified papers", "verified: 1" in pg.inner_text("#ready"))
    pg.fill("#dec-s8-finalTitle", "Age and trust in voice commerce")
    pg.select_option("#dec-s8-verdict", "Promising with refinement")
    pg.screenshot(path=str(SHOTS / "04_step8.png"), full_page=True)
    pg.click("#nextBtn")

    # Topic card
    pg.wait_for_selector("#blocks .blk")
    blocks = pg.inner_text("#blocks")
    check("card has final title", "Age and trust in voice commerce" in blocks)
    check("card has paper", "A real paper" in blocks)
    check("card has rq", "age moderate trust" in blocks)
    pg.fill("#card-card-method", "Survey of 300 consumers in Pune")
    pg.screenshot(path=str(SHOTS / "05_card.png"), full_page=True)

    # Compare tools step uses pasted outputs
    pg.click("[data-act=go][data-go=sB]")
    pg.wait_for_selector("#in-sB-which")
    check("sB uses tool one answer", "Tool one answer text" in pg.inner_text("#promptPre"))
    check("sB uses tool name", "ChatGPT" in pg.inner_text("#promptPre"))
    check("sB flags missing second answer", "PASTE TOOL 2 ANSWER" in pg.inner_text("#promptPre"))

    # Persistence: reload
    pg.reload()
    pg.wait_for_selector("#main .page")
    check("state survives reload", "Digital Marketing" in pg.inner_text("#trail"))

    # Export and import
    pg.click("#saveBtn")
    saved = pg.input_value("#sessionText")
    check("session text is JSON with ctx", '"Asha Rao"' in saved)
    pg.click("#sessReset")
    pg.click("#sessReset")
    pg.wait_for_function("document.getElementById('modal').hidden")
    check("reset clears trail", "Digital Marketing" not in pg.inner_text("#trail"))
    pg.click("#saveBtn")
    pg.fill("#sessionText", saved)
    pg.click("#sessLoad")
    pg.wait_for_function("document.getElementById('modal').hidden")
    check("load restores trail", "Digital Marketing" in pg.inner_text("#trail"))


    # Sample topics page
    pg.evaluate("location.hash='ex'")
    pg.wait_for_selector(".smp")
    check("samples: 36 cards", pg.locator(".smp").count() == 36, str(pg.locator(".smp").count()))
    check("samples: honesty note present", "not a measured probability" in pg.inner_text("#main"))
    check("samples: every card marks not read in full", pg.locator(".smp .nr").count() == 36)
    check("samples: doi links", pg.locator(".smp a[href^='https://doi.org/10.']").count() == 36)
    pg.select_option("[data-key='area']", "Marketing")
    check("samples: area filter", pg.locator(".smp").count() == 5, str(pg.locator(".smp").count()))
    pg.select_option("[data-key='area']", "")
    first = pg.locator(".smp").first
    before = int(first.locator(".score b").inner_text())
    sid = first.get_attribute("id")
    first.locator("select[data-key='n']").select_option("1")
    after = int(pg.locator("#"+sid+" .score b").inner_text())
    check("samples: lowering novelty lowers score", after < before, f"{before}->{after}")
    pg.fill("[data-key='q']", "Delphi")
    check("samples: search works", pg.locator(".smp").count() == 1, str(pg.locator(".smp").count()))
    pg.fill("[data-key='q']", "")
    pg.select_option("[data-key='min']", "70")
    n70 = pg.locator(".smp").count()
    check("samples: min score filter", 0 <= n70 < 36, str(n70))
    pg.select_option("[data-key='min']", "0")
    pg.locator("[data-act='usesample']").first.click()
    pg.evaluate("location.hash='s2'")
    pg.wait_for_selector("#dec-s2-subdomain")
    check("samples: use-as-subdomain fills step 2", len(pg.input_value("#dec-s2-subdomain")) > 10, pg.input_value("#dec-s2-subdomain"))

    # Fullscreen button exists and is clickable without error
    check("fullscreen button present", pg.is_visible("#fsBtn"))

    # Mobile view
    m = b.new_page(viewport={"width": 390, "height": 800})
    m.goto(PAGE)
    m.wait_for_selector("#main .page")
    m.screenshot(path=str(SHOTS / "06_mobile.png"))
    overflow = m.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
    check("no sideways scroll on phone", not overflow)

    check("no console errors", not errors, errors)
    b.close()

print("\nFailures:", fails if fails else "none")
sys.exit(1 if fails else 0)
