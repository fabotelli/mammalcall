#!/usr/bin/env python3
"""
Fill remaining MammalCall audio gaps from iNaturalist observation sounds.

iNaturalist hosts CC-licensed (cc0 / cc-by / cc-by-nc) field recordings tied to
identified observations, with far better coverage of terrestrial and marine
mammals than Wikimedia Commons. For every species that still lacks an
assets/audio/<id>.mp3 this:
  1. queries research-grade observations WITH sounds under an accepted license,
     ordered by community votes (better clips first),
  2. downloads the top sound and transcodes it to mono 44.1k MP3 (trimmed),
  3. records attribution (observer, license, observation URL) in credits.json
     with source="iNaturalist".

ND (no-derivatives) is excluded because we trim/transcode. Species with no hit
keep the synth placeholder. Run after fetch_audio.py. --force refetches iNat
files (won't clobber Commons files unless --overwrite-commons).
"""
import json, os, subprocess, sys, urllib.parse, urllib.request, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "data", "manifest.json")
CREDITS = os.path.join(ROOT, "data", "credits.json")
AUDIO_DIR = os.path.join(ROOT, "assets", "audio")
API = "https://api.inaturalist.org/v1/observations"
UA = "MammalCall/1.0 (educational sound-ID quiz; contact freefabian@gmail.com)"
CLIP_SECONDS = 8
LICENSES = "cc0,cc-by,cc-by-nc,cc-by-sa,cc-by-nc-sa"   # no ND
FORCE = "--force" in sys.argv
OVERWRITE_COMMONS = "--overwrite-commons" in sys.argv


def api_get(params):
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def best_sound(sciname):
    try:
        d = api_get({
            "taxon_name": sciname, "sounds": "true",
            "license": LICENSES, "quality_grade": "research",
            "order_by": "votes", "order": "desc", "per_page": 15,
        })
    except Exception as e:
        print(f"    ! api error: {e}")
        return None
    for obs in d.get("results", []):
        for snd in obs.get("sounds") or []:
            url = snd.get("file_url")
            if not url:
                continue
            lic = (snd.get("license_code") or "").lower()
            if "nd" in lic:            # belt-and-suspenders: skip no-derivatives
                continue
            user = (obs.get("user") or {})
            who = user.get("name") or user.get("login") or "Unknown"
            return {
                "url": url,
                "license": (snd.get("license_code") or "").upper() or "unknown",
                "author": who,
                "attribution": snd.get("attribution", ""),
                "obs_url": f"https://www.inaturalist.org/observations/{obs.get('id')}",
            }
    return None


def download(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:
        f.write(r.read())


def transcode(src, dst):
    cmd = ["ffmpeg", "-y", "-i", src, "-t", str(CLIP_SECONDS),
           "-ac", "1", "-ar", "44100",
           "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
           "-codec:a", "libmp3lame", "-q:a", "4", dst]
    return subprocess.run(cmd, capture_output=True, text=True).returncode == 0


def main():
    manifest = json.load(open(MANIFEST))
    credits = json.load(open(CREDITS)) if os.path.exists(CREDITS) else {}
    got = kept = miss = 0
    for pack in manifest["packs"]:
        for sp in pack["species"]:
            sid, sci, com = sp["id"], sp["scientificName"], sp["commonName"]
            dest = os.path.join(AUDIO_DIR, f"{sid}.mp3")
            has_file = os.path.exists(dest)
            from_commons = credits.get(sid, {}).get("source") == "Wikimedia Commons"
            if has_file and from_commons and not OVERWRITE_COMMONS:
                print(f"[keep] {sid} (Commons)"); kept += 1; continue
            if has_file and not from_commons and not FORCE:
                print(f"[keep] {sid} (iNat)"); kept += 1; continue
            print(f"[inat] {com} ({sci})")
            s = best_sound(sci); time.sleep(0.5)
            if not s:
                print("    - no CC sound -> synth"); miss += 1; continue
            tmp = os.path.join(AUDIO_DIR, f"_{sid}.src")
            try:
                download(s["url"], tmp)
                if not transcode(tmp, dest):
                    print("    ! transcode failed -> synth"); miss += 1; continue
            finally:
                if os.path.exists(tmp):
                    os.remove(tmp)
            credits[sid] = {
                "commonName": com, "source": "iNaturalist",
                "author": s["author"], "license": s["license"],
                "url": s["obs_url"], "attribution": s["attribution"],
            }
            print(f"    + {s['license']} — {s['author'][:40]}")
            got += 1
            json.dump(credits, open(CREDITS, "w"), indent=2, ensure_ascii=False)
    json.dump(credits, open(CREDITS, "w"), indent=2, ensure_ascii=False)
    print(f"\nDone. inat-fetched={got} kept={kept} synth-fallback={miss}")


if __name__ == "__main__":
    main()
