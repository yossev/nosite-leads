#!/usr/bin/env python3
"""Find Egyptian businesses on OpenStreetMap that have no website.

Free: uses the public Overpass API (no key, no billing). Standard library only.
Writes site/data/leads.json, site/data/leads.csv and site/data/meta.json.

Usage:
    python3 scraper/fetch_leads.py                 # all governorates in config.json
    python3 scraper/fetch_leads.py EG-C EG-GZ      # only some
"""
import csv
import datetime as dt
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG = os.path.join(ROOT, "scraper", "config.json")
OUT_DIR = os.path.join(ROOT, "site", "data")

ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]
USER_AGENT = "egypt-no-website-leads/1.0 (open source lead finder)"
SOCIAL_DOMAINS = ("facebook.com", "fb.com", "fb.me", "instagram.com", "wa.me",
                  "whatsapp.com", "linktr.ee", "tiktok.com", "twitter.com", "x.com")


# ---------------------------------------------------------------- Overpass
def build_query(iso_code, categories):
    by_key = {}
    for spec in categories.values():
        for key, values in spec.items():
            by_key.setdefault(key, set()).update(values)
    lines = [f'nwr(area.a)["{k}"~"^({"|".join(sorted(v))})$"]["name"];'
             for k, v in sorted(by_key.items())]
    return (f'[out:json][timeout:300];'
            f'area["ISO3166-2"="{iso_code}"]["admin_level"="4"]->.a;'
            f'({"".join(lines)});out center tags;')


def overpass(query, attempts=8):
    data = urllib.parse.urlencode({"data": query}).encode()
    last = None
    for i in range(attempts):
        url = ENDPOINTS[i % len(ENDPOINTS)]
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=360) as r:
                return json.loads(r.read().decode("utf-8"))["elements"]
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError) as e:
            last = e
            wait = 20 * (i + 1)
            print(f"  ! {url} failed ({e}); retrying in {wait}s", flush=True)
            time.sleep(wait)
    raise RuntimeError(f"Overpass failed after {attempts} attempts: {last}")


# ---------------------------------------------------------------- Cleaning
def normalize_phone(raw):
    """Return dict(display, e164, mobile) or None. Egyptian numbering rules."""
    s = raw.strip()
    digits = re.sub(r"\D", "", s)
    if s.startswith("+") or s.startswith("00"):
        digits = digits[2:] if s.startswith("00") else digits
        if not digits.startswith("20"):
            return {"display": raw.strip(), "e164": "+" + digits, "mobile": False}
        national = "0" + digits[2:]
    elif digits.startswith("20") and len(digits) in (11, 12):
        national = "0" + digits[2:]
    elif digits.startswith("1") and len(digits) == 10:
        national = "0" + digits
    else:
        national = digits
    if re.fullmatch(r"19\d{3}", national):          # short hotline, e.g. 19xxx
        return {"display": national, "e164": None, "mobile": False}
    if re.fullmatch(r"01[0125]\d{8}", national):     # Vodafone/Etisalat/Orange/WE
        return {"display": national, "e164": "+20" + national[1:], "mobile": True}
    if re.fullmatch(r"0[2-9]\d{7,8}", national):     # landline
        return {"display": national, "e164": "+20" + national[1:], "mobile": False}
    return None


def phones_of(tags):
    out, seen = [], set()
    for key in ("contact:mobile", "mobile", "phone", "contact:phone", "contact:whatsapp", "phone:mobile"):
        for part in re.split(r"[;,/]|\s{2,}", tags.get(key, "")):
            if not part.strip():
                continue
            p = normalize_phone(part)
            if p and p["display"] not in seen:
                seen.add(p["display"])
                out.append(p)
    out.sort(key=lambda p: not p["mobile"])
    return out


def is_social(url):
    return any(d in url.lower() for d in SOCIAL_DOMAINS)


def category_of(tags, categories):
    for cat, spec in categories.items():
        for key, values in spec.items():
            if tags.get(key) in values:
                return cat, tags[key].replace("_", " ")
    return "Other", ""


def score(lead):
    s = 0
    if any(p["mobile"] for p in lead["phones"]):
        s += 40
    elif lead["phones"]:
        s += 15
    if lead["facebook"] or lead["instagram"]:
        s += 15
    if lead["email"]:
        s += 10
    if lead["hours"]:
        s += 10
    if lead["address"]:
        s += 10
    if lead["name_ar"] and lead["name_en"]:
        s += 5
    if lead["has_social_site"]:
        s += 10
    return min(s, 100)


