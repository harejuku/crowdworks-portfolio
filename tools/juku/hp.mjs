/* ------------------------------------------------------------------
   塾のホームページ（架空校「そら塾」）だけの後始末。build-juku.mjs から 2 回呼ばれる。

     naosu(WORK, BASE)            … 書き出す前。実名の置き換え（③-2）が済んだ後のソースを直す
     tashikameru(OUT, BASE, 本物) … 書き出した後。絵の欠けと、本物の声・経歴の残りを確かめる

   目印が 1 つでも見つからなければ、そこで止まる（本番の形が変わったのに黙って素通りすると、
   絵が欠けたり、本物のご家庭の文がそのまま公開されたりするため）。
   ここに書く語は、置き換えた後の架空の名前だけ（このファイルも公開される）。

   2027-01-02：この架空の塾は、いつも「入塾を受付中」にする（本番の募集状況とは関係なく）。
   見学する人が「仕事の受付が満席」と読み違えないようにするため。文は下の UKETSUKE。
   ------------------------------------------------------------------ */
import { readFileSync, readdirSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';

const tomaru = (msg) => { console.error(`× 塾HP：${msg}`); process.exit(1); };
const subete = (dir, re) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? subete(p, re) : re.test(f) ? [p] : [];
});

/** 1 か所だけにあるはずの目印を置き換える */
const kaeru = (src, from, to, nani) => {
  const n = typeof from === 'string' ? src.split(from).length - 1 : [...src.matchAll(new RegExp(from.source, 'g'))].length;
  if (n !== 1) tomaru(`「${nani}」が ${n} か所あります（1 か所のはず）。本番の形が変わっていないか見てください。`);
  return src.replace(from, () => to);
};
/** `export const 名前` の 1 文を切り取り、[残り, 切り取った文] を返す */
const kiru = (src, name) => {
  const ls = src.split('\n');
  const a = ls.findIndex((l) => new RegExp(`^export const ${name}\\b`).test(l));
  if (a < 0) tomaru(`_data.tsx に ${name} がありません（本物の声・経歴を見本の文に替えられません）。`);
  let b = a;
  if (!/;\s*$/.test(ls[a])) { b = ls.findIndex((l, i) => i > a && /^[}\]].*;\s*$/.test(l)); if (b < 0) tomaru(`${name} の終わりが見つかりません。`); }
  return [[...ls.slice(0, a), ...ls.slice(b + 1)].join('\n'), ls.slice(a, b + 1).join('\n')];
};

/* 体験版に載せる HP のページ。ここに無いページが本番に増えたら止める
   （前の版の記録・名刺から開くページなど、公開してよいか決めていない物が混ざらないように）。
   載せないページは sources.local.json の juku.dropExtra に足す。 */
const PAGES = ['line', 'mendan', 'privacy', 'taiken'];

/* 注釈。人物写真（ぱくたそ）をサンプルに使う時は「架空である注釈」が要る＝消さない */
const CHUI = `
            <p style={{ flexBasis: '100%', fontSize: 13, lineHeight: 1.8 }}>
              これはホームページ制作の<b>サンプル</b>です。塾名・店名・人物・経歴・利用者の声・所在地・電話番号はすべて架空で、実在の塾ではありません。
              人物と教室の写真はフリー素材サイト「ぱくたそ」（https://www.pakutaso.com）の素材、建物・看板・商品券の絵は自作です。
            </p>`;

/* 募集中の文。本番の「募集中」の欄は空のまま（出さない作り）なので、体験版だけの文をここで入れる */
const UKETSUKE = {
  nowLines: "['現在、入塾を受け付けています。', '学習相談と無料体験は、', '公式LINEからお申し込みください。']",
  todoLines: "['現在、入塾を受け付けています。', '学習相談と無料体験のお申し込みは、公式LINEからどうぞ。']",
  descriptionTail: "'現在、入塾を受け付けています。学習相談と無料体験のお申し込みは公式LINEから。'",
  lineLabel: "'LINEで学習相談・無料体験'",
};
/** 架空の塾が満席だと読める言い方。書き出した物に 1 つでも残っていたら止める（予約の枠ごとの「満席」は別の話なので当たらない） */
const MANSEKI = /現在は?満席|満席(?:です|のため|とのこと|中|・空き)|満員御礼|空き枠(?:待ち|が出|のご案内)|受け入れを(?:停止|再開)/;

