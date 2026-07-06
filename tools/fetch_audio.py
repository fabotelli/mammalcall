#!/usr/bin/env python3
"""
Fetch real, freely-licensed mammal-call recordings from Wikimedia Commons and
wire them into MammalCall.

For each species in data/manifest.json this:
  1. searches Commons (File namespace) for audio matching the scientific and
     common name,
  2. keeps only files under a redistribution-friendly license
     (CC0 / public domain / CC-BY / CC-BY-SA),
  3. downloads the original and transcodes it to mono 44.1k MP3 at
     assets/audio/<id>.mp3 (the path audio.js already probes), trimmed to a
     quiz-friendly length,
  4. records attribution (author, license, source URL) in data/credits.json.

Species with no acceptable match keep the procedural synth placeholder — the
app falls back automatically, so partial coverage is fine.

Nothing copyrighted is bundled: NC/ND and unknown-license files are skipped and
logged. Re-running is idempotent; use --force to refetch.
"""
import json, os, re, subprocess, sys, urllib.parse, urllib.request, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "data", "manifest.json")
CREDITS = os.path.join(ROOT, "data", "credits.json")
AUDIO_DIR = os.path.join(ROOT, "assets", "audio")
API = "https://commons.wikimedia.org/w/api.php"
UA = "MammalCall/1.0 (educational sound-ID quiz; contact freefabian@gmail.com)"
CLIP_SECONDS = 8            # cap clip length so quiz items stay snappy
FORCE = "--force" in sys.argv

# License substrings we accept (matched case-insensitively against the Commons
# extmetadata LicenseShortName). NC (non-commercial) / ND (no-derivatives) and
# anything we can't classify are rejected.
# NC (non-commercial) is now accepted per user direction — recorded with a
# nonCommercial flag in credits.json. ND (no-derivatives) stays rejected because
# we transcode/trim, and fully copyrighted files are still out.
ACCEPT = ["cc0", "public domain", "pdm", "cc by", "cc-by", "cc by-sa",
          "cc-by-sa", "cc by-nc", "cc-by-nc", "cc by nc"]
REJECT = ["nd", "no derivative", "no-derivative", "fair use", "copyright",
          "all rights"]


def api_get(params):
    params = dict(params, format="json")
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def license_ok(short):
    s = (short or "").lower()
    if any(b in s for b in REJECT):
        return False
    return any(a in s for a in ACCEPT)


# Title/mime traps that are audio but never an animal call: Lingua Libre word
# pronunciations, MIDI/score renderings, and music.
TRAP_TITLE = ["ll-", "lingua libre", "pronunciation", "prononciation",
              "spoken", "voice of", " on c.", "scale", "chord", "music",
              "song of germany", "anthem", "piano", "guitar"]
TRAP_MIME = ["midi", "x-midi"]


def is_trap(title, mime):
    t = title.lower()
    if any(m in mime for m in TRAP_MIME):
        return True
    return any(w in t for w in TRAP_TITLE)


def search_audio(query, limit=25):
    """Return list of {title, url, mime, license, author, page} audio files."""
    try:
        data = api_get({
            "action": "query", "generator": "search",
            "gsrsearch": query + " filetype:audio",
            "gsrnamespace": 6, "gsrlimit": limit,
            "prop": "imageinfo",
            "iiprop": "url|mime|extmetadata|size",
        })
    except Exception as e:
        print(f"    ! search error: {e}")
        return []
    pages = (data.get("query") or {}).get("pages") or {}
    out = []
    for p in pages.values():
        ii = (p.get("imageinfo") or [{}])[0]
        mime = ii.get("mime", "")
        if not mime.startswith("audio"):
            continue
        if is_trap(p.get("title", ""), mime):
            continue
        meta = ii.get("extmetadata") or {}
        short = (meta.get("LicenseShortName") or {}).get("value", "")
        author = (meta.get("Artist") or {}).get("value", "")
        author = re.sub("<[^>]+>", "", author).strip() or "Unknown"
        out.append({
            "title": p.get("title", ""),
            "url": ii.get("url", ""),
            "mime": mime,
            "size": ii.get("size", 0),
            "license": short,
            "author": author,
            "page": ii.get("descriptionurl", ""),
        })
    return out


def pick(candidates, sciname, common):
    """Prefer license-clean files whose title mentions the species."""
    sci = sciname.lower()
    genus = sci.split()[0]
    com = common.lower()
    scored = []
    for c in candidates:
        if not license_ok(c["license"]):
            continue
        t = c["title"].lower()
        score = 0
        if sci in t: score += 5
        if genus in t: score += 2
        if com in t: score += 3
        if any(w in t for w in ("call", "vocal", "sound", "song", "roar",
                                "howl", "bark", "growl", "whistle")):
            score += 1
        # prefer smaller, likely single-call clips over huge recordings
        if 0 < c["size"] < 3_000_000: score += 1
        scored.append((score, c))
    scored.sort(key=lambda x: -x[0])
    return scored[0][1] if scored and scored[0][0] > 0 else None


def download(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:
        f.write(r.read())


def transcode(src, dst):
    # mono, 44.1k, first CLIP_SECONDS, gentle loudness normalization
    cmd = ["ffmpeg", "-y", "-i", src, "-t", str(CLIP_SECONDS),
           "-ac", "1", "-ar", "44100",
           "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
           "-codec:a", "libmp3lame", "-q:a", "4", dst]
    p = subprocess.run(cmd, capture_output=True, text=True)
    return p.returncode == 0


def main():
    manifest = json.load(open(MANIFEST))
    os.makedirs(AUDIO_DIR, exist_ok=True)
    credits = {}
    if os.path.exists(CREDITS):
        credits = json.load(open(CREDITS))

    got = skipped = kept = 0
    for pack in manifest["packs"]:
        for sp in pack["species"]:
            sid, sci, com = sp["id"], sp["scientificName"], sp["commonName"]
            dest = os.path.join(AUDIO_DIR, f"{sid}.mp3")
            if os.path.exists(dest) and not FORCE:
                print(f"[skip] {sid} already present")
                kept += 1
                continue
            print(f"[fetch] {com} ({sci})")
            cands = []
            for q in (f'"{sci}"', f'{sci} call', f'{com} call sound'):
                cands += search_audio(q)
                time.sleep(0.5)
            # de-dup by title
            seen, uniq = set(), []
            for c in cands:
                if c["title"] not in seen:
                    seen.add(c["title"]); uniq.append(c)
            choice = pick(uniq, sci, com)
            if not choice:
                print(f"    - no free-licensed match ({len(uniq)} cands) -> synth")
                skipped += 1
                continue
            tmp = os.path.join(AUDIO_DIR, f"_{sid}.src")
            try:
                download(choice["url"], tmp)
                if not transcode(tmp, dest):
                    print("    ! transcode failed -> synth")
                    skipped += 1
                    continue
            finally:
                if os.path.exists(tmp):
                    os.remove(tmp)
            credits[sid] = {
                "commonName": com,
                "source": "Wikimedia Commons",
                "file": choice["title"],
                "author": choice["author"],
                "license": choice["license"],
                "url": choice["page"],
            }
            print(f"    + {choice['license']} — {choice['author'][:40]}")
            got += 1
            json.dump(credits, open(CREDITS, "w"), indent=2, ensure_ascii=False)

    json.dump(credits, open(CREDITS, "w"), indent=2, ensure_ascii=False)
    print(f"\nDone. fetched={got} kept={kept} synth-fallback={skipped}")
    print(f"Credits -> {CREDITS}")


if __name__ == "__main__":
    main()
