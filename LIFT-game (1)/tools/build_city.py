"""Turn an Overpass Turbo GeoJSON export into a map file the game loads.

Usage:
  python3 tools/build_city.py export.geojson public/maps/<id>.json --box minlat,minlon,maxlat,maxlon

Output (lengths in decimetres, ints, to keep the file small):
{
  "attribution": "...",
  "origin": [lat0, lon0],
  "bounds": [minX, minZ, maxX, maxZ],     # play area in metres
  "palette": ["#rrggbb", ...],             # wall tints
  "v": 2,
  "b":  [[minY, maxY, mat, roofShape, roofH, roofColour, x0, z0, ...], ...],   # buildings
        mat: 0 yellow brick, 1 red brick, 2 Portland stone, 3 white stucco, 4 glass, 5 concrete
        roofShape: 0 flat, 1 gabled, 2 hipped, 3 pyramidal, 4 dome, 5 skillion, 6 mansard
  "sf": [i, ...],                          # buildings with shops along the street
  "pv": [[[outer], [hole], ...], ...],     # pavements
  "nt": [i, ...],                          # buildings that are never a heist target or pickup
  "w":  [[x0, z0, x1, z1, ...], ...],      # water you can't walk into
  "g":  [[x0, z0, ...], ...]               # parks and grass (looks only)
}
x points east, z points south (north is -z, as in three.js).
"""
import argparse, json, math, re, hashlib
from shapely.geometry import Polygon, box as sbox
from shapely.strtree import STRtree

ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("out")
ap.add_argument("--box", required=True, help="minlat,minlon,maxlat,maxlon of the play area")
args = ap.parse_args()
BOX = tuple(float(v) for v in args.box.split(","))
LEVEL_H = 3.6

data = json.load(open(args.src))
feats = [f for f in data["features"] if f["geometry"]["type"] in ("Polygon", "MultiPolygon")]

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

palette, pal_index = [], {}


def pal(hexc):
    if hexc not in pal_index:
        pal_index[hexc] = len(palette)
        palette.append(hexc)
    return pal_index[hexc]


def rgb(hexc):
    return tuple(int(hexc[i:i + 2], 16) for i in (1, 3, 5))

MATS = {"brick": None, "stone": 2, "sandstone": 2, "limestone": 2, "plaster": 3, "stucco": 3, "render": 3,
        "glass": 4, "mirror": 4, "concrete": 5, "metal": 4, "steel": 4, "panel": 5}


def material(p, h, nt, seed):
    m = (p.get("building:material") or p.get("building:facade:material") or "").lower()
    col = parse_colour(p.get("building:colour"))
    r = stable_rand(seed, 0, 1)
    if m == "brick" or m == "bricks":
        if col:
            R, G, B = rgb(col)
            return 1 if R > G + 25 else 0
        return 0 if r < 0.6 else 1
    if m in MATS and MATS[m] is not None:
        return MATS[m]
    if col:
        R, G, B = rgb(col)
        if min(R, G, B) > 222:
            return 3
        if R > 190 and G > 165 and B > 120 and R >= B:
            return 2
        if R > G + 25 and R < 190:
            return 1
        if abs(R - G) < 18 and abs(G - B) < 18:
            return 4 if h > 45 else 5
        if R > G and G > B and R < 190:
            return 0
    if nt:
        return 2
    if h > 70:
        return 4
    if h > 32:
        return 4 if r < 0.42 else (5 if r < 0.68 else 2)
    return 0 if r < 0.34 else (1 if r < 0.52 else (2 if r < 0.8 else 3))

ROOFS = {"flat": 0, "gabled": 1, "hipped": 2, "half-hipped": 2, "side_hipped": 2, "pyramidal": 3, "dome": 4,
         "onion": 4, "round": 4, "skillion": 5, "lean_to": 5, "mansard": 6, "gambrel": 6, "saltbox": 1,
         "quadruple_saltbox": 2, "cone": 3}
ROOF_DEFAULT = {0: "#6b6964", 1: "#5c6168", 2: "#5c6168", 3: "#5c6168", 4: "#7d8a8f", 5: "#5c6168", 6: "#5c6168"}