export function naosu(WORK, BASE) {
  const HP = join(WORK, 'src/app/demo');
  if (!existsSync(join(HP, 'page.tsx'))) tomaru('src/app/demo/page.tsx がありません。');
  const shiranai = readdirSync(HP).filter((f) => existsSync(join(HP, f, 'page.tsx')) && !PAGES.includes(f));
  if (shiranai.length) tomaru(`知らないページがあります：${shiranai.join('・')}（載せるなら tools/juku/hp.mjs の PAGES、載せないなら sources.local.json の dropExtra へ）`);

  /* (1) 絵のパス。basePath が付くのは <Link> だけなので、img と CSS の url() には手で補う。
         (2) この塾では 1 階が「メロンパン」の店ではないので、HP の中だけ「パン」にそろえる。
             アプリの名前は、本番では英字なので前後が空いている。かなの名前になったら空きを詰める。 */
  for (const p of subete(HP, /\.(tsx?|css)$/)) {
    const mae = readFileSync(p, 'utf8');
    const ato = mae
      .split("'/demo/sora'").join(`'${BASE}/demo/sora'`)
      .split('src="/demo/').join(`src="${BASE}/demo/`)
      .split('url(/demo/').join(`url(${BASE}/demo/`)
      .split('メロンパン').join('パン')
      .split('まなびステップ ').join('まなびステップ');
    if (ato !== mae) writeFileSync(p, ato);
  }

  // (3) トップのページ
  const PG = join(HP, 'page.tsx');
  let pg = readFileSync(PG, 'utf8');
  const COPY = '&copy; 2026 Sora Juku. All rights reserved.</small>';
  pg = kaeru(pg, `${COPY}</footer>`, `${COPY}${CHUI}</footer>`, 'フッターの著作権の行');
  // 本物の取材の写真。代わりの絵は置かず、文だけにする
  pg = kaeru(pg, /\{t\.includes\([^)]*\) && <span className="nhk">.*?<\/span>\}/, '', '経歴の取材の写真');
  // 1 階の店の写真＝代わりは、机を囲む 3 人（顔は写っていない）。写っていない人の名前は書かない
  pg = kaeru(pg, /alt="[^"]*"( width=\{1000\} height=\{667\} loading="lazy" \/><figcaption><Bun t=\{)\[[^\]]*\]/, `alt="机を囲んで打ち合わせをしている3人" width={1000} height={667} loading="lazy" /><figcaption><Bun t={['塾と1階の店の', '打ち合わせ']`, '1 階の店の写真');
  writeFileSync(PG, pg);

  // (4) 文のデータ。本物のご家庭と店の声・塾長の経歴を切り取り、見本の文（overlay の _mihon.ts）につなぐ
  const DT = join(HP, '_data.tsx');
  if (!existsSync(join(HP, '_mihon.ts'))) tomaru('overlay/src/app/demo/_mihon.ts（見本の声と経歴）がありません。');
  let dt = readFileSync(DT, 'utf8');
  const honmono = [];
  const KAE = ['CAREER', 'HITORIME', 'IMA', 'KOE_CHU', 'KOE_MAE', 'VOICES'];
  for (const name of KAE) {
    const [nokori, kitta] = kiru(dt, name);
    dt = nokori;
    // 切り取った文の中の文字列（7 字以上）を、書き出した後の検査に使う
    for (const m of kitta.matchAll(/'((?:[^'\\]|\\.)*)'/g)) if (m[1].length >= 7) honmono.push(m[1]);
  }
  dt += `\nexport { ${KAE.join(', ')} } from './_mihon';\n`;
  // ホワイトボードの写真は代わりが無いので、場所ごと出さない（src が空なら出ない作り）
  dt = kaeru(dt, /open: \{ src: '[^']*'/, "open: { src: ''", 'ホワイトボードの写真');
  // 架空の名前で本物の地図を検索すると、同じ名前の実在の店が出るかもしれない
  dt = kaeru(dt, /export const MAP_URL = .*;/, "export const MAP_URL = 'https://example.com/map';", '地図のリンク');
  // 質問の題の折り目のうち、満席の質問の行（質問そのものは、下の (4b) で出なくなる）
  dt = kaeru(dt, /\n  \['満席とのことですが、'[^\n]*/, '', '満席の質問の折り目');
  writeFileSync(DT, dt);

  /* (4b) 募集状況を「受付中」にする。満席の文のまとまりは、使わなくても書き出した JS に残るので、丸ごと外す */
  const CT = join(HP, 'content.ts');
  let ct = readFileSync(CT, 'utf8');
  ct = kaeru(ct, "status: 'full' as EnrollmentStatus", "status: 'open' as EnrollmentStatus", '募集状況');
  ct = kaeru(ct, /\n  full: \{\n[\s\S]*?\n  \},\n  open: \{\n/, '\n  open: {\n', '満席の文のまとまり');
  for (const [k, v] of Object.entries(UKETSUKE)) ct = kaeru(ct, new RegExp(`\\n    ${k}: [^\\n]*,\\n`), `\n    ${k}: ${v},\n`, `募集中の文 ${k}`);
  writeFileSync(CT, ct);
  // 体験と面談の予約＝「閉じた画面」は出なくなる（予約の部品が出る。答えるのは demo/rpc.ts の list_trial_slots・book_trial）
  const TR = subete(join(WORK, 'src/utils'), /^trial\.ts$/);
  if (TR.length !== 1) tomaru(`体験と面談の文（trial.ts）が ${TR.length} 個あります（1 個のはず）。`);
  writeFileSync(TR[0], kaeru(readFileSync(TR[0], 'utf8'), /fullClosed: '[^']*'/, "fullClosed: ''", '閉じた画面の文'));
  // ほかの画面や見本の文にも出てくる言い回し（質問の題・見出しなど）は、検査の語から外す
  const nokori = subete(join(WORK, 'src'), /\.(tsx?|json|css)$/).map((p) => readFileSync(p, 'utf8')).join('\n');
  const kensa = [...new Set(honmono)].filter((k) => !nokori.includes(k));

  // 見出しの書体は、使う字だけに絞った物に、体験版だけの字（塾名・店名など）を足した物（overlay の _moji/）。
  // 本番の見出しに新しい字が増えたら、足し直すまで止める（その字だけ別の書体になるのを防ぐ）
  const moji = (f) => [...readFileSync(join(HP, '_moji', f), 'utf8')].filter((c) => c.trim());
  const aruJi = new Set(moji('mihon.txt'));
  const fueta = moji('moji.txt').filter((c) => !aruJi.has(c));
  if (fueta.length) tomaru(`本番の見出しに、体験版の書体に無い字があります：${fueta.join('')}（tools/juku/e/shotai.py を流し直してください）`);

  // (5) 個人情報のページ。体験版に無いページ（名刺から開くページ）の話は外す
  const PV = join(HP, 'privacy/page.tsx');
  let pv = readFileSync(PV, 'utf8');
  pv = kaeru(pv, /名刺から開くページ（[^）]*）だけ、[^。]*。/, '', '個人情報のページの、名刺の話');
  pv = kaeru(pv, '本ページ（/demo）', '本ページ', '個人情報のページの、パス');
  pv = kaeru(pv, '学習相談・空き枠待ちのご案内', '学習相談・無料体験のご案内', '個人情報のページの、空き枠待ち');
  writeFileSync(PV, pv);

  // (6) PC の「場所」の外観の絵。本番の写真に合わせた切り取り位置（右寄せ）のままだと、代わりの絵では壁の看板の頭の字が切れる
  const CS = join(HP, 'sora.css');
  writeFileSync(CS, kaeru(readFileSync(CS, 'utf8'), 'object-position: 78% 50%', 'object-position: 40% 50%', '「場所」の外観の絵の切り取り位置'));
  return kensa;
}

export function tashikameru(OUT, BASE, honmono) {
  const HP = join(OUT, 'demo');
  const ng = [];
  // 本物の声と経歴が、どのファイルにも残っていないこと
  for (const p of subete(OUT, /\.(html|js|txt|css|json)$/)) {
    const t = readFileSync(p, 'utf8');
    for (const k of honmono) if (t.includes(k)) ng.push(`${relative(OUT, p)} に、切り取ったはずの文「${k.slice(0, 16)}…」`);
    const m = t.match(MANSEKI);
    if (m) ng.push(`${relative(OUT, p)} に、満席だと読める文「${m[0]}…」（この塾は受付中）`);
    if (p.startsWith(HP) && !m && t.includes('満席')) ng.push(`${relative(OUT, p)} に「満席」の字`);
  }
  // HP のページと CSS が指す絵・書体・リンクが、書き出した中に全部あること
  const aru = (url) => {
    const u = decodeURIComponent(url.split(/[?#]/)[0]);
    if (!u.startsWith(`${BASE}/`)) return false;
    const f = join(OUT, u.slice(BASE.length));
    return existsSync(f) && (statSync(f).isFile() || existsSync(join(f, 'index.html')));
  };
  const css = new Set();
  let kazu = 0;
  for (const p of subete(HP, /\.html$/)) {
    const t = readFileSync(p, 'utf8').replace(/<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/g, '');
    for (const m of t.matchAll(/<(\w+)[^>]*?\s(?:src|href)="([^"]+)"/g)) {
      const u = m[2].replace(/&amp;/g, '&');
      if (/^(#|tel:|mailto:|data:|https:\/\/example\.com(\/|$))/.test(u)) continue;
      kazu++;
      if (/^https?:/.test(u)) { ng.push(`${relative(OUT, p)} が外のページを指しています：${u}`); continue; }
      if (!aru(u)) ng.push(`${relative(OUT, p)} が指す物がありません：${u}`);
      else if (/\.css(\?|$)/.test(u)) css.add(join(OUT, u.split('?')[0].slice(BASE.length)));
    }
  }
  for (const p of css) for (const m of readFileSync(p, 'utf8').matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
    if (/^(data:|#)/.test(m[1])) continue;
    kazu++;
    const u = m[1].startsWith('/') ? m[1] : `${BASE}/${relative(OUT, join(dirname(p), m[1]))}`;
    if (!aru(u)) ng.push(`${relative(OUT, p)} が指す物がありません：${m[1]}`);
  }
  if (ng.length) { ng.slice(0, 30).forEach((x) => console.error(`   ${x}`)); tomaru(`書き出した物に ${ng.length} 件の抜けがあります。`); }
  console.log(`   塾HP：指している絵・書体・リンク ${kazu} 件が全部あり、本物の声と経歴（${honmono.length} 文）は残っていません`);
}
