import asyncio
import csv
import hashlib
import io
import json
import re
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(r"F:\Programing\GTA 6 Map")
REF_DIR = ROOT / "public" / "reference-map"
MEDIA_DIR = REF_DIR / "gazeta-media"
NEWSPAPER_PATH = REF_DIR / "newspaper.json"
ATLAS_PATH = REF_DIR / "atlas.json"

BASE_URL = "https://collectpin.com"
MAP_URL = "https://collectpin.com/ru/gta-6/map/"
NEWS_CSV_URL = "https://collectpin.com/news.csv"
DATA_CSV_URL = "https://collectpin.com/data.csv"
PHOTOS_JS_URL = "https://collectpin.com/gta6-map-photos.js"


def safe_filename(url: str, fallback_ext: str = ".jpg") -> str:
    parsed = urllib.parse.urlparse(url)
    ext = Path(parsed.path).suffix.lower()
    if ext not in {".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg"}:
        ext = fallback_ext
    h = hashlib.sha256(url.encode("utf-8")).hexdigest()[:14]
    return f"{h}{ext}"


async def download_media(context, url: str) -> str:
    if not url:
        return ""
    if url.startswith("/"):
        url = urllib.parse.urljoin(BASE_URL, url)
    if not url.startswith(("http://", "https://")):
        return ""
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    fname = safe_filename(url)
    out_file = MEDIA_DIR / fname
    if out_file.exists() and out_file.stat().st_size > 0:
        return f"/reference-map/gazeta-media/{fname}"
    try:
        resp = await context.request.get(url, timeout=15000)
        if resp.ok:
            data = await resp.body()
            if data:
                out_file.write_bytes(data)
                return f"/reference-map/gazeta-media/{fname}"
    except Exception:
        pass
    return ""


def parse_csv_rows(text: str) -> list[dict]:
    rows = []
    reader = csv.DictReader(io.StringIO(text))
    for r in reader:
        if not isinstance(r, dict):
            continue
        cleaned = {(k or "").strip(): (v or "").strip() for k, v in r.items()}
        if any(cleaned.values()):
            rows.append(cleaned)
    return rows


def extract_photos_map(js_text: str) -> dict[str, str]:
    result = {}
    for m in re.finditer(r'"([^"]+)"\s*:\s*"([^"]+)"', js_text):
        pid, rel = m.group(1).strip(), m.group(2).strip()
        if pid and rel:
            if rel.startswith("http"):
                result[pid] = rel
            else:
                result[pid] = f"https://collectpin.com/img/guides/{rel.lstrip('/')}"
    return result


