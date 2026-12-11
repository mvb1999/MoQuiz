"""Baut karten/schweiz.svg (Landesfläche, Kantone, Seen) für die Kartenfrage.

Quelle der Geodaten: Bundesamt für Statistik (BFS), GEOSTAT, generalisierte Gemeindegrenzen,
aufbereitet im npm-Paket «swiss-maps» (Interactive Things, BSD-3-Clause), Jahrgang 2026.
Nutzungsbedingung des BFS: freie Nutzung, Quellenangabe ist Pflicht.

Aufruf:
  npm pack swiss-maps@4.7.0 && tar xzf swiss-maps-4.7.0.tgz
  python3 brand/quelle/build_map.py package/2026/ch-combined.json karten/schweiz.svg

Projektion: einfache, längentreue Zylinderprojektion mit cos(46.8°) als Breitenfaktor. Für die
Schweiz ist der Fehler kleiner als ein Pixel. Dieselben Werte stehen in app.js (MAP_GEO).
"""
import json, math, sys

LON0, LAT_MAX, LAT_REF = 5.9559, 47.8084, 46.8
K = math.cos(math.radians(LAT_REF))
S = 1000 / ((10.4921 - LON0) * K)      # Einheiten pro Grad Breite
PAD = 12
W = round(1000 + 2 * PAD)
H = round((LAT_MAX - 45.8179) * S + 2 * PAD)

def proj(lon, lat):
    return ((lon - LON0) * K * S + PAD, (LAT_MAX - lat) * S + PAD)

def decode(topo):
    sx, sy = topo['transform']['scale']; tx, ty = topo['transform']['translate']
    out = []
    for arc in topo['arcs']:
        x = y = 0; pts = []
        for dx, dy in arc:
            x += dx; y += dy; pts.append(proj(x * sx + tx, y * sy + ty))
        out.append(pts)
    return out

def simplify(pts, tol):
    if len(pts) < 3: return pts
    def rdp(a, b):
        (x1, y1), (x2, y2) = pts[a], pts[b]; dx, dy = x2 - x1, y2 - y1; L = math.hypot(dx, dy)
        best, idx = -1, -1
        for i in range(a + 1, b):
            # Geschlossener Ring (Anfang = Ende): Abstand zum Punkt statt zur Strecke
            d = math.hypot(pts[i][0] - x1, pts[i][1] - y1) if L < 1e-6 else abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / L
            if d > best: best, idx = d, i
        if best > tol: return rdp(a, idx)[:-1] + rdp(idx, b)
        return [pts[a], pts[b]]
    return rdp(0, len(pts) - 1)

def ring(arcs, idxs):
    pts = []
    for i in idxs:
        a = arcs[i] if i >= 0 else arcs[~i][::-1]
        pts.extend(a if not pts else a[1:])
    return pts

def path(geom, arcs, tol):
    polys = geom['arcs'] if geom['type'] == 'MultiPolygon' else [geom['arcs']]
    d = []
    for poly in polys:
        for r in poly:
            p = simplify(ring(arcs, r), tol)
            if len(p) < 3: continue
            d.append('M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in p) + 'Z')
    return ''.join(d)

def main(src, dst):
    topo = json.load(open(src)); arcs = decode(topo); o = topo['objects']
    land = ''.join(path(g, arcs, 0.5) for g in o['country']['geometries'])
    cantons = ''.join(path(g, arcs, 0.6) for g in o['cantons']['geometries'])
    lakes = ''.join(path(g, arcs, 0.5) for g in o['lakes']['geometries'])
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" data-w="{W}" data-h="{H}">'
           f'<!-- Quelle: Bundesamt für Statistik (BFS), GEOSTAT -->'
           f'<path class="ch-land" d="{land}"/><path class="ch-kantone" d="{cantons}"/><path class="ch-seen" d="{lakes}"/></svg>\n')
    open(dst, 'w').write(svg)
    print(dst, len(svg), 'Bytes', W, 'x', H)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
