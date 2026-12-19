"""Baut umrisse/<iso3>.svg (Umriss jedes Landes) und umrisse/laender.json (Suchliste mit deutschen Namen).

Quellen:
  Grenzen: Natural Earth 1:50 Mio. (gemeinfrei), aufbereitet im npm-Paket «world-atlas» 2.0.2 (ISC)
  Deutsche Namen: npm-Paket «i18n-iso-countries» 7 (MIT)

Aufruf:
  npm pack world-atlas@2 i18n-iso-countries@7 und entpacken
  python3 brand/quelle/build_outlines.py <world-atlas/package> <i18n-iso-countries/package> umrisse

Ein Land besteht oft aus vielen Teilen. Behalten wird das grösste Teil und alles, was nahe daran oder an
einem schon behaltenen Teil liegt (Inseln vor der Küste). Weit entfernte Gebiete wie Französisch-Guayana,
Hawaii oder die Kanaren fallen weg, damit der bekannte Umriss gross und erkennbar bleibt.
"""
import json, math, os, sys

SIZE = 600      # längere Seite in Bildpunkten
PAD = 16
TOL = 0.55      # Vereinfachung in Bildpunkten

# Gebiete ohne ISO-Nummer in Natural Earth
EXTRA = {'Kosovo': ('xkx', 'Kosovo'), 'N. Cyprus': None, 'Somaliland': None, 'Siachen Glacier': None}
# Nicht als eigenes Land anbieten (Antarktis, Teilgebiete)
SKIP = {'010', '260', '334', '239', '086', '574'}
# Gebräuchliche Namen statt Amtsnamen (der Amtsname bleibt als Alternative für die Suche)
NAMES = {'rus': 'Russland', 'syr': 'Syrien', 'tza': 'Tansania', 'cze': 'Tschechien', 'usa': 'USA', 'gbr': 'Grossbritannien',
         'brn': 'Brunei', 'pse': 'Palästina', 'cod': 'Demokratische Republik Kongo', 'cog': 'Republik Kongo', 'mda': 'Moldau'}


