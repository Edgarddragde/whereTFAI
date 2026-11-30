#!/usr/bin/env python3
"""Enrich campus.geojson buildings with Cal Poly building numbers.

Source of truth: name_buildings.pdf (official AFD space-management directory).
Strategy per building:
  1. If the map name already embeds a number (e.g. "57- Vet Hospital", "171A",
     "Mathematics and Science (38)"), extract it.
  2. Otherwise fuzzy-match the name to the official name->number list.
Writes campus.enriched.geojson with two new props on buildings:
  number : full official code, e.g. "052-0", "153-B"  (or "" if unknown)
  bldg   : integer building number as a string, e.g. "52"  (or "" if unknown)
"""
import json, re, sys
from difflib import SequenceMatcher

PDF = "name_buildings.pdf"
SRC = "campus.geojson"
OUT = "campus.enriched.geojson"


def load_official():
    from pypdf import PdfReader
    r = PdfReader(PDF)
    num_re = re.compile(r'^(.*?)\s+(\d{1,3}-[0-9A-Z]+)\s*$')
    pairs = {}
    for pg in r.pages:
        for line in pg.extract_text().splitlines():
            m = num_re.match(line.strip())
            if m:
                name = m.group(1).strip()
                if name and name.upper() != 'DIRECTORY OF CAL POLY BUILDINGS':
                    pairs[name] = m.group(2).strip()
    return pairs


def norm(s):
    s = s.lower()
    s = re.sub(r'\(.*?\)', '', s)
    s = re.sub(r'^\s*\d+[a-z]?-?\s*', '', s)
    s = s.replace('&', 'and')
    s = re.sub(r'\b(building|bldg|hall|center|centre|lab|labs|laboratory|laboratories)\b', '', s)
    s = re.sub(r'[^a-z0-9 ]', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def embedded_number(name):
    """Pull a number the map name already carries. Returns full code or ''."""
    # "57- Name", "04E- Name", "171A", "160D- ..."
    m = re.match(r'^\s*(\d{1,3})([A-Z]?)[-\s]', name) or re.match(r'^\s*(\d{1,3})([A-Z])\s*$', name)
    if m:
        n = int(m.group(1)); suf = m.group(2) or '0'
        return f'{n:03d}-{suf}'
    # "Name (38)"
    m = re.search(r'\((\d{1,3})\)', name)
    if m:
        return f'{int(m.group(1)):03d}-0'
    return ''


def to_bldg(code):
    """'052-0' -> '52', '153-B' -> '153'."""
    m = re.match(r'(\d{1,3})-', code)
    return str(int(m.group(1))) if m else ''


def best_match(name, offi):
    t = norm(name)
    if not t:
        return 0.0, ''
    best_s, best_num = 0.0, ''
    for on, ov in offi:
        if not on:
            continue
        r = SequenceMatcher(None, t, on).ratio()
        if set(t.split()) and set(t.split()) <= set(on.split()):
            r = max(r, 0.9)
        if r > best_s:
            best_s, best_num = r, ov
    return best_s, best_num


def main():
    official = load_official()
    offi = [(norm(k), v) for k, v in official.items()]
    data = json.load(open(SRC))

    stats = {'embedded': 0, 'fuzzy': 0, 'none': 0, 'buildings': 0}
    for f in data['features']:
        p = f['properties']
        if p.get('kind') != 'building':
            continue
        stats['buildings'] += 1
        name = (p.get('name') or '').strip()
        code = ''
        if name:
            code = embedded_number(name)
            if code:
                stats['embedded'] += 1
            else:
                s, num = best_match(name, offi)
                if s >= 0.6:
                    code = num
                    stats['fuzzy'] += 1
        if not code:
            stats['none'] += 1
        p['number'] = code
        p['bldg'] = to_bldg(code)

    # Promote properties.id to a top-level feature id so MapLibre setFeatureState
    # (used for hover highlighting) can match features by id.
    for f in data['features']:
        pid = f['properties'].get('id')
        if pid is not None:
            try:
                f['id'] = int(pid)
            except (TypeError, ValueError):
                pass

    json.dump(data, open(OUT, 'w'))
    with_num = stats['embedded'] + stats['fuzzy']
    print(f"buildings: {stats['buildings']}")
    print(f"  with number: {with_num} (embedded {stats['embedded']}, fuzzy {stats['fuzzy']})")
    print(f"  without number: {stats['none']}")
    print(f"wrote {OUT}")


if __name__ == '__main__':
    main()