async def parse_newspaper():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(locale="ru-RU")
        page = await context.new_page()

        news_csv_text = ""
        data_csv_text = ""
        photos_js_text = ""

        for url_target, attr_name in (
            (NEWS_CSV_URL, "news"),
            (DATA_CSV_URL, "data"),
            (PHOTOS_JS_URL, "photos"),
        ):
            try:
                r = await context.request.get(url_target, timeout=20000)
                if r.ok:
                    txt = await r.text()
                    if attr_name == "news":
                        news_csv_text = txt
                    elif attr_name == "data":
                        data_csv_text = txt
                    else:
                        photos_js_text = txt
            except Exception:
                pass

        photos_by_pin = extract_photos_map(photos_js_text)

        await page.goto(MAP_URL, wait_until="networkidle", timeout=60000)
        await page.wait_for_timeout(1500)

        btn = page.locator("button.gz-btn").first
        has_unread = False
        if await btn.count() > 0:
            cls_attr = await btn.get_attribute("class") or ""
            has_unread = "unread" in cls_attr.split()
            await btn.click()
            await page.wait_for_timeout(1500)

        dom_payload = await page.evaluate("""() => {
            const gz = document.querySelector('.gz');
            if (!gz) return { ok: false, reason: 'no .gz dialog' };

            const title = (gz.querySelector('.gz-title')?.innerText || 'LEONIDA DAILY').trim();
            const scout = (gz.querySelector('.gz-scout')?.innerText || 'COLLECTPIN SCOUT').trim();
            const lineSpans = Array.from(gz.querySelectorAll('.gz-line span')).map(s => (s.innerText || '').trim());
            const dateStr = lineSpans[0] || '';
            const issueNumber = lineSpans[1] || '';

            const parseCards = (container) => Array.from(container.querySelectorAll('.gz-news')).map((card, idx) => {
                const date = (card.querySelector('.d')?.innerText || '').trim();
                const heading = (card.querySelector('h4')?.innerText || '').trim();
                const body = (card.querySelector('p')?.innerText || '').trim();
                const pointLink = card.querySelector('a.gz-point');
                const sourceLinks = Array.from(card.querySelectorAll('a[data-a="news"], a:not(.gz-point)')).map(a => ({
                    label: (a.innerText || 'источник ').trim(),
                    href: a.href
                }));
                const imgs = Array.from(card.querySelectorAll('img')).map(im => im.currentSrc || im.src || im.getAttribute('data-src') || '').filter(Boolean);
                return {
                    id: pointLink?.getAttribute('data-news-id') || `card-${idx + 1}`,
                    date,
                    title: heading,
                    text: body,
                    pointId: pointLink?.getAttribute('data-id') || '',
                    pointHref: pointLink ? pointLink.getAttribute('href') : '',
                    links: sourceLinks,
                    rawImages: imgs
                };
            });

            // 1. Раздел Находки на карте
            const mapSectionEl = Array.from(gz.querySelectorAll('section')).find(sec => /находки на карте/i.test(sec.innerText || ''));
            const mapSectionTitle = (mapSectionEl?.querySelector('.gz-sec')?.innerText || 'Находки на карте').trim();
            const mapFinds = mapSectionEl ? parseCards(mapSectionEl) : [];

            // 2. Блок статистики НА КАРТЕ СЕЙЧАС
            const kickEl = gz.querySelector('.gz-kick');
            const summaryKick = (kickEl?.innerText || 'НА КАРТЕ СЕЙЧАС').trim();
            const summaryHead = (gz.querySelector('.gz-head')?.innerText || '').trim();
            const summaryDeckHtml = (gz.querySelector('.gz-deck')?.innerHTML || '').trim();
            const summaryCats = (gz.querySelector('.gz-cats')?.innerText || '').trim();

            // 3. Блок СВЕЖИЕ НАХОДКИ
            const freshHeading = Array.from(gz.querySelectorAll('.gz-kick')).find(el => /свежие находки/i.test(el.innerText || ''))?.innerText.trim() || 'СВЕЖИЕ НАХОДКИ';
            const freshItems = Array.from(gz.querySelectorAll('.gz-feed li button[data-a="pt"], .gz-feed button[data-a="pt"]')).map(b => ({
                pinId: (b.getAttribute('data-id') || '').trim(),
                title: (b.querySelector('b')?.innerText || b.innerText || '').trim(),
                categoryLabel: (b.querySelector('small')?.innerText || '').trim()
            }));

            // 4. Раздел НОВОСТИ GTA VI (карточки вне <section>)
            const gtaNewsSecTitle = Array.from(gz.querySelectorAll('.gz-sec')).find(el => !el.closest('section'))?.innerText.trim() || 'НОВОСТИ GTA VI';
            const gtaNews = Array.from(gz.querySelectorAll('.gz-news')).filter(card => !card.closest('section')).map((card, idx) => {
                const date = (card.querySelector('.d')?.innerText || '').trim();
                const heading = (card.querySelector('h4')?.innerText || '').trim();
                const body = (card.querySelector('p')?.innerText || '').trim();
                const sourceLinks = Array.from(card.querySelectorAll('a[data-a="news"], a:not(.gz-point)')).map(a => ({
                    label: (a.innerText || 'источник ').trim(),
                    href: a.href
                }));
                const imgs = Array.from(card.querySelectorAll('img')).map(im => im.currentSrc || im.src || im.getAttribute('data-src') || '').filter(Boolean);
                return {
                    id: `gta-news-${idx + 1}`,
                    date,
                    title: heading,
                    text: body,
                    links: sourceLinks,
                    rawImages: imgs
                };
            });

            const footerNote = (gz.querySelector('.gz-foot')?.innerText || '').trim();

            return {
                ok: true,
                title,
                scout,
                dateStr,
                issueNumber,
                mapSectionTitle,
                mapFinds,
                summary: {
                    kick: summaryKick,
                    head: summaryHead,
                    deckHtml: summaryDeckHtml,
                    cats: summaryCats
                },
                freshHeading,
                freshFinds: freshItems,
                gtaNewsSecTitle,
                gtaNews,
                footerNote
            };
        }""")

        if not dom_payload.get("ok"):
            await browser.close()
            return dom_payload

        # Скачиваем локально фото точек и свежих находок
        all_img_urls = set()
        for item in dom_payload.get("mapFinds", []):
            pid = item.get("pointId")
            if pid and pid in photos_by_pin:
                item.setdefault("rawImages", []).append(photos_by_pin[pid])
            for u in item.get("rawImages", []):
                all_img_urls.add(u)

        for item in dom_payload.get("gtaNews", []):
            for u in item.get("rawImages", []):
                all_img_urls.add(u)

        for ff in dom_payload.get("freshFinds", []):
            pid = ff.get("pinId")
            if pid and pid in photos_by_pin:
                ff["photoUrl"] = photos_by_pin[pid]
                all_img_urls.add(photos_by_pin[pid])

        for row in parse_csv_rows(data_csv_text) if data_csv_text else []:
            rid = row.get("id") or ""
            if rid and rid in photos_by_pin:
                all_img_urls.add(photos_by_pin[rid])

        downloaded = {}
        for u in all_img_urls:
            lp = await download_media(context, u)
            if lp:
                downloaded[u] = lp

        for item in dom_payload.get("mapFinds", []):
            item["images"] = [downloaded[u] for u in item.get("rawImages", []) if u in downloaded]
            item.pop("rawImages", None)

        for item in dom_payload.get("gtaNews", []):
            item["images"] = [downloaded[u] for u in item.get("rawImages", []) if u in downloaded]
            item.pop("rawImages", None)

        for ff in dom_payload.get("freshFinds", []):
            pu = ff.pop("photoUrl", None)
            if pu and pu in downloaded:
                ff["image"] = downloaded[pu]

        # Синхронизируем свежие находки и точки из data.csv в atlas.json
        added_points = 0
        csv_points = parse_csv_rows(data_csv_text) if data_csv_text else []
        if ATLAS_PATH.exists():
            atlas = json.loads(ATLAS_PATH.read_text(encoding="utf-8"))
            existing_ids = {str(pt.get("id")) for pt in atlas.get("points", []) if pt.get("id")}
            pts_list = atlas.setdefault("points", [])

            for row in csv_points:
                raw_id = row.get("id") or ""
                if not raw_id:
                    continue
                full_id = raw_id if raw_id.startswith("collectpin:") else f"collectpin:{raw_id}"
                if full_id in existing_ids:
                    continue
                try:
                    rx = float(row.get("x") or 0.5)
                    ry = float(row.get("y") or 0.5)
                    if rx > 1.0:
                        rx = max(0.0, min(1.0, rx / 4096.0))
                    if ry > 1.0:
                        ry = max(0.0, min(1.0, ry / 4096.0))
                except Exception:
                    rx, ry = 0.5, 0.5

                cat_raw = (row.get("cat") or "collect").strip().lower()
                cat_slug = cat_raw if cat_raw.startswith("collectpin_") else f"collectpin_{cat_raw}"
                imgs_local = []
                if raw_id in photos_by_pin and photos_by_pin[raw_id] in downloaded:
                    imgs_local.append(downloaded[photos_by_pin[raw_id]].split("/")[-1])

                pts_list.append({
                    "id": full_id,
                    "name": row.get("name_ru") or row.get("name_en") or raw_id,
                    "name_en": row.get("name_en") or row.get("name_ru") or raw_id,
                    "category": cat_slug,
                    "kind": "collectpin",
                    "x": round(rx, 6),
                    "y": round(ry, 6),
                    "region": row.get("region") or "leonida",
                    "description": row.get("hint_ru") or row.get("hint_en") or "",
                    "description_en": row.get("hint_en") or row.get("hint_ru") or "",
                    "source": row.get("source") or MAP_URL,
                    "images": imgs_local
                })
                existing_ids.add(full_id)
                added_points += 1

            for ff in dom_payload.get("freshFinds", []):
                pid = ff.get("pinId") or ""
                if not pid:
                    continue
                full_id = pid if pid.startswith("collectpin:") else f"collectpin:{pid}"
                if full_id in existing_ids:
                    continue
                cat_slug = "collectpin_yellow-loot-box" if "loot-box" in pid else "collectpin_collect"
                imgs_local = [ff["image"].split("/")[-1]] if ff.get("image") else []
                pts_list.append({
                    "id": full_id,
                    "name": ff.get("title") or pid,
                    "name_en": ff.get("title") or pid,
                    "category": cat_slug,
                    "kind": "collectpin",
                    "x": 0.5,
                    "y": 0.5,
                    "region": "leonida",
                    "description": f"Свежая находка из Leonida Daily ({ff.get('categoryLabel') or 'CollectPin'}).",
                    "description_en": f"Fresh find from Leonida Daily ({ff.get('categoryLabel') or 'CollectPin'}).",
                    "source": MAP_URL,
                    "images": imgs_local
                })
                existing_ids.add(full_id)
                added_points += 1

            if added_points > 0:
                ATLAS_PATH.write_text(json.dumps(atlas, ensure_ascii=False, indent=2), encoding="utf-8")

        result = {
            "ok": True,
            "title": dom_payload.get("title") or "LEONIDA DAILY",
            "scout": dom_payload.get("scout") or "COLLECTPIN SCOUT",
            "dateStr": dom_payload.get("dateStr") or "",
            "issueNumber": dom_payload.get("issueNumber") or "",
            "mapSectionTitle": dom_payload.get("mapSectionTitle") or "Находки на карте",
            "mapFinds": dom_payload.get("mapFinds") or [],
            "summary": dom_payload.get("summary") or {},
            "freshHeading": dom_payload.get("freshHeading") or "СВЕЖИЕ НАХОДКИ",
            "freshFinds": dom_payload.get("freshFinds") or [],
            "gtaNewsSecTitle": dom_payload.get("gtaNewsSecTitle") or "НОВОСТИ GTA VI",
            "gtaNews": dom_payload.get("gtaNews") or [],
            "footerNote": dom_payload.get("footerNote") or "",
            "localImages": list(downloaded.values()),
            "hasUnread": has_unread,
            "addedPointsCount": added_points,
            "scannedAt": datetime.now(timezone.utc).isoformat()
        }

        NEWSPAPER_PATH.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        await browser.close()
        return result


def main():
    res = asyncio.run(parse_newspaper())
    print(json.dumps({
        "ok": res.get("ok"),
        "issue": res.get("issueNumber"),
        "mapFinds": len(res.get("mapFinds", [])),
        "freshFinds": len(res.get("freshFinds", [])),
        "gtaNews": len(res.get("gtaNews", [])),
        "imagesDownloaded": len(res.get("localImages", [])),
        "addedPointsCount": res.get("addedPointsCount", 0),
        "scannedAt": res.get("scannedAt")
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
