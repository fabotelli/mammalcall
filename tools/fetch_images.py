#!/usr/bin/env python3
"""
Fetch a clear CC/public-domain photo of each species from Wikimedia Commons for
the deblur guessing game. Commons serves pre-scaled thumbnails, so we grab a
~900px JPG thumburl directly (no local image processing).

Rejects non-photo results (range maps, skulls/skeletons, diagrams, stamps,
SVGs) so the blurred image is always a real animal photo. Writes attribution to
data/image_credits.json. Species with no acceptable photo are logged. --force
refetches.
"""
import json, os, re, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "data", "manifest.json")
CREDITS = os.path.join(ROOT, "data", "image_credits.json")
IMG_DIR = os.path.join(ROOT, "assets", "images")
API = "https://commons.wikimedia.org/w/api.php"
UA = "MammalCall/1.0 (educational quiz; contact freefabian@gmail.com)"
THUMB_W = 900
FORCE = "--force" in sys.argv

ACCEPT = ["cc0", "public domain", "pdm", "cc by", "cc-by", "cc by-sa",
          "cc-by-sa", "cc by-nc", "cc-by-nc"]
REJECT_LIC = ["nd", "no derivative", "fair use", "all rights"]
TRAP = ["map", "range", "distribution", "locator", "skull", "skeleton", "bone",
        "diagram", "chart", "stamp", "logo", "coat of arms", "sign", "track",
        "footprint", "scat", "dropping", "illustration", "drawing", "engraving",
        "1800", "1700", "museum specimen", "taxidermy", "mounted"]


def api_get(params):
    url = API + "?" + urllib.parse.urlencode(dict(params, format="json"))
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def lic_ok(s):
    s = (s or "").lower()
    if any(b in s for b in REJECT_LIC):
        return False
    return any(a in s for a in ACCEPT)


def search_photos(query):
    try:
        d = api_get({
            "action": "query", "generator": "search",
            "gsrsearch": query + " filetype:bitmap",
            "gsrnamespace": 6, "gsrlimit": 25,
            "prop": "imageinfo",
            "iiprop": "url|mime|extmetadata|size",
            "iiurlwidth": THUMB_W,
        })
    except Exception as e:
        print(f"    ! {e}"); return []
    out = []
    for p in (d.get("query") or {}).get("pages", {}).values():
        ii = (p.get("imageinfo") or [{}])[0]
        mime = ii.get("mime", "")
        title = p.get("title", "")
        if mime not in ("image/jpeg", "image/png"):
            continue
        if any(t in title.lower() for t in TRAP):
            continue
        meta = ii.get("extmetadata") or {}
        author = re.sub("<[^>]+>", "",
                        (meta.get("Artist") or {}).get("value", "")).strip() or "Unknown"
        out.append({
            "title": title,
            "thumb": ii.get("thumburl") or ii.get("url"),
            "width": ii.get("width", 0),
            "license": (meta.get("LicenseShortName") or {}).get("value", ""),
            "author": author,
            "page": ii.get("descriptionurl", ""),
        })
    return out


def pick(cands, sci, com):
    sci, com, genus = sci.lower(), com.lower(), sci.split()[0].lower()
    best, scored = None, []
    for c in cands:
        if not lic_ok(c["license"]):
            continue
        t = c["title"].lower()
        s = 0
        if sci in t: s += 5
        elif genus in t: s += 2
        if com in t: s += 3
        if c["width"] >= 1200: s += 1     # prefer originally large (detailed) photos
        scored.append((s, c))
    scored.sort(key=lambda x: -x[0])
    return scored[0][1] if scored and scored[0][0] > 0 else None


def download(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:
        f.write(r.read())


def main():
    manifest = json.load(open(MANIFEST))
    os.makedirs(IMG_DIR, exist_ok=True)
    credits = json.load(open(CREDITS)) if os.path.exists(CREDITS) else {}
    got = kept = miss = 0
    for pack in manifest["packs"]:
        for sp in pack["species"]:
            sid, sci, com = sp["id"], sp["scientificName"], sp["commonName"]
            dest = os.path.join(IMG_DIR, f"{sid}.jpg")
            if os.path.exists(dest) and not FORCE:
                print(f"[skip] {sid}"); kept += 1; continue
            print(f"[img] {com} ({sci})")
            cands = []
            for q in (f'"{sci}"', com):
                cands += search_photos(q); time.sleep(0.4)
            seen, uniq = set(), []
            for c in cands:
                if c["title"] not in seen:
                    seen.add(c["title"]); uniq.append(c)
            choice = pick(uniq, sci, com)
            if not choice:
                print(f"    - no photo ({len(uniq)} cands)"); miss += 1; continue
            try:
                download(choice["thumb"], dest)
            except Exception as e:
                print(f"    ! download failed: {e}"); miss += 1; continue
            credits[sid] = {
                "commonName": com, "source": "Wikimedia Commons",
                "file": choice["title"], "author": choice["author"],
                "license": choice["license"], "url": choice["page"],
            }
            print(f"    + {choice['license']} — {choice['author'][:38]}")
            got += 1
            json.dump(credits, open(CREDITS, "w"), indent=2, ensure_ascii=False)
    json.dump(credits, open(CREDITS, "w"), indent=2, ensure_ascii=False)
    print(f"\nDone. fetched={got} kept={kept} missing={miss}")


if __name__ == "__main__":
    main()
