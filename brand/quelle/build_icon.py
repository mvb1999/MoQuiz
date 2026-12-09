"""Favicon und App-Icon: gelbe Fläche, darin tanzende Buchstaben aus dem Logo (Fredoka Bold, Pfade)."""
import sys
from build_logo import glyph_path, ROT, DY, EM, INK, YELLOW

def icon(text, size=100, rx=22, full=False, scale=None):
    parts = []; advs = []
    for ch in text:
        d, adv = glyph_path(ch); parts.append(d); advs.append(adv)
    gap = 2.0; total = sum(advs) + gap * (len(text) - 1)
    sc = scale or (0.74 * size / max(total, EM * .74))
    x = (size - total * sc) / 2; out = []
    for i, (d, adv) in enumerate(zip(parts, advs)):
        cx = x + adv * sc / 2; cy = size / 2 + 2
        out.append(f'<path transform="translate({cx:.2f} {cy + DY[i] * EM * sc:.2f}) rotate({ROT[i]}) scale({sc:.4f}) translate({-adv / 2:.2f} {-.5 * EM:.2f})" d="{d}"/>')
        x += (adv + gap) * sc
    bg = f'<rect width="{size}" height="{size}" fill="{YELLOW}"/>' if full else f'<rect width="{size}" height="{size}" rx="{rx}" fill="{YELLOW}"/>'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}" role="img" aria-label="MOQUIZ"><title>MOQUIZ</title>'
            f'{bg}<g fill="{INK}">{"".join(out)}</g></svg>\n')

if __name__ == '__main__':
    open('icon-m.svg', 'w').write(icon('M'))
    open('icon-mq.svg', 'w').write(icon('MQ'))
