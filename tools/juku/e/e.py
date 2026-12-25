#!/usr/bin/env python3
"""塾のホームページの体験版で使う「代わりの絵」を作る（建物と看板を描くのは tatemono.py）。

  FONT_DIR=<書体のフォルダ> python3 tools/juku/e/e.py              … 写真・ロゴ・商品券
  FONT_DIR=<書体のフォルダ> python3 tools/juku/e/e.py <PNG のフォルダ>  … tatemono.py の絵（hiru・yuu・yoru・soto・kanban の .png）も入れる

本番の写真（人・屋号・建物・教室）は使わない。元にするのは moto/ のフリー素材（ぱくたそ）と、
架空校「そら塾」・架空の店「パン工房ひだまり」の字だけ。
書体は Google Fonts の Zen Maru Gothic・Zen Kaku Gothic New（どちらも SIL Open Font License）。
"""
import math
import os
import sys
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
MOTO = HERE / 'moto'
SAKI = HERE.parent / 'overlay/public/demo/sora'
FONT = Path(os.environ['FONT_DIR'])
MARU, KAKU = FONT / 'ZenMaruGothic-Black.ttf', FONT / 'ZenKakuGothicNew-Bold.ttf'
AKA = '#C30E23'


def shashin():
    """フリー素材を、本番の写真と同じ縦横の比に切る（人の顔や体には手を加えない）"""
    def kiru(moto, saki, ratio, x=.5, y=.5):
        im = Image.open(MOTO / moto).convert('RGB')
        w, h = im.size
        cw, ch = (round(h * ratio), h) if w / h > ratio else (w, round(w / ratio))
        l, t = round((w - cw) * x), round((h - ch) * y)
        im.crop((l, t, l + cw, t + ch)).save(SAKI / saki, quality=84, method=6)
    kiru('teacher.jpg', 'teacher.webp', 1, x=0)
    kiru('3shot.jpg', '3shot.webp', 1000 / 667)
    kiru('hero_bg.jpg', 'kyoshitsu.webp', 1.5)
    kiru('story.jpg', 'iriguchi.webp', 1.5)


def moji(font, text, tsume=1.0):
    """字の輪郭を 1 本のパスにする。返り値＝(描く関数, 左右上下)。描く関数は (大きさ, 左, 基線) を取る"""
    f = TTFont(font)
    gs, cm, upm = f.getGlyphSet(), f.getBestCmap(), f['head'].unitsPerEm
    ichi, x = [], 0
    for ch in text:
        g = gs[cm[ord(ch)]]
        ichi.append((g, x))
        x += g.width * tsume
    bp = BoundsPen(gs)
    for g, gx in ichi:
        g.draw(TransformPen(bp, (1, 0, 0, 1, gx, 0)))
    x0, y0, x1, y1 = (v / upm for v in bp.bounds)

    def kaku(size, left, base):
        sp = SVGPathPen(gs, ntos=lambda v: f'{v:.2f}'.rstrip('0').rstrip('.'))
        k = size / upm
        for g, gx in ichi:
            g.draw(TransformPen(sp, (k, 0, 0, -k, left + (gx / upm - x0) * size, base)))
        return sp.getCommands()
    return kaku, (x0, y0, x1, y1)


def rogo():
    """朝日のロゴ（赤い半円に白い字）と、下に置く赤い字。寸法は sora.css の置き方に合わせる（266.35 × 133.18／27.5）"""
    W, H = 266.35, 133.18
    r = W / 2
    kaku, (x0, y0, x1, y1) = moji(MARU, 'そら塾', .98)
    size = 196 / (x1 - x0)
    d = kaku(size, (W - 196) / 2, H - 15 + y0 * size)
    han = f'M{r} 0C{r * .4555:.2f} 0 1.55 58.08 .03 130.31 0 131.88 1.29 133.17 2.87 133.17H{W - 2.87:.2f}C{W - 1.29:.2f} 133.17 {W:.2f} 131.88 {W - .03:.2f} 130.31 {W - 1.55:.2f} 58.08 {W - r * .4555:.2f} 0 {r} 0Z'
    (SAKI / 'hi.svg').write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}"><path fill="{AKA}" d="{han}"/><path fill="#fff" d="{d}"/></svg>\n')
    H2 = 27.5
    kaku, (x0, y0, x1, y1) = moji(MARU, 'パン工房ひだまり本校', 1.0)
    size = min(W / (x1 - x0), 24 / (y1 - y0))
    haba = (x1 - x0) * size
    d = kaku(size, (W - haba) / 2, H2 / 2 + (y1 + y0) / 2 * size)
    (SAKI / 'honko.svg').write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H2}"><path fill="{AKA}" d="{d}"/></svg>\n')


