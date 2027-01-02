# 見出しの書体（Zen 角ゴシック New Bold・SIL OFL）を、使っている字だけに絞って assets/midashi.woff に書き出す。
#   python3 tools/midashi-font.py <元の ttf のパス>
#   python3 tools/midashi-font.py --miru   … 今の書体に無い字を出すだけ（絵文字は、元の書体にも無いので数えない）
# 見出し（h1〜h4・.who・.num・.midashi）に新しい字を足したら、もう一度流す（無い字は端末の書体で出るだけで、崩れはしない）。
import re, sys, pathlib
from fontTools import subset
from fontTools.ttLib import TTFont
R = pathlib.Path(__file__).resolve().parent.parent
chars = set('0123456789,.%／・、。「」（）｜〜ー ')
for p in ('index.html', 'shiriai/index.html', 'taiken/index.html', 'shikumi/index.html'):
    t = (R / p).read_text(encoding='utf-8')
    for m in re.finditer(r'<(h[1-4])\b.*?</\1>|<(\w+)\b[^>]*\sclass="[^"]*\b(?:who|num|midashi|t)\b[^"]*"[^>]*>.*?</\2>', t, re.S):
        chars |= set(re.sub(r'<[^>]+>', '', m.group(0)))
if sys.argv[1] == '--miru':   # 書き出さずに、今の書体に無い字だけを出す
    nai = sorted(c for c in chars if c.strip() and ord(c) < 0x1F000 and c not in '⚠\ufe0f' and ord(c) not in TTFont(R / 'assets/midashi.woff').getBestCmap())
    print(len(chars), '字のうち、無い字：', ''.join(nai) or 'なし'); sys.exit(1 if nai else 0)
f = TTFont(sys.argv[1])
o = subset.Options(); o.layout_features = ['palt', 'kern', 'halt']; o.hinting = False
s = subset.Subsetter(o); s.populate(text=''.join(chars)); s.subset(f)
f.flavor = 'woff'; f.save(R / 'assets/midashi.woff')
print(len(chars), '字', (R / 'assets/midashi.woff').stat().st_size // 1024, 'KB')
