"""Baut das MOQUIZ-Logo (Variante 3 aus der ersten Runde) als SVG mit Pfaden statt Schrift.
Aufbau wie im Entwurf: gelbes Etikett (Pille), um -4 Grad gekippt, darin MOQUIZ in Fredoka Bold,
jeder Buchstabe leicht gedreht und versetzt."""
import math, os, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fredoka-700.woff2')  # Fredoka Bold, SIL Open Font License
YELLOW, INK = '#ffd426', '#111111'
EM = 100.0                      # 1 em = 100 SVG-Einheiten
ROT = [-6, 4, -3, 6, -5, 3]     # Grad pro Buchstabe
DY = [.02, -.05, .04, -.03, .05, -.02]  # em
GAP = .02                       # em zwischen Buchstaben
PAD_T, PAD_X, PAD_B = .20, .42, .24
TILT = -4

f = TTFont(FONT); gs = f.getGlyphSet(); cmap = f.getBestCmap(); upem = f['head'].unitsPerEm
asc, desc = f['OS/2'].sTypoAscender / upem, -f['OS/2'].sTypoDescender / upem
base = (1 - (asc + desc)) / 2 + asc   # Grundlinie ab Oberkante der Zeile (line-height 1)
s = EM / upem

def glyph_path(ch):
    g = cmap[ord(ch)]; pen = SVGPathPen(gs, ntos=lambda v: ('%.2f' % v).rstrip('0').rstrip('.'))
    # Fonteinheiten -> SVG: skalieren, y spiegeln, Grundlinie auf base setzen
    gs[g].draw(TransformPen(pen, (s, 0, 0, -s, 0, base * EM)))
    return pen.getCommands(), gs[g].width * s

def build(text='MOQUIZ', label=True, tilt=TILT):
    letters = []; x = PAD_X * EM
    for i, ch in enumerate(text):
        d, adv = glyph_path(ch)
        cx, cy = x + adv / 2, (PAD_T + .5) * EM
        tr = f'translate({cx:.2f} {cy + DY[i] * EM:.2f}) rotate({ROT[i]}) translate({-adv / 2:.2f} {-.5 * EM:.2f})'
        letters.append(f'<path transform="{tr}" d="{d}"/>')
        x += adv + (GAP * EM if i < len(text) - 1 else 0)
    W, H = x + PAD_X * EM, (PAD_T + 1 + PAD_B) * EM
    cx, cy = W / 2, H / 2
    # Rahmen des gekippten Etiketts
    a = math.radians(tilt); co, si = math.cos(a), math.sin(a)
    pts = [(px - cx, py - cy) for px, py in [(0, 0), (W, 0), (W, H), (0, H)]]
    rx = [cx + px * co - py * si for px, py in pts]; ry = [cy + px * si + py * co for px, py in pts]
    pad = 2
    vb = (min(rx) - pad, min(ry) - pad, max(rx) - min(rx) + 2 * pad, max(ry) - min(ry) + 2 * pad)
    body = (f'<rect width="{W:.2f}" height="{H:.2f}" rx="{H / 2:.2f}" fill="{YELLOW}"/>' if label else '') + f'<g fill="{INK}">' + ''.join(letters) + '</g>'
    return vb, f'<g transform="rotate({tilt} {cx:.2f} {cy:.2f})">{body}</g>'

if __name__ == '__main__':
    vb, g = build()
    w, h = vb[2], vb[3]
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb[0]:.2f} {vb[1]:.2f} {w:.2f} {h:.2f}" width="{w:.0f}" height="{h:.0f}" role="img" aria-label="MOQUIZ">'
           f'<title>MOQUIZ</title>{g}</svg>\n')
    open(sys.argv[1], 'w').write(svg)
    print('viewBox', ['%.1f' % v for v in vb], 'Seitenverhältnis %.3f' % (w / h))