def shohinken():
    """架空の店の商品券（券面に「見本」と入れる）"""
    K = 3                                  # 大きく描いて縮める
    W, H = 1120, 678
    im = Image.new('RGB', (W * K, H * K), '#f6ecd6')
    d = ImageDraw.Draw(im)
    p = lambda *v: [round(x * K) for x in v]
    F = lambda f, s: ImageFont.truetype(str(f), round(s * K))
    cha, midori = '#4a3326', '#3f6a58'
    # 上の日よけ
    n = 20
    for i in range(n):
        a, b = W * i / n, W * (i + 1) / n
        iro = midori if i % 2 == 0 else '#fffaf0'
        d.rectangle(p(a, 0, b, 78), fill=iro)
        d.pieslice(p(a, 50, b, 106), 0, 180, fill=iro)
    d.rounded_rectangle(p(28, 132, W - 28, H - 28), radius=22 * K, outline=cha, width=4 * K)
    # 朝日（店の印）
    cx, cy, r = 236, 452, 104
    for i in range(9):
        t = math.pi + math.pi * (i + .5) / 9
        d.line(p(cx + (r + 18) * math.cos(t), cy + (r + 18) * math.sin(t), cx + (r + 44) * math.cos(t), cy + (r + 44) * math.sin(t)), fill='#e08a2e', width=11 * K)
    d.pieslice(p(cx - r, cy - r, cx + r, cy + r), 180, 360, fill='#e08a2e')
    d.line(p(cx - r - 46, cy + 8, cx + r + 46, cy + 8), fill=cha, width=9 * K)
    d.text(p(cx, cy + 58), 'パン工房', font=F(KAKU, 34), fill=cha, anchor='mm')
    d.text(p(cx, cy + 112), 'ひだまり', font=F(MARU, 54), fill=cha, anchor='mm')
    # 券の字
    d.text(p(742, 232), '商品券', font=F(MARU, 92), fill=cha, anchor='mm')
    d.text(p(716, 414), '1,000', font=F(MARU, 196), fill=AKA, anchor='mm')
    d.text(p(1010, 452), '円', font=F(MARU, 84), fill=AKA, anchor='mm')
    d.line(p(470, 540, 1040, 540), fill='#c9b48f', width=3 * K)
    d.text(p(755, 586), 'そら塾の塾生のみなさんへ', font=F(KAKU, 34), fill=cha, anchor='mm')
    # 見本の印
    s = Image.new('RGBA', (300 * K, 130 * K), (0, 0, 0, 0))
    ds = ImageDraw.Draw(s)
    ds.rounded_rectangle(p(6, 6, 294, 124), radius=14 * K, outline=(195, 14, 35, 150), width=7 * K)
    ds.text(p(150, 64), '見本', font=F(KAKU, 84), fill=(195, 14, 35, 150), anchor='mm')
    s = s.resize((228 * K, 99 * K), Image.LANCZOS).rotate(8, expand=True, resample=Image.BICUBIC)
    im.paste(s, (round(58 * K), round(150 * K)), s)
    im.resize((W, H), Image.LANCZOS).save(SAKI / 'shohinken.webp', quality=88, method=6)


def tatemono(png):
    """tatemono.py で描いた PNG を webp にする。最初の画面の 3 枚は空の所が透けたまま、外観はフリー素材の空を敷く"""
    for t, haba in (('hiru', 1640), ('yuu', 1640), ('yoru', 2000)):
        im = Image.open(png / f'{t}.png').convert('RGBA')
        im.resize((haba, round(haba * im.height / im.width)), Image.LANCZOS).save(SAKI / f'{t}.webp', quality=80, alpha_quality=90, method=6)
    im, sora = Image.open(png / 'soto.png').convert('RGBA'), Image.open(MOTO / 'sky.jpg').convert('RGB')
    k = max(im.width / sora.width, im.height / sora.height)
    ue = sora.resize((round(sora.width * k), round(sora.height * k)), Image.LANCZOS).crop((0, 0, *im.size)).convert('RGBA')
    ue.alpha_composite(im)
    ue.convert('RGB').save(SAKI / 'soto.webp', quality=82, method=6)
    Image.open(png / 'kanban.png').convert('RGB').save(SAKI / 'kanban.webp', quality=82, method=6)


if __name__ == '__main__':
    SAKI.mkdir(parents=True, exist_ok=True)
    shashin()
    rogo()
    shohinken()
    if len(sys.argv) > 1:
        tatemono(Path(sys.argv[1]))
    for f in sorted(SAKI.iterdir()):
        print(f'{f.stat().st_size:>8,}  {f.name}')