def main(wa, iso, out):
    topo = json.load(open(os.path.join(wa, 'countries-50m.json')))
    de = json.load(open(os.path.join(iso, 'langs', 'de.json')))['countries']
    codes = {num: (a2, a3) for a2, a3, num, _ in json.load(open(os.path.join(iso, 'codes.json')))}
    sx, sy = topo['transform']['scale']; tx, ty = topo['transform']['translate']
    arcs = []
    for arc in topo['arcs']:
        x = y = 0; pts = []
        for dx, dy in arc:
            x += dx; y += dy; pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)

    def ring(idxs):
        pts = []
        for i in idxs:
            a = arcs[i] if i >= 0 else arcs[~i][::-1]
            pts.extend(a if not pts else a[1:])
        return pts

    os.makedirs(out, exist_ok=True)
    index = []
    for g in topo['objects']['countries']['geometries']:
        num, en = g.get('id'), g['properties']['name']
        if num in SKIP: continue
        if num and num in codes:
            a2, a3 = codes[num]
            name = de.get(a2)
            if isinstance(name, list): alts, name = name[1:], name[0]
            else: alts = []
            if not name: continue
        elif en in EXTRA and EXTRA[en]:
            a3, name = EXTRA[en]; alts = []
        else:
            continue
        if a3.lower() in NAMES and NAMES[a3.lower()] != name: alts = [name] + [a for a in alts if a != NAMES[a3.lower()]]; name = NAMES[a3.lower()]
        name = name.replace('ß', 'ss'); alts = [a.replace('ß', 'ss') for a in alts]
        alts = [a for i, a in enumerate(alts) if a != name and a not in alts[:i]]
        polys = g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']] if g['type'] == 'Polygon' else []
        if not polys: continue
        parts = [[ring(r) for r in poly] for poly in polys]

        def area_km(p):
            s = 0
            for (x1, y1), (x2, y2) in zip(p, p[1:] + p[:1]): s += x1 * y2 - x2 * y1
            lat = sum(y for _, y in p) / len(p)
            return abs(s) / 2 * 111 * 111 * math.cos(math.radians(lat))

        main = max(range(len(parts)), key=lambda i: area_km(parts[i][0]))
        ref = sum(x for x, _ in parts[main][0]) / len(parts[main][0])
        # Über die Datumsgrenze: Längen in die Nähe des Hauptteils holen
        def unwrap(p):
            return [(x + 360 if x - ref < -180 else x - 360 if x - ref > 180 else x, y) for x, y in p]
        parts = [[unwrap(r) for r in poly] for poly in parts]
        bbox = lambda p: (min(x for x, _ in p), min(y for _, y in p), max(x for x, _ in p), max(y for _, y in p))
        boxes = [bbox(poly[0]) for poly in parts]
        mb = boxes[main]
        limit = max(2.5, 0.08 * math.hypot(mb[2] - mb[0], mb[3] - mb[1]))
        def gap(a, b):
            dx = max(0, max(a[0], b[0]) - min(a[2], b[2])); dy = max(0, max(a[1], b[1]) - min(a[3], b[3]))
            return math.hypot(dx * math.cos(math.radians((a[1] + a[3]) / 2)), dy)
        keep = {main}; grew = True
        while grew:
            grew = False
            for i in range(len(parts)):
                if i not in keep and any(gap(boxes[i], boxes[k]) <= limit for k in keep):
                    keep.add(i); grew = True
        kept = [parts[i] for i in sorted(keep)]
        xs = [x for poly in kept for x, _ in poly[0]]; ys = [y for poly in kept for _, y in poly[0]]
        x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
        k = math.cos(math.radians((y0 + y1) / 2))
        w, h = (x1 - x0) * k, (y1 - y0)
        s = (SIZE - 2 * PAD) / max(w, h, 1e-9)
        W, H = round(w * s + 2 * PAD), round(h * s + 2 * PAD)
        proj = lambda p: [((x - x0) * k * s + PAD, (y1 - y) * s + PAD) for x, y in p]

        def simplify(pts):
            if len(pts) < 4: return pts
            keepf = [False] * len(pts); keepf[0] = keepf[-1] = True; st = [(0, len(pts) - 1)]
            while st:
                a, b = st.pop(); (ax, ay), (bx, by) = pts[a], pts[b]; dx, dy = bx - ax, by - ay; L = math.hypot(dx, dy)
                best, idx = -1, -1
                for i in range(a + 1, b):
                    d = math.hypot(pts[i][0] - ax, pts[i][1] - ay) if L < 1e-9 else abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L
                    if d > best: best, idx = d, i
                if best > TOL: keepf[idx] = True; st += [(a, idx), (idx, b)]
            return [p for p, f in zip(pts, keepf) if f]

        d = []
        for poly in kept:
            for r in poly:
                p = simplify(proj(r))
                if len(p) < 3: continue
                xs2, ys2 = [q[0] for q in p], [q[1] for q in p]
                if (max(xs2) - min(xs2)) < 1.2 and (max(ys2) - min(ys2)) < 1.2: continue   # unsichtbar klein
                d.append('M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in p) + 'Z')
        if not d: continue
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">'
               f'<!-- Umriss: Natural Earth (gemeinfrei) --><path fill="#111111" fill-rule="evenodd" d="{"".join(d)}"/></svg>\n')
        code = a3.lower()
        # Doppelte Nummer (z.B. Australien und ein Nebengebiet): das grössere Bild gewinnt
        prev = next((e for e in index if e['c'] == code), None)
        if prev and prev['_len'] >= len(svg): continue
        if prev: index.remove(prev)
        open(os.path.join(out, code + '.svg'), 'w').write(svg)
        index.append({'c': code, 'n': name, **({'a': alts} if alts else {}), '_len': len(svg)})
    for e in index: e.pop('_len')
    index.sort(key=lambda e: e['n'].translate(str.maketrans('ÄÖÜÅäöü', 'AOUAaou')))
    json.dump(index, open(os.path.join(out, 'laender.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(index), 'Länder')


if __name__ == '__main__':
    main(*sys.argv[1:4])
