#!/usr/bin/env python3
"""見出しの書体（本番が使う字だけに絞った woff2）に、体験版だけで使う字を足す。

  FONT_DIR=<書体のフォルダ> python3 tools/juku/e/shotai.py <本番の _moji フォルダ> <700 に足す字> <900 に足す字>

本番の woff2 には、本番の文にある字しか入っていない。体験版は塾名・店名・人の名前が違うので、少しだけ足りない。
足さないと、その字だけ端末の別の書体になって、名前の途中で太さが変わる。
  700 … Zen Kaku Gothic New Bold の字をそのまま写す
  900 … Bold の輪郭を太らせて作る（Black の元の書体が手元に無いため）。太らせる量と大きさは、
        Bold と Black の両方にある字で、本物の Black との差が最も小さくなる値を毎回探して決める
書体の利用条件＝SIL Open Font License 1.1（絞る・字を足して自分の所に置くのは可）。
"""
import os
import sys
from pathlib import Path

from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from PIL import Image, ImageChops, ImageDraw

SAKI = Path(__file__).resolve().parent.parent / 'overlay/src/app/demo/_moji'


def rinkaku(font, ch):
    """字の輪郭＝[(点の並び, 線の上の点か)…]"""
    g = font['glyf'][font.getBestCmap()[ord(ch)]]
    co, ends, fl = g.getCoordinates(font['glyf'])
    out, a = [], 0
    for e in ends:
        out.append(([(float(x), float(y)) for x, y in co[a:e + 1]], [f & 1 for f in fl[a:e + 1]]))
        a = e + 1
    return out


def futoraseru(cs, sx, sy):
    """輪郭を外へ sx/2・sy/2 ずつ押し出す（FreeType の FT_Outline_EmboldenXY と同じ考え。TrueType の向き）"""
    out = []
    for pts, on in cs:
        q = [p for i, p in enumerate(pts) if p != pts[i - 1]]
        fl = [f for i, f in enumerate(on) if pts[i] != pts[i - 1]]
        n, r = len(q), []
        for i in range(n):
            (px, py), (x, y), (nx, ny) = q[i - 1], q[i], q[(i + 1) % n]
            ax, ay, bx, by = x - px, y - py, nx - x, ny - y
            la, lb = (ax * ax + ay * ay) ** .5, (bx * bx + by * by) ** .5
            ax, ay, bx, by = ax / la, ay / la, bx / lb, by / lb
            d = ax * bx + ay * by + 1
            if d < .0625:
                r.append((x, y))
                continue
            u, v, k, m = -(ay + by), ax + bx, -(bx * ay - by * ax), min(la, lb)
            r.append((x + u * (sx / 2 / d if sx / 2 * k <= m * d else m / k), y + v * (sy / 2 / d if sy / 2 * k <= m * d else m / k)))
        out.append((r, fl))
    return out


def hako(cs):
    xs, ys = [x for p, _ in cs for x, _ in p], [y for p, _ in cs for _, y in p]
    return min(xs), min(ys), max(xs), max(ys)


def awaseru(cs, b):
    """輪郭を、外の箱 b にぴったり入れる"""
    x0, y0, x1, y1 = hako(cs)
    kx, ky = (b[2] - b[0]) / (x1 - x0), (b[3] - b[1]) / (y1 - y0)
    return [([(b[0] + (x - x0) * kx, b[1] + (y - y0) * ky) for x, y in p], f) for p, f in cs]