def roof(p, poly, h, mh):
    shape = ROOFS.get((p.get("roof:shape") or "flat").lower(), 0)
    rh = num(p.get("roof:height"))
    if rh is None and num(p.get("roof:levels")) and shape:
        rh = num(p.get("roof:levels")) * 3.0
    w = math.sqrt(max(poly.area, 1))
    if rh is None:
        rh = {0: 0, 1: min(4.0, w * 0.35), 2: min(3.5, w * 0.3), 3: min(6.0, w * 0.6), 4: w * 0.45, 5: min(2.5, w * 0.2), 6: 3.0}[shape]
    rh = max(0.0, min(rh, (h - mh) * 0.85))
    if shape and rh < 0.4:
        shape, rh = 0, 0.0
    rc = parse_colour(p.get("roof:colour"))
    if (p.get("roof:material") or "") == "copper":
        rc = rc or "#5f9e8a"
    if rc and shape:  # roofs drawn in their real colour, greyed a touch
        R, G, B = rgb(rc)
        rc = "#%02x%02x%02x" % (int(R * 0.85), int(G * 0.85), int(B * 0.85))
    return shape, rh, rc or ROOF_DEFAULT[shape]


SHOP_AMENITY = {"cafe", "restaurant", "pub", "bar", "bank", "fast_food", "pharmacy"}


def shopfront(p, h, mat, seed):
    if mat == 4 or h < 7:
        return False
    if p.get("shop") or p.get("amenity") in SHOP_AMENITY or p.get("building") in ("retail", "commercial"):
        return True
    if p.get("building") in ("house", "residential", "apartments", "terrace", "detached", "semidetached_house"):
        return stable_rand(seed + "s", 0, 1) < 0.15
    return stable_rand(seed + "s", 0, 1) < 0.55


# Places a heist should never be set in: government, royal, religious, emergency, schools, hospitals, landmarks.
NO_BUILDING = {"government", "civic", "public", "church", "cathedral", "chapel", "mosque", "synagogue", "temple",
               "religious", "palace", "parliament", "hospital", "school", "university", "college", "kindergarten",
               "fire_station", "police", "train_station", "transportation", "military", "embassy", "castle", "museum"}
NO_AMENITY = {"place_of_worship", "townhall", "courthouse", "police", "embassy", "hospital", "school", "university",
              "college", "fire_station", "prison", "library", "clinic", "kindergarten"}


def protected(p):
    if p.get("building") in NO_BUILDING:
        return True
    if p.get("amenity") in NO_AMENITY:
        return True
    if p.get("office") in ("government", "diplomatic") or p.get("government") or p.get("diplomatic"):
        return True
    if p.get("historic") or p.get("military") or p.get("tourism") in ("attraction", "museum"):
        return True
    return False


play = sbox(*to_xz(BOX[1], BOX[2]), *to_xz(BOX[3], BOX[0])).buffer(150)


def polys_of(f):
    g = f["geometry"]
    rings = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    out = []
    for r in rings:
        poly = Polygon([to_xz(lon, lat) for lon, lat in r[0]])
        if not poly.is_valid:
            poly = poly.buffer(0)
        if poly.is_empty:
            continue
        geoms = [poly] if poly.geom_type == "Polygon" else list(getattr(poly, "geoms", []))
        out += [p for p in geoms if p.geom_type == "Polygon"]
    return out


def flat(poly, simplify=0.35):
    poly = poly.simplify(simplify, preserve_topology=True)
    if poly.is_empty or poly.geom_type != "Polygon":
        return None
    coords = list(poly.exterior.coords)[:-1]
    if Polygon(coords).exterior.is_ccw is False:
        coords = coords[::-1]
    out = []
    for x, z in coords:
        out += [round(x * 10), round(z * 10)]
    return out if len(out) >= 6 else None

items, water, green, water_polys = [], [], [], []
for f in feats:
    p = f["properties"]
    is_part = p.get("building:part") not in (None, "no")
    is_bld = p.get("building") not in (None, "no")
    if not (is_part or is_bld):
        if p.get("natural") == "water" or p.get("waterway") == "riverbank" or p.get("water"):
            for poly in polys_of(f):
                poly = poly.intersection(play)
                for g in ([poly] if poly.geom_type == "Polygon" else list(getattr(poly, "geoms", []))):
                    if g.geom_type == "Polygon" and g.area > 20 and (fl := flat(g, 1.0)):
                        water.append(fl)
                        water_polys.append(g)
        elif p.get("leisure") in ("park", "garden") or p.get("landuse") in ("grass", "village_green"):
            for poly in polys_of(f):
                poly = poly.intersection(play)
                for g in ([poly] if poly.geom_type == "Polygon" else list(getattr(poly, "geoms", []))):
                    if g.geom_type == "Polygon" and g.area > 40 and (fl := flat(g, 1.0)):
                        green.append(fl)
        continue
    if p.get("location") in ("underground",) or (num(p.get("layer")) or 0) < 0:
        continue
    if p.get("building") in ("roof", "construction") and not is_part:
        continue
    polys = polys_of(f)
    if not polys:
        continue
    poly = max(polys, key=lambda g: g.area)
    if poly.area < 6:
        continue
    poly = poly.simplify(0.35, preserve_topology=True)
    if poly.is_empty or poly.geom_type != "Polygon":
        continue

    h = num(p.get("height"))
    lv = num(p.get("building:levels"))
    roof_lv = num(p.get("roof:levels")) or 0
    if h is None and lv is not None:
        h = (lv + roof_lv) * LEVEL_H + 1.0
    if h is None:
        h = stable_rand(p.get("@id", str(poly.centroid)), 14, 26)
    mh = num(p.get("min_height"))
    ml = num(p.get("building:min_level"))
    if mh is None and ml is not None:
        mh = ml * LEVEL_H
    mh = mh or 0.0
    if h - mh < 1.0:
        continue
    nt = protected(p)
    seed = p.get("@id", str(poly.centroid))
    mat = material(p, h, nt, seed)
    shape, rh, rc = roof(p, poly, h, mh)
    items.append({"poly": poly, "min": mh, "max": h, "part": is_part, "nt": nt, "mat": mat,
                  "roof": shape, "rh": rh, "rc": rc, "shop": (mh < 0.5) and not nt and shopfront(p, h, mat, seed)})

