import asyncio
import hashlib
import json
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(r"F:\Programing\GTA 6 Map")
OUT_DIR = ROOT / "site_captures"
RAW_DIR = OUT_DIR / "bodies"
LOG_PATH = OUT_DIR / "capture_log.jsonl"

START_URL = "https://collectpin.com/ru/gta-6/map/?cat=reading%2Cstash%2Cvehicle%2Cviewpoint%2Ccollect%2Csecret%2Ccards%2Cwaink-sculpture%2Cranges%2Cwaink-landmark%2Cwaink-curiosity%2Csafe%2Cluxury-watch%2Cahol-street-art%2Cmeditation%2Cwaink-tags%2Cwaink-other%2Crace%2Cyellow-loot-box%2Cbook-swap%2Cmural%2Cplaylist%2Cgolf%2Cpool%2Cmeteorite%2Cgang%2Cbasketball%2Cmessage-bottle%2Cstunt%2Cbridge%2Cgym%2Cstrip-club%2Csafehouse%2Cgarage%2Cgang-compound%2Cbank%2Cfence%2Crandom-event%2Cloans%2Csmash%2Cvehicle-spawn%2Cweapon-spawn%2Cmagazine-scan%2Cequipment%2Ctreasure%2Carcade%2Cbase%2Cdrone-trials%2Cfishing-spot%2Cknife%2Ctowable%2Cvehicle-request%2Cflamingo%2Cparachuting%2Chunting-spot%2Ccomics%2Cunderwater"


def ext_from_url_and_ct(url: str, ct: str) -> str:
    parsed = urllib.parse.urlparse(url)
    ext = Path(parsed.path).suffix.lower()
    if ext and len(ext) <= 6 and ext.startswith("."):
        return ext
    ct = (ct or "").lower()
    if "json" in ct:
        return ".json"
    if "javascript" in ct:
        return ".js"
    if "svg" in ct:
        return ".svg"
    if "png" in ct:
        return ".png"
    if "webp" in ct:
        return ".webp"
    if "jpeg" in ct or "jpg" in ct:
        return ".jpg"
    if "html" in ct:
        return ".html"
    return ".bin"


async def run_interceptor():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    RAW_DIR.mkdir(parents=True, exist_ok=True)

    seq = 0
    log_fp = LOG_PATH.open("a", encoding="utf-8")

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=False)
        context = await browser.new_context(locale="ru-RU", viewport={"width": 1440, "height": 900})
        page = await context.new_page()

        async def handle_response(resp):
            nonlocal seq
            seq += 1
            idx = seq
            req = resp.request
            url = resp.url
            headers = dict(resp.headers)
            ct = headers.get("content-type", "")
            ext = ext_from_url_and_ct(url, ct)

            body_file = None
            size = 0
            try:
                body = await resp.body()
                size = len(body)
                if size > 0 and size <= 25 * 1024 * 1024:
                    h = hashlib.sha256(f"{idx}:{url}".encode("utf-8")).hexdigest()[:12]
                    fname = f"{idx:05d}_{h}{ext}"
                    (RAW_DIR / fname).write_bytes(body)
                    body_file = f"bodies/{fname}"
            except Exception as e:
                body_file = f"ERROR: {e}"

            rec = {
                "seq": idx,
                "ts": datetime.now(timezone.utc).isoformat(),
                "method": req.method,
                "url": url,
                "status": resp.status,
                "resourceType": req.resource_type,
                "contentType": ct,
                "size": size,
                "savedAs": body_file,
            }
            log_fp.write(json.dumps(rec, ensure_ascii=False) + "\n")
            log_fp.flush()

            if any(k in url.lower() for k in ("gazeta", "news", "catalog", "point", "pin", "photo", "coord", "api", "json")) or req.resource_type in ("xhr", "fetch"):
                print(f"[{idx:04d}] {resp.status} {req.resource_type:6s} {size:8d}B -> {url[:110]}")

        page.on("response", handle_response)

        print("Открываю сайт в браузере. Походите по страницам, откройте 'Газету' и нужные разделы.")
        print("Когда закончите — просто закройте окно браузера или нажмите Ctrl+C в консоли.")
        await page.goto(START_URL, wait_until="domcontentloaded", timeout=90000)

        try:
            await page.wait_for_event("close", timeout=0)
        except Exception:
            pass
        finally:
            try:
                await browser.close()
            except Exception:
                pass
            log_fp.close()

    print(f"Перехват завершён. Записей в журнале: {seq}. Файлы сохранены в: {OUT_DIR}")


if __name__ == "__main__":
    asyncio.run(run_interceptor())
