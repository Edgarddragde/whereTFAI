#!/usr/bin/env python3
"""Fetch Cal Poly public events and write today's events to events.json.

Reuses the location parser from ~/experiments/events-calpoly/extract_events.py.
Each event location like "Recreation Center 043 -0215 (Studio 3)" parses into
building_name / building_id / room / room_description. We also normalize the
building id ("043" -> "43", "019A" -> "19") to match the map's `bldg` property.

Source: live RSS at now.calpoly.edu/events.rss. If the fetch fails the existing
events.json is left untouched.

Usage: python3 scripts/fetch_events.py   # writes public/campuses/calpoly/events.json
"""
import xml.etree.ElementTree as ET
import urllib.request, re, json
from datetime import datetime
from pathlib import Path

URL = "https://now.calpoly.edu/events.rss"
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "campuses" / "calpoly" / "events.json"

def parse_location(location):
    pattern = r"^(.*?)\s+(\d{3}[A-Za-z]?)\s*-\s*([0-9A-Za-z]{4})\b(.*)$"
    m = re.match(pattern, location.strip())
    if m:
        return {
            "building_name": m.group(1).strip(),
            "building_id": m.group(2),
            "room": m.group(3),
            "room_description": m.group(4).strip(),
        }
    return {"building_name": location, "building_id": None, "room": None, "room_description": None}


def norm_bldg(building_id):
    """'043' -> '43', '019A' -> '19'. Matches the map's `bldg` property."""
    if not building_id:
        return ""
    m = re.match(r"(\d{1,3})", building_id)
    return str(int(m.group(1))) if m else ""


def get_feed():
    try:
        with urllib.request.urlopen(URL, timeout=30) as r:
            print("fetched live feed")
            return r.read()
    except Exception as e:
        # keep the previously published events.json rather than failing the build
        raise SystemExit(f"live fetch failed ({e}); keeping existing {OUT.name}")


def is_online(loc):
    s = (loc or "").strip().lower()
    return s.startswith("http") or s == "online"


def main():
    root = ET.fromstring(get_feed())
    ns = {"event": "events"}
    items = root.findall("./channel/item")

    today = datetime.now().date()
    dt_re = re.compile(r'class="dt-start dtstart" datetime="([^"]+)"')
    end_re = re.compile(r'class="dt-end dtend" datetime="([^"]+)"')
    events = []
    for it in items:
        title = it.findtext("title") or ""
        loc = it.findtext("event:location", default="", namespaces=ns) or ""
        link = it.findtext("link") or ""
        desc = it.findtext("description") or ""

        # Accurate LOCAL start comes from the description's ISO datetime (…-08:00).
        # Fall back to the GMT <start> only if the description has none.
        m = dt_re.search(desc)
        start = None
        if m:
            try:
                start = datetime.fromisoformat(m.group(1))
            except ValueError:
                start = None
        if start is None:
            try:
                start = datetime.strptime(
                    it.findtext("event:start", default="", namespaces=ns),
                    "%a, %d %b %Y %H:%M:%S %Z")
            except ValueError:
                continue

        if start.date() != today:
            continue

        # End time: an event that runs past midnight ends at 23:59 for today's purposes.
        end = None
        m = end_re.search(desc)
        if m:
            try:
                end = datetime.fromisoformat(m.group(1))
            except ValueError:
                end = None
        end_str = None
        if end:
            end_str = end.strftime("%H:%M") if end.date() == start.date() else "23:59"

        p = parse_location(loc)
        events.append({
            "title": title.strip(),
            "start": start.strftime("%H:%M"),
            "end": end_str,
            "online": is_online(loc),
            "location_raw": loc.strip(),
            "building_name": p["building_name"],
            "building_id": p["building_id"],
            "bldg": norm_bldg(p["building_id"]),
            "room": p["room"],
            "room_description": p["room_description"],
            "link": link.strip(),
        })

    events.sort(key=lambda e: e["start"])
    out = {"generated": datetime.now().isoformat(timespec="seconds"),
           "date": today.isoformat(),
           "count": len(events),
           "events": events}
    json.dump(out, open(OUT, "w"), indent=0)

    mappable = sum(1 for e in events if e["bldg"] and not e["online"])
    print(f"today ({today}): {len(events)} events, {mappable} with a building number")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
