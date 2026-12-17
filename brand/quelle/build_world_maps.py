"""Baut karten/europa.svg und karten/welt.svg (Landfläche und Ländergrenzen) für die Kartenfrage.

Quelle der Geodaten: Natural Earth (gemeinfrei), aufbereitet im npm-Paket «world-atlas» 2.0.2 (ISC).

Aufruf:
  npm pack world-atlas@2 && tar xzf world-atlas-2.0.2.tgz
  python3 brand/quelle/build_world_maps.py package karten

Projektion wie bei der Schweizer Karte: einfache Zylinderprojektion mit cos(Bezugsbreite) als
Faktor für die Länge. Dieselben Werte stehen in app.js (MAPS).
"""
import json, math, os, sys

MAPS = {
    # Name: (Datei-Auflösung, lon0, lon1, latMax, latMin, Bezugsbreite, Toleranz in Karteneinheiten)
    'europa': ('50m', -25.0, 45.0, 72.0, 34.0, 53.0, 0.35),
    'welt':   ('50m', -180.0, 180.0, 84.0, -60.0, 0.0, 0.3),
}
PAD = 12

def build(src_dir, dst_dir, name, res, lon0, lon1, lat_max, lat_min, lat_ref, tol):
    k = math.cos(math.radians(lat_ref))
    s = 1000 / ((lon1 - lon0) * k)
    w, h = round(1000 + 2 * PAD), round((lat_max - lat_min) * s + 2 * PAD)
    proj = lambda lon, lat: ((lon - lon0) * k * s + PAD, (lat_max - lat) * s + PAD)

    def decode(topo):
        sx, sy = topo['transform']['scale']; tx, ty = topo['transform']['translate']
        out = []
        for arc in topo['arcs']:
            x = y = 0; pts = []
            for dx, dy in arc:
                x += dx; y += dy; pts.append(proj(x * sx + tx, y * sy + ty))
            out.append(pts)
        return out

    def simplify(pts):
        if len(pts) < 3: return pts
        keep = [False] * len(pts); keep[0] = keep[-1] = True
        stack = [(0, len(pts) - 1)]
        while stack:
            a, b = stack.pop()
            (x1, y1), (x2, y2) = pts[a], pts[b]; dx, dy = x2 - x1, y2 - y1; L = math.hypot(dx, dy)
            best, idx = -1, -1
            for i in range(a + 1, b):
                d = math.hypot(pts[i][0] - x1, pts[i][1] - y1) if L < 1e-9 else abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / L
                if d > best: best, idx = d, i
            if best > tol: keep[idx] = True; stack += [(a, idx), (idx, b)]
        return [p for p, kk in zip(pts, keep) if kk]

    # Nur Teile, die in den Kartenausschnitt (mit Rand) reichen
    m = 40
    inside = lambda pts: any(-m < x < w + m and -m < y < h + m for x, y in pts)
    fmt = lambda pts: 'L'.join(f'{x:.1f},{y:.1f}' for x, y in pts)

    def unwrap(pts):
        """Ringe über die Datumsgrenze (Russland, Fidschi, Antarktis): Punkte jenseits der Grenze um 360° verschieben,
        damit keine Linie quer über die Karte läuft. Was rechts hinausragt, schneidet die Karte ab."""
        span = 360 * k * s
        if not any(abs(b[0] - a[0]) > span / 2 for a, b in zip(pts, pts[1:])): return pts
        out = [pts[0]]
        for x, y in pts[1:]:
            px = out[-1][0]
            while x - px > span / 2: x -= span
            while px - x > span / 2: x += span
            out.append((x, y))
        # So verschieben, dass möglichst viele Punkte im Kartenausschnitt liegen
        best = max((sum(1 for x, _ in out if 0 <= x + sh <= w) , sh) for sh in (0, span, -span))[1]
        return [(x + best, y) for x, y in out]

    def ring(arcs, idxs):
        pts = []
        for i in idxs:
            a = arcs[i] if i >= 0 else arcs[~i][::-1]
            pts.extend(a if not pts else a[1:])
        return pts

    def land_path(topo, obj):
        arcs = decode(topo); d = []
        for g in topo['objects'][obj]['geometries']:
            polys = g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']] if g['type'] == 'Polygon' else []
            for poly in polys:
                for r in poly:
                    p = unwrap(ring(arcs, r))
                    if not inside(p): continue
                    p = simplify(p)
                    # Kleine Inseln weglassen, die man ohnehin nicht sieht
                    xs, ys = [q[0] for q in p], [q[1] for q in p]
                    if len(p) < 4 or (max(xs) - min(xs)) * (max(ys) - min(ys)) < 0.6: continue
                    d.append('M' + fmt(p) + 'Z')
        return ''.join(d)

    def borders(topo, obj):
        """Grenzen zwischen zwei Ländern: Bögen, die zu zwei Geometrien gehören"""
        arcs = decode(topo); use = {}
        for gi, g in enumerate(topo['objects'][obj]['geometries']):
            polys = g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']] if g['type'] == 'Polygon' else []
            for poly in polys:
                for r in poly:
                    for i in r: use.setdefault(i if i >= 0 else ~i, set()).add(gi)
        d = []
        for i, gs in use.items():
            if len(gs) < 2: continue
            span = 360 * k * s; parts = [[arcs[i][0]]]
            for a_, b_ in zip(arcs[i], arcs[i][1:]):
                if abs(b_[0] - a_[0]) > span / 2: parts.append([])
                parts[-1].append(b_)
            for p in parts:
                if len(p) < 2 or not inside(p): continue
                p = simplify(p)
                if len(p) >= 2: d.append('M' + fmt(p))
        return ''.join(d)

    land_topo = json.load(open(os.path.join(src_dir, f'land-{res}.json')))
    ctry_topo = json.load(open(os.path.join(src_dir, f'countries-{res}.json')))
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" data-w="{w}" data-h="{h}">'
           f'<!-- Quelle: Natural Earth (gemeinfrei), world-atlas -->'
           f'<path class="ch-land" d="{land_path(land_topo, "land")}"/>'
           f'<path class="ch-kantone" d="{borders(ctry_topo, "countries")}"/></svg>\n')
    dst = os.path.join(dst_dir, name + '.svg')
    open(dst, 'w').write(svg)
    print(dst, len(svg), 'Bytes', w, 'x', h, 'k', round(k, 6), 's', round(s, 6))

if __name__ == '__main__':
    for name, cfg in MAPS.items():
        build(sys.argv[1], sys.argv[2], name, *cfg)