def to_lead(el, gov_name, categories):
    t = el.get("tags", {})
    websites = [t.get(k, "") for k in ("website", "contact:website", "url", "website:menu")]
    websites = [w for w in websites if w.strip()]
    if any(not is_social(w) for w in websites):
        return None                                   # already has a real website
    lat = el.get("lat") or el.get("center", {}).get("lat")
    lon = el.get("lon") or el.get("center", {}).get("lon")
    cat, sub = category_of(t, categories)
    social_site = next((w for w in websites if is_social(w)), "")
    fb = t.get("contact:facebook") or t.get("facebook") or (social_site if "fb" in social_site or "facebook" in social_site else "")
    ig = t.get("contact:instagram") or t.get("instagram") or (social_site if "instagram" in social_site else "")
    addr = ", ".join(x for x in (
        " ".join(x for x in (t.get("addr:housenumber", ""), t.get("addr:street", "")) if x),
        t.get("addr:suburb", ""), t.get("addr:city", "")) if x)
    lead = {
        "id": f'{el["type"][0]}{el["id"]}',
        "name": t.get("name", ""),
        "name_en": t.get("name:en", ""),
        "name_ar": t.get("name:ar", ""),
        "category": cat,
        "type": sub,
        "gov": gov_name,
        "area": t.get("addr:suburb") or t.get("addr:city") or t.get("addr:district", ""),
        "address": addr,
        "lat": round(lat, 6) if lat else None,
        "lon": round(lon, 6) if lon else None,
        "phones": phones_of(t),
        "email": t.get("email") or t.get("contact:email", ""),
        "facebook": fb,
        "instagram": ig,
        "hours": t.get("opening_hours", ""),
        "has_social_site": bool(social_site),
        "osm": f'https://www.openstreetmap.org/{el["type"]}/{el["id"]}',
    }
    lead["score"] = score(lead)
    return lead


# ---------------------------------------------------------------- Main
def main():
    cfg = json.load(open(CONFIG, encoding="utf-8"))
    govs = cfg["governorates"]
    wanted = sys.argv[1:] or list(govs)
    os.makedirs(OUT_DIR, exist_ok=True)
    json_path = os.path.join(OUT_DIR, "leads.json")

    previous = {}
    if os.path.exists(json_path):
        previous = {l["id"]: l for l in json.load(open(json_path, encoding="utf-8"))}
    today = dt.date.today().isoformat()

    leads, failed = {}, []
    for code in wanted:
        name = govs.get(code, code)
        print(f"→ {name} ({code})", flush=True)
        try:
            elements = overpass(build_query(code, cfg["categories"]))
        except RuntimeError as e:
            print(f"  ✗ {e}", flush=True)
            failed.append(code)
            continue
        kept = 0
        for el in elements:
            lead = to_lead(el, name, cfg["categories"])
            if not lead:
                continue
            if cfg.get("require_contact") and not (lead["phones"] or lead["email"] or lead["facebook"] or lead["instagram"]):
                continue
            leads[lead["id"]] = lead
            kept += 1
        print(f"  {len(elements)} businesses, {kept} leads without a website", flush=True)
        time.sleep(5)  # be polite to the free public servers

    # Keep data for governorates that failed this run, so one outage doesn't wipe them.
    failed_names = {govs.get(c, c) for c in failed}
    skipped_names = {govs[c] for c in govs if c not in wanted}
    for lid, old in previous.items():
        if lid not in leads and (old["gov"] in failed_names or old["gov"] in skipped_names):
            leads[lid] = old
    for lid, lead in leads.items():
        lead["first_seen"] = previous.get(lid, {}).get("first_seen", today)

    rows = sorted(leads.values(), key=lambda l: (-l["score"], l["gov"], l["name"]))
    if not rows and previous:
        sys.exit("No leads fetched at all; keeping the old data.")

    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT_DIR, "leads.csv"), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["name", "name_ar", "category", "type", "governorate", "area", "address",
                    "phone", "whatsapp", "email", "facebook", "instagram", "hours", "score",
                    "first_seen", "lat", "lon", "osm"])
        for l in rows:
            mob = next((p["e164"] for p in l["phones"] if p["mobile"]), "")
            w.writerow([l["name"], l["name_ar"], l["category"], l["type"], l["gov"], l["area"],
                        l["address"], " / ".join(p["display"] for p in l["phones"]),
                        mob, l["email"], l["facebook"], l["instagram"], l["hours"],
                        l["score"], l["first_seen"], l["lat"], l["lon"], l["osm"]])
    by_gov, by_cat = {}, {}
    for l in rows:
        by_gov[l["gov"]] = by_gov.get(l["gov"], 0) + 1
        by_cat[l["category"]] = by_cat.get(l["category"], 0) + 1
    meta = {
        "updated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"),
        "total": len(rows),
        "with_mobile": sum(1 for l in rows if any(p["mobile"] for p in l["phones"])),
        "new_today": sum(1 for l in rows if l["first_seen"] == today),
        "by_gov": by_gov,
        "by_category": by_cat,
        "failed": failed,
    }
    with open(os.path.join(OUT_DIR, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    print(f"Done: {len(rows)} leads ({meta['with_mobile']} with a mobile number).")
    if failed:
        print(f"Failed: {', '.join(failed)}")


if __name__ == "__main__":
    main()
