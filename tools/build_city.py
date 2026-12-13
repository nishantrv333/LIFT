"""Turn an Overpass Turbo GeoJSON export into the compact city file the game loads.

Usage: python3 tools/build_city.py <export.geojson> <out city.json>

Output format (all lengths in decimetres, ints, to keep the file small):
{
  "attribution": "...",
  "origin": [lat0, lon0],
  "bounds": [minX, minZ, maxX, maxZ],          # play area, metres
  "palette": ["#rrggbb", ...],                  # wall tints
  "b": [[minY, maxY, colorIndex, x0, z0, x1, z1, ...], ...]
}
x points east, z points south (three.js convention: north is -z).
"""
import json, math, re, sys, hashlib
from shapely.geometry import Polygon, Point
from shapely.strtree import STRtree

SRC, OUT = sys.argv[1], sys.argv[2]
LEVEL_H = 3.6

data = json.load(open(SRC))
feats = [f for f in data["features"] if f["geometry"]["type"] == "Polygon"]

lats, lons = [], []
for f in feats:
    for lon, lat in f["geometry"]["coordinates"][0]:
        lats.append(lat); lons.append(lon)

# Play area = the box the export was made from (Square Mile core).
BOX = (51.5105, -0.0935, 51.5170, -0.0790)  # minlat, minlon, maxlat, maxlon
LAT0 = (BOX[0] + BOX[2]) / 2
LON0 = (BOX[1] + BOX[3]) / 2
KX = 111320.0 * math.cos(math.radians(LAT0))
KZ = 110540.0


def to_xz(lon, lat):
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)


def num(v):
    if v is None:
        return None
    m = re.match(r"\s*(-?\d+(?:\.\d+)?)", str(v))
    return float(m.group(1)) if m else None


def stable_rand(s, lo, hi):
    h = int(hashlib.md5(s.encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
    return lo + (hi - lo) * h

NAMED = {
    "white": "#d8d8d8", "grey": "#8a8a8a", "gray": "#8a8a8a", "black": "#2a2a2a", "brown": "#7a5a3c",
    "beige": "#cbb994", "red": "#8a3a30", "yellow": "#c9b36a", "silver": "#a8b0b8", "blue": "#4a6a8a",
    "green": "#4a6a4a", "lightgrey": "#b8b8b8", "darkgrey": "#555555", "tan": "#b59a72", "cream": "#e6dcc0",
    "orange": "#b06a3a", "lightgray": "#b8b8b8", "darkgray": "#555555", "maroon": "#5a2a2a", "ivory": "#e8e4d0",
}


def parse_colour(v):
    if not v:
        return None
    v = v.strip().lower()
    if re.fullmatch(r"#[0-9a-f]{6}", v):
        return v
    if re.fullmatch(r"#[0-9a-f]{3}", v):
        return "#" + "".join(c * 2 for c in v[1:])
    return NAMED.get(v.replace(" ", "").replace("_", ""))

# Night palette: real tints pulled down towards the game's dark blue-grey.
BASE = (0x4a, 0x52, 0x68)


def night(hexc):
    r, g, b = (int(hexc[i:i + 2], 16) for i in (1, 3, 5))
    mix = 0.45
    r, g, b = (int(BASE[i] * (1 - mix) + c * mix) for i, c in enumerate((r, g, b)))
    return (r // 8 * 8, g // 8 * 8, b // 8 * 8)

palette, pal_index = [], {}


def pal(rgb):
    if rgb not in pal_index:
        pal_index[rgb] = len(palette)
        palette.append("#%02x%02x%02x" % rgb)
    return pal_index[rgb]

items = []
for f in feats:
    p = f["properties"]
    is_part = p.get("building:part") not in (None, "no")
    is_bld = p.get("building") not in (None, "no")
    if not (is_part or is_bld):
        continue
    if p.get("location") in ("underground",) or (num(p.get("layer")) or 0) < 0:
        continue
    if p.get("building") in ("roof", "construction") and not is_part:
        continue
    ring = f["geometry"]["coordinates"][0]
    pts = [to_xz(lon, lat) for lon, lat in ring]
    poly = Polygon(pts)
    if not poly.is_valid:
        poly = poly.buffer(0)
    if poly.is_empty or poly.area < 6:
        continue
    if poly.geom_type != "Polygon":
        poly = max(poly.geoms, key=lambda g: g.area)
    poly = poly.simplify(0.35, preserve_topology=True)

    h = num(p.get("height"))
    lv = num(p.get("building:levels"))
    roof_lv = num(p.get("roof:levels")) or 0
    if h is None and lv is not None:
        h = (lv + roof_lv) * LEVEL_H + 1.0
    if h is None:
        h = stable_rand(p["@id"], 14, 26)
    mh = num(p.get("min_height"))
    ml = num(p.get("building:min_level"))
    if mh is None and ml is not None:
        mh = ml * LEVEL_H
    mh = mh or 0.0
    if h - mh < 1.0:
        continue
    col = parse_colour(p.get("building:colour")) or ("#6a6e78" if h > 80 else "#7a7064")
    items.append({"poly": poly, "min": mh, "max": h, "part": is_part, "col": col, "id": p["@id"]})

# A building outline that has parts inside it is drawn by its parts instead.
parts = [it for it in items if it["part"]]
tree = STRtree([it["poly"] for it in parts])
keep = []
for it in items:
    if not it["part"]:
        hits = tree.query(it["poly"])
        if any(it["poly"].contains(parts[i]["poly"].representative_point()) for i in hits):
            continue
    keep.append(it)

bx0, bz0 = to_xz(BOX[1], BOX[2])
bx1, bz1 = to_xz(BOX[3], BOX[0])
out_b = []
for it in keep:
    coords = list(it["poly"].exterior.coords)[:-1]
    # counter-clockwise in x/z so wall normals point out consistently
    if Polygon(coords).exterior.is_ccw is False:
        coords = coords[::-1]
    flat = []
    for x, z in coords:
        flat += [round(x * 10), round(z * 10)]
    out_b.append([round(it["min"] * 10), round(it["max"] * 10), pal(night(it["col"]))] + flat)

out = {
    "attribution": "Map data © OpenStreetMap contributors, ODbL",
    "origin": [LAT0, LON0],
    "bounds": [round(bx0), round(bz0), round(bx1), round(bz1)],
    "palette": palette,
    "b": out_b,
}
json.dump(out, open(OUT, "w"), separators=(",", ":"))
hs = sorted(b[1] / 10 for b in out_b)
print(f"buildings {len(out_b)}  parts kept {sum(1 for k in keep if k['part'])}  palette {len(palette)}")
print(f"bounds m {out['bounds']}  tallest {hs[-5:]}  median {hs[len(hs)//2]}")
