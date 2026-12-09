#!/usr/bin/env python3
"""Write docs/room-status.md: which buildings have usable room data and which do not.

Reads rooms.json, map.geojson and events.json from the Cal Poly campus pack.
Run after scripts/align_rooms.py. Standard library only.

Usage: python3 scripts/room_status.py
"""
import json, re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACK = ROOT / "public" / "campuses" / "calpoly"
OUT = ROOT / "docs" / "room-status.md"
MIN_WALLS = 30   # keep in step with MIN_WALLS in src/store/state.js

rooms = json.load(open(PACK / "rooms.json"))
buildings = rooms["buildings"]
geo = json.load(open(PACK / "map.geojson"))
events = json.load(open(PACK / "events.json"))

on_map = defaultdict(set)
unnumbered = set()
for f in geo["features"]:
    p = f["properties"]
    if p.get("kind") != "building" or not p.get("name"):
        continue
    if p.get("number"):
        on_map[p["number"]].add(p["name"])
    else:
        unnumbered.add(p["name"])


def status(code, b):
    levels = b.get("levels") or []
    if not levels:
        return "No plan", "The university publishes no floor plan PDF for this building"
    readable = [l for l in levels if not l.get("scanned")]
    scanned = len(levels) - len(readable)
    shown = [l for l in levels if l.get("t") and l.get("walls", 0) >= MIN_WALLS]
    unsure = any(l.get("unsure") for l in levels)
    place = b.get("placement")
    if not readable:
        return "Unreadable", "Every page of the plan is a scanned image"
    if code not in on_map:
        return "Not on map", "Rooms are listed, but no map building carries this code"
    if not place or not place["ok"]:
        if not place:
            return "Not placed", "Plan has no usable drawing to match"
        return "Not placed", f"Plan did not match the map footprint (best overlap {place['overlap']:.2f}). Usually the footprint has the wrong code"
    notes = []
    if scanned:
        notes.append(f"{scanned} scanned page{'s' if scanned > 1 else ''} with no room list")
    missing = len(readable) - len(shown)
    if missing:
        notes.append(f"{missing} floor{'s' if missing > 1 else ''} not drawn")
    if sum(1 for l in readable for r in l["rooms"] if not r.get("kind")) < 3:
        notes.append("plan has walls but no room numbers")
    if place.get("scale") == "estimated":
        notes.append("plan prints no scale, size estimated from the footprint")
    if unsure:
        return "Check orientation", "; ".join(["Symmetric outline, plan may be turned around"] + notes)
    if place["overlap"] < 0.7:
        return "Check placement", "; ".join([f"Weak match (overlap {place['overlap']:.2f})"] + notes)
    if notes:
        return "Partial", "; ".join(notes)
    return "OK", ""


rows = []
for code in sorted(set(buildings) | set(on_map)):
    b = buildings.get(code, {})
    if not b.get("levels") and code not in on_map:
        continue
    st, note = status(code, b)
    levels = b.get("levels") or []
    rows.append({
        "code": code,
        "name": " / ".join(sorted(on_map.get(code, []))) or b.get("name", ""),
        "pages": len(levels),
        "shown": sum(1 for l in levels if l.get("t") and l.get("walls", 0) >= MIN_WALLS),
        "status": st, "note": note,
    })

by_status = defaultdict(list)
for r in rows:
    by_status[r["status"]].append(r)

# Events: which of today's events can be pinned to a room.
ev_rows = []
for e in events.get("events", []):
    if e.get("online"):
        continue
    code = e.get("building_id")
    key = f"{code[:3]}-{code[3:] or '0'}" if code else None
    room = re.sub(r"^0+(?=\w)", "", (e.get("room") or "").upper())
    b = buildings.get(key, {}) if key else {}
    pinned = any(l.get("t") and any(r["n"] == room and "x" in r for r in l["rooms"]) for l in b.get("levels", [])) if room else False
    if pinned:
        result = "Pinned to room"
    elif key and key in on_map:
        result = "Building only"
    elif key:
        result = "Listed only (building code not on map)"
    else:
        result = "Listed only, or matched by name"
    st = next((r["status"] for r in rows if r["code"] == key), "") if key else ""
    ev_rows.append((e.get("start", ""), e.get("title", ""), (e.get("building_name") or "").strip(), room, result, st))

ORDER = ["OK", "Partial", "Check orientation", "Check placement", "Not placed", "Unreadable", "Not on map", "No plan"]
MEANING = {
    "OK": "Every readable floor is drawn inside the building",
    "Partial": "Drawn, but some floors are missing",
    "Check orientation": "Drawn, but the plan may be turned around (rooms on the wrong side)",
    "Check placement": "Drawn, but the match to the footprint was weak",
    "Not placed": "Rooms are listed in the app but cannot be drawn",
    "Unreadable": "The plan is a scan, no rooms could be read",
    "Not on map": "Room data exists but the map has no building with this code",
    "No plan": "On the map, but there is no floor plan to read",
}

out = ["# Room data status", "",
       "Generated by `python3 scripts/room_status.py`. Do not edit by hand; re-run the script after `scripts/align_rooms.py`.", "",
       f"Data generated {rooms.get('generated', '')}. Events file dated {events.get('date', '')}.", "",
       "## Summary", "", "| Status | Buildings | Meaning |", "| --- | --- | --- |"]
for st in ORDER:
    if by_status[st]:
        out.append(f"| {st} | {len(by_status[st])} | {MEANING[st]} |")
out += ["", "A floor is drawn only when it is placed on the map and has at least "
        f"{MIN_WALLS} wall segments. In the app those floors have a \"Show rooms\" row.", ""]
for st in ORDER:
    if st == "OK" or not by_status[st]:
        continue
    out += [f"## {st}", "", "| Code | Building | Floors drawn | Note |", "| --- | --- | --- | --- |"]
    for r in by_status[st]:
        out.append(f"| `{r['code']}` | {r['name']} | {r['shown']} of {r['pages']} | {r['note']} |")
    out.append("")
out += ["## OK", "", ", ".join(f"`{r['code']}` {r['name']}" for r in by_status["OK"]), ""]
if unnumbered:
    out += ["## Named map buildings with no building code", "",
            "These cannot be linked to room data until they get a code in `OVERRIDES` in `scripts/build_pack.py`.", "",
            ", ".join(sorted(unnumbered)), ""]
out += ["## Events in the current events file", "",
        "Every event is always in the Events list. This shows how precisely each one can be placed.", "",
        "| Time | Event | Location | Room | On the map | Building status |", "| --- | --- | --- | --- | --- | --- |"]
for row in ev_rows:
    out.append("| " + " | ".join(str(c).replace("|", "/") for c in row) + " |")
out.append("")
OUT.write_text("\n".join(out))
print({st: len(by_status[st]) for st in ORDER if by_status[st]})
print("wrote", OUT)
