# 見出しの書体（Zen 角ゴシック New Bold・SIL OFL）を、使っている字だけに絞って assets/midashi.woff に書き出す。
#   python3 tools/midashi-font.py <元の ttf のパス>
# 見出し（h1〜h4・.who・.num・.midashi）に新しい字を足したら、もう一度流す（無い字は端末の書体で出るだけで、崩れはしない）。
import re, sys, pathlib
from fontTools import subset
from fontTools.ttLib import TTFont
R = pathlib.Path(__file__).resolve().parent.parent
chars = set('0123456789,.%／・、。「」（）｜〜ー ')
for p in ('index.html', 'shiriai/index.html', 'taiken/index.html', 'shikumi/index.html'):
    t = (R / p).read_text(encoding='utf-8')
    for m in re.finditer(r'<(h[1-4])\b.*?</\1>|<(\w+) class="[^"]*\b(?:who|num|midashi|t)\b[^"]*">.*?</\2>', t, re.S):
        chars |= set(re.sub(r'<[^>]+>', '', m.group(0)))
f = TTFont(sys.argv[1])
o = subset.Options(); o.layout_features = ['palt', 'kern', 'halt']; o.hinting = False
s = subset.Subsetter(o); s.populate(text=''.join(chars)); s.subset(f)
f.flavor = 'woff'; f.save(R / 'assets/midashi.woff')
print(len(chars), '字', (R / 'assets/midashi.woff').stat().st_size // 1024, 'KB')