# A building outline with parts inside it is drawn by its parts; the parts inherit its protection.
parts = [it for it in items if it["part"]]
tree = STRtree([it["poly"] for it in parts]) if parts else None
keep = []
for it in items:
    if not it["part"] and tree is not None:
        inside = [parts[i] for i in tree.query(it["poly"]) if it["poly"].contains(parts[i]["poly"].representative_point())]
        if inside:
            if it["nt"]:
                for pt in inside:
                    pt["nt"] = True
            continue
    keep.append(it)

bx0, bz0 = to_xz(BOX[1], BOX[2])
bx1, bz1 = to_xz(BOX[3], BOX[0])
out_b, nt, sf = [], [], []
for it in keep:
    fl = flat(it["poly"], 0.0)
    if not fl:
        continue
    if it["nt"]:
        nt.append(len(out_b))
    if it["shop"]:
        sf.append(len(out_b))
    out_b.append([round(it["min"] * 10), round(it["max"] * 10), it["mat"], it["roof"], round(it["rh"] * 10), pal(it["rc"])] + fl)

# Pavements: a 3 m strip around every block at street level, cut into 200 m tiles.
from shapely.ops import unary_union
ground = [it["poly"] for it in keep if it["min"] < 0.5]
blocks = unary_union([g.buffer(0.05) for g in ground])
walk = unary_union([g.buffer(3.0, join_style=2) for g in ground]).difference(blocks)
for w in water_polys:
    walk = walk.difference(w)
pv = []
T = 200
for tx in range(int(math.floor((bx0 - 150) / T)), int(math.ceil((bx1 + 150) / T))):
    for tz in range(int(math.floor((bz0 - 150) / T)), int(math.ceil((bz1 + 150) / T))):
        tile = walk.intersection(sbox(tx * T, tz * T, (tx + 1) * T, (tz + 1) * T))
        for g in ([tile] if tile.geom_type == "Polygon" else list(getattr(tile, "geoms", []))):
            if g.geom_type != "Polygon" or g.area < 2:
                continue
            g = g.simplify(0.3, preserve_topology=True)
            if g.is_empty or g.geom_type != "Polygon":
                continue
            rings = []
            for k, ring in enumerate([g.exterior] + list(g.interiors)):
                coords = list(ring.coords)[:-1]
                if len(coords) < 3:
                    continue
                rings.append([v for x, z in coords for v in (round(x * 10), round(z * 10))])
            if rings:
                pv.append(rings)

out = {
    "attribution": "Map data \u00a9 OpenStreetMap contributors, ODbL",
    "origin": [LAT0, LON0],
    "bounds": [round(bx0), round(bz0), round(bx1), round(bz1)],
    "palette": palette,
    "v": 2, "b": out_b, "nt": nt, "sf": sf, "w": water, "g": green, "pv": pv,
}
json.dump(out, open(args.out, "w"), separators=(",", ":"))
hs = sorted(b[1] / 10 for b in out_b)
print(f"buildings {len(out_b)}  protected {len(nt)}  shops {len(sf)}  water {len(water)}  green {len(green)}  pavement pieces {len(pv)}")
import collections
print("materials", sorted(collections.Counter(b[2] for b in out_b).items()), " roofs", sorted(collections.Counter(b[3] for b in out_b).items()))
print(f"play area {bx1 - bx0:.0f} x {bz1 - bz0:.0f} m  tallest {hs[-3:]}  median {hs[len(hs)//2]}")