def nuru(cs, K=.4):
    """輪郭を塗った絵（1em＝400px）"""
    S = round(1200 * K)
    tasu, hiku = Image.new('L', (S, S)), Image.new('L', (S, S))
    for pts, on in cs:
        n, poly = len(pts), []
        P = []
        for i in range(n):                          # 続く 2 つの制御点の間に、線の上の点を補う
            P.append((pts[i], on[i]))
            if not on[i] and not on[(i + 1) % n]:
                a, b = pts[i], pts[(i + 1) % n]
                P.append((((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), 1))
        s = next(i for i, p in enumerate(P) if p[1])
        P = P[s:] + P[:s + 1]
        i = 0
        while i < len(P) - 1:
            a = P[i][0]
            if P[i + 1][1]:
                poly.append(a)
                i += 1
            else:
                c, b = P[i + 1][0], P[i + 2][0]
                poly += [((1 - t) ** 2 * a[0] + 2 * t * (1 - t) * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * c[1] + t * t * b[1]) for t in (0, .2, .4, .6, .8)]
                i += 2
        menseki = sum(poly[j - 1][0] * poly[j][1] - poly[j][0] * poly[j - 1][1] for j in range(len(poly)))
        im = Image.new('L', (S, S))
        ImageDraw.Draw(im).polygon([((x + 100) * K, S - (y + 200) * K) for x, y in poly], fill=85)
        if menseki < 0:
            tasu = ImageChops.add(tasu, im)
        else:
            hiku = ImageChops.add(hiku, im)
    return ImageChops.subtract(tasu, hiku).point(lambda v: 255 if v > 40 else 0)


def kazu(im):
    return im.histogram()[255]


def main():
    moto, ji700, ji900 = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
    bold = TTFont(Path(os.environ['FONT_DIR']) / 'ZenKakuGothicNew-Bold.ttf')
    w7, w9 = TTFont(moto / 'zen-700.woff2'), TTFont(moto / 'zen-900.woff2')
    kyotsu = [chr(c) for c in w9.getBestCmap() if 0x4e00 <= c <= 0x9fff and c in bold.getBestCmap()]

    def tasu(font, ch, cs):
        """字を 1 つ足す（送り幅と縦の値は、同じ全角の漢字から写す）"""
        nm, mihon = f'uni{ord(ch):04X}', font.getBestCmap()[ord(kyotsu[0])]
        pen = TTGlyphPen(None)
        for pts, on in cs:
            p = [((round(x), round(y)), f) for (x, y), f in zip(pts, on)]
            s = next(i for i, v in enumerate(p) if v[1])
            p = p[s:] + p[:s]
            pen.moveTo(p[0][0])
            kari = []
            for q, f in p[1:]:
                if f:
                    pen.qCurveTo(*kari, q) if kari else pen.lineTo(q)
                    kari = []
                else:
                    kari.append(q)
            if kari:
                pen.qCurveTo(*kari, p[0][0])
            pen.closePath()
        g = pen.glyph()
        font.setGlyphOrder(font.getGlyphOrder() + [nm])
        font['glyf'][nm] = g
        g.recalcBounds(font['glyf'])
        font['hmtx'][nm] = (font['hmtx'][mihon][0], g.xMin)
        font['vmtx'][nm] = (font['vmtx'][mihon][0], round(880 - g.yMax))
        for t in font['cmap'].tables:
            if t.isUnicode():
                t.cmap[ord(ch)] = nm

    # 900 の太らせ方を探す。画数と込み具合の近い字ほど参考になるので、足す字ごとに、塗りの割合が近い 24 字で決める
    nuri = {ch: kazu(nuru(rinkaku(bold, ch))) for ch in kyotsu}
    for ch in ji900:
        cs = rinkaku(bold, ch)
        n0, b0 = kazu(nuru(cs)), hako(cs)
        tikai = sorted(kyotsu, key=lambda k: abs(nuri[k] - n0))[:24]
        honmono = {k: (rinkaku(bold, k), rinkaku(w9, k)) for k in tikai}
        zure = [[hako(b)[i] - hako(a)[i] for a, b in honmono.values()] for i in range(4)]
        zure = [sorted(z)[len(z) // 2] for z in zure]
        e9 = {k: nuru(b) for k, (_, b) in honmono.items()}

        def sa(sx, sy):
            t = 0
            for k, (a, b) in honmono.items():
                t += kazu(ImageChops.difference(nuru(awaseru(futoraseru(a, sx, sy), hako(b))), e9[k])) / kazu(e9[k])
            return t / len(honmono)
        best = min(((sa(sx, sy), sx, sy) for sx in (30, 45, 60, 75) for sy in (15, 25, 35, 45)))
        best = min([best] + [(sa(sx, sy), sx, sy) for sx in (best[1] - 7, best[1], best[1] + 7) for sy in (best[2] - 5, best[2], best[2] + 5)])
        moto_sa = sum(kazu(ImageChops.difference(nuru(awaseru(a, hako(b))), e9[k])) / kazu(e9[k]) for k, (a, b) in honmono.items()) / len(honmono)
        tasu(w9, ch, awaseru(futoraseru(cs, best[1], best[2]), [b + z for b, z in zip(b0, zure)]))
        print(f'{ch}：横 {best[1]}・縦 {best[2]} だけ太らせる。近い 24 字での、本物の 900 との差＝平均 {best[0] * 100:.1f}%（太らせない時 {moto_sa * 100:.1f}%）')
    for ch in ji700:
        tasu(w7, ch, rinkaku(bold, ch))
    SAKI.mkdir(parents=True, exist_ok=True)
    for f, w in ((w7, 700), (w9, 900)):
        f.flavor = 'woff2'
        f.save(SAKI / f'zen-{w}.woff2')
        print(f'zen-{w}.woff2 … {len(f.getBestCmap())} 字・{(SAKI / f"zen-{w}.woff2").stat().st_size:,} バイト')
    # この書体で組める字の一覧。本番の字が増えたのに作り直していない時、hp.mjs がこれを見て止める
    (SAKI / 'mihon.txt').write_text(''.join(sorted(chr(c) for c in w9.getBestCmap().keys() & w7.getBestCmap().keys())) + '\n', encoding='utf8')


if __name__ == '__main__':
    main()
