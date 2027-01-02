/* ------------------------------------------------------------------
   学習塾システムの体験版を、本番のコードから作り直す。

     node tools/juku/build-juku.mjs

   手順：
     ①本番に出ている版（origin/main）のコミット済みのソースを、一時フォルダへ取り出す
       （ほかの版で作る時は JUKU_REF=<コミット> node tools/juku/build-juku.mjs）
     ②サーバーが要る画面（請求・給与・保護者向け・API）を外す
       （体験版はサーバーの無い静的なページなので、そのままでは書き出せない）
     ③overlay/ の中身を上書きする。中身は「Supabaseにつなぐ1ファイル」の差し替えと、
       ブラウザの中で動く偽データベース一式。塾のアイコン（src/app の icon.png・
       apple-icon.png・favicon.ico）も、架空校「そら塾」のマーク（tools/juku/e/moto/logo.svg と同じ絵）に差し替える。
       そのあと実名を置き換え、塾のホームページだけの後始末をする（hp.mjs）
     ④next build（output:'export'）で静的なページに書き出し、ホームページの絵の欠けと本物の声の残りを確かめる
       偽データベースが知らない関数が本番に増えていないかも、ここで確かめる
     ⑤書き出したものを juku/app/ へ置く

   画面のコードは、③-1 で書き換える数か所と請求の画面のほかは本番のまま。本番を直したら、
   これを流し直すだけで体験版も最新になる。

   本番のソースの場所は tools/sources.local.json の juku.repo に書く（公開しない）。
   ------------------------------------------------------------------ */
import { readFileSync, readdirSync, existsSync, rmSync, mkdirSync, cpSync, writeFileSync, symlinkSync, statSync, renameSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { naosu, tashikameru } from './hp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const CONF = join(ROOT, 'tools', 'sources.local.json');

if (!existsSync(CONF)) {
  console.error('tools/sources.local.json がありません。');
  process.exit(1);
}
const sources = JSON.parse(readFileSync(CONF, 'utf8'));
const REPO = sources.juku && sources.juku.repo;
if (!REPO || !existsSync(REPO)) {
  console.error(`本番のソースが見つかりません（sources.local.json の juku.repo）: ${REPO}`);
  process.exit(1);
}

/* 体験版から外す画面。理由はそれぞれ違うので、消す前に必ずここへ書く。 */
const DROP = [
  'src/app/api',                      // サーバー側の窓口。静的なページには置けない
  'src/app/actions',                  // 同上（フォームの送信先）
  'src/app/admin/billing',            // 請求。サーバーで組み立てる画面なので外し、
                                      // overlay 側の「ブラウザの中で組み立てる版」を置く（③で入る）
  'src/app/admin/lesson-prep',        // 授業準備。入口は予約管理タブに移っている
  'src/app/admin/materials',          // 手書き教材の管理。サーバーで組み立てる画面
  'src/app/admin/subsidy',            // 助成カード。外部サービスとの突合が要る
  'src/app/attendance',               // 勤怠・給与。サーバーで組み立てる画面
  'src/app/curry-kiosk',              // 併設事業のキオスク。塾システムの話ではない
  'src/app/invoice',                  // 請求書のPDF。サーバーで組み立てる
  'src/app/parent',                   // 保護者向け。サーバーで組み立てる画面
  'src/app/portal',                   // 同上
  'src/app/setsugekka',               // 飲食店のメニュー。別の案件
  'src/app/booking',                  // 生徒が予約を取る画面（URLに合言葉が要るので後日）
  'src/app/admin/students',           // 生徒の名簿（2026-10 に追加）。保護者の連絡先を扱う画面で、
                                      // サーバーで組み立てる（force-dynamic）ので静的に書き出せない
  'src/app/admin/listening',          // リスニング音声の管理（2026-11 に追加）。サーバーで組み立てる（force-dynamic）
  'src/app/notes/[unit]',             // ノートの本の単元ページ（2026-11 に追加）。URL の単元名が毎回変わる
                                      // 画面で、静的に書き出せない（本棚 /notes と部品 _components は残す）
  'src/app/robots.ts',
  'src/app/sitemap.ts',
  // このほかに外すもの（実在の塾の公開サイトと、その写真フォルダ）は
  // sources.local.json の juku.dropExtra に書く。ここに書くと屋号が公開されるため
  ...(sources.juku.dropExtra || []),
];

/* 配信先のパス。next.config の basePath と、③-3 の画像パス補正・素のリンクの行き先で同じ値を使う */
const BASE = '/crowdworks-portfolio/juku/app';

const WORK = join(tmpdir(), 'ss-portfolio-juku-build');
const OUT = join(ROOT, 'juku', 'app');

/* ①本番に出ている版だけを取り出す（2026-12-25）。
   前は作業フォルダを丸ごと写していた。それだと、ほかの作業の途中（未コミット）の画面まで
   公開されてしまう。git に入っている物だけなので、.env*（本番の鍵）は元から来ない。
   画面の書き出しに要るフォルダだけにする（記録・データ・取り込みの道具は一時フォルダにも置かない）。 */
const REF = process.env.JUKU_REF || 'origin/main';
const TORU = ['src', 'packages', 'public', 'package.json', 'tsconfig.json', 'postcss.config.js', 'tailwind.config.ts'];
const git = (args) => execSync(`git -C '${REPO}' ${args}`, { encoding: 'utf8' }).trim();
console.log(`① 本番のソースを取り出す…（${REF}＝${git(`log -1 --format='%h %cd' --date=format:'%Y-%m-%d %H:%M' ${REF}`)}）`);
rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });
execSync(`set -o pipefail; git -C '${REPO}' archive --format=tar ${REF} -- ${TORU.join(' ')} | tar -x -C '${WORK}'`, { shell: '/bin/bash', stdio: 'inherit' });
// node_modules はコピーせず、本番のものを見に行かせる（コピーすると数分かかる）。
// ただし丸ごとの symlink にはしない（2026-10-21）。本番は 2026-09 に画面の部品を
// packages/*（npm workspaces・名前は @<スコープ>/quiz-core など）へ切り出しており、
// 丸ごと symlink だとそれが本番の packages/ に解決され、③-2 の置き換えを通らない
// 素のソースがビルドに入る。中身を1つずつ symlink し、workspaces のスコープだけは
// 一時フォルダの packages/（置き換え済み）へ向ける。
const WS_SCOPES = new Set();
mkdirSync(join(WORK, 'node_modules'), { recursive: true });
readdirSync(join(REPO, 'node_modules')).forEach((name) => {
  const src = join(REPO, 'node_modules', name);
  if (name.startsWith('@')) {
    const inner = readdirSync(src);
    const isWs = inner.some((p) => existsSync(join(WORK, 'packages', p)) &&
      JSON.parse(readFileSync(join(WORK, 'packages', p, 'package.json'), 'utf8')).name === `${name}/${p}`);
    if (isWs) {
      WS_SCOPES.add(name);
      mkdirSync(join(WORK, 'node_modules', name), { recursive: true });
      inner.forEach((p) => {
        const local = join(WORK, 'packages', p);
        // packages/ に無いもの（apps/ の公開アプリ）は塾の画面から使わないので繋がない
        if (existsSync(local)) symlinkSync(local, join(WORK, 'node_modules', name, p), 'dir');
      });
      return;
    }
  }
  symlinkSync(src, join(WORK, 'node_modules', name));
});

console.log('② サーバーが要る画面と、実在の塾の素材を外す…');
/* 外した画面のうち、ほかの画面が部品として読む「_」始まりのフォルダ（Next では URL にならない）は戻す。
   2026-12-05：生徒の画面のテスト結果（quiz/tests）が保護者向けの部品を読むようになり、無いとビルドが落ちた */
const KEEP_PARTS = ['src/app/parent/[token]/_components'];
const AZUKARI = join(WORK, '.azukari');
KEEP_PARTS.forEach((p, i) => { if (existsSync(join(WORK, p))) cpSync(join(WORK, p), join(AZUKARI, String(i)), { recursive: true }); });
DROP.forEach((p) => rmSync(join(WORK, p), { recursive: true, force: true }));
KEEP_PARTS.forEach((p, i) => { if (existsSync(join(AZUKARI, String(i)))) cpSync(join(AZUKARI, String(i)), join(WORK, p), { recursive: true }); });
rmSync(AZUKARI, { recursive: true, force: true });
// google◯◯.html（検索エンジンの所有権確認）は名前が変わりうるので、名前で拾って消す
readdirSync(join(WORK, 'public'))
  .filter((f) => /^google[0-9a-f]+\.html$/.test(f))
  .forEach((f) => rmSync(join(WORK, 'public', f), { force: true }));

/* ②-2 塾HPのルート名を変える。
   コードの中の文字列は ③-2 が置き換えるが、フォルダ名は置き換わらないので、
   そのままだと URL に実在の塾の名前が残る。元のルート名は屋号そのものなので、
   ここには書かず sources.local.json の juku.hpRoute から読む。 */
const HP_ROUTE = sources.juku.hpRoute;
if (!HP_ROUTE) {
  console.error('× sources.local.json の juku.hpRoute がありません。塾HPのルート名が分からないので止めます。');
  process.exit(1);
}
if (existsSync(join(WORK, 'src/app', HP_ROUTE))) {
  renameSync(join(WORK, 'src/app', HP_ROUTE), join(WORK, 'src/app/demo'));
}

console.log('③ 偽データベースを上書き…');
// 架空のテスト（先生の画面「テスト」の中身）の、配点・答え・集計の検算。合わなければ、ここで止まる
execSync(`node "${join(HERE, 'check-exams.mjs')}"`, { stdio: 'inherit' });
cpSync(join(HERE, 'overlay'), WORK, { recursive: true });
/* 本番のコードに同梱されているデータ（src/data）は、塾の中の物がそのまま入る＝overlay に空の表がある物だけを通す（2026-12-25）。
   unitPapers.json は、塾の紙の名前と置き場の一覧だった */
const DATA = join(WORK, 'src/data');
const shiranaiData = existsSync(DATA) ? readdirSync(DATA).filter((f) => !existsSync(join(HERE, 'overlay/src/data', f))) : [];
if (shiranaiData.length) {
  console.error(`× 本番の src/data に、知らないデータがあります：${shiranaiData.join('・')}`);
  console.error('  公開される JavaScript にそのまま入ります。tools/juku/overlay/src/data/ に、同じ形の空の表か架空の中身を置いてください。');
  process.exit(1);
}

/* ③-0 スマホ幅（375px）の崩れを、体験版にだけ効く CSS で直す（2026-12-05）。
   本番の画面は塾生・先生が毎日使っているので変えず、tools/juku/mobile.css を
   書き出し用の globals.css の末尾に足す。中身は 640px 以下だけに効く（PC 幅は変わらない。
   例外は、枠や窓から中身がはみ出した時と、「テスト」の題・印刷だけ＝mobile.css の末尾）。 */
const GLOBALS = join(WORK, 'src/app/globals.css');
if (!existsSync(GLOBALS)) {
  console.error('× src/app/globals.css がありません（スマホ幅の直しを入れられないので止めます）。');
  process.exit(1);
}
/* 2026-12-06：hide-links.css も同じ所に足す＝生徒の画面の入口のうち、体験版に中身を入れていない画面へのものを隠す */
writeFileSync(GLOBALS, readFileSync(GLOBALS, 'utf8') + '\n' + readFileSync(join(HERE, 'mobile.css'), 'utf8')
  + '\n' + readFileSync(join(HERE, 'hide-links.css'), 'utf8'));

/* ③-1 管理画面の帯（ナビ）から、外した画面への行き先を抜く。
   2026-09-21 に本番のナビが AdminNav（overlay に体験版用の写しがある）から
   src/components/admin/AdminHeader.tsx に置き換わり、写しが効かなくなった。
   写しを増やすと本番とずれるので、ここで「外した画面」と「Super」の行だけを消す
   （Super は 2026-08-26 の判断どおり＝見学者に出す意味がない。画面は書き出しには残る）。 */
const HEADER = join(WORK, 'src/components/admin/AdminHeader.tsx');
if (existsSync(HEADER)) {
  // overlay で置き直した画面（請求）は残す＝この時点で実体が無い行き先だけを消す
  const gone = DROP.filter((p) => p.startsWith('src/app/') && !existsSync(join(WORK, p)))
    .map((p) => p.slice('src/app'.length));
  gone.push('/super-admin');
  const lines = readFileSync(HEADER, 'utf8').split('\n');
  const kept = lines.filter((l) => !gone.some((r) => l.includes(`href: '${r}'`)));
  console.log(`   管理画面の帯から ${lines.length - kept.length} 件の行き先を外しました`);
  writeFileSync(HEADER, kept.join('\n'));
}

/* ③-1b 教材づくりの「この単元の紙」（塾の紙の PDF を開くボタン）を外す（2026-12-25）。
   体験版には紙も、開く窓口（/api）も無い。中身の一覧は、上の src/data の空の表に差し替えてある */
const COURSES = join(WORK, 'src/app/admin/_components/CoursesTab.tsx');
{
  const lines = readFileSync(COURSES, 'utf8').split('\n');
  const kept = lines.filter((l) => !/>この単元の紙<\/Button>\s*$/.test(l) && !/<UnitPapers course=.*<\/div>}\s*$/.test(l));
  if (lines.length - kept.length !== 2) {
    console.error(`× 「この単元の紙」のボタンと中身が見つかりません（${lines.length - kept.length} 行・2 行のはず）。本番の形が変わっていないか見てください。`);
    process.exit(1);
  }
  writeFileSync(COURSES, kept.join('\n'));
}

/* ③-1c 本番の画面のうち、サーバーか配信先のパスを当てにしている所だけを書き換える（2026-12-25）。
   1か所ずつ見つかるはずなので、数が合わなければ（＝本番の形が変わっていれば）、ここで止める。
   前の文を正規表現で書く時は ( ) を使わない（split がその中身も数えてしまい、1 か所でも 2 か所になる） */
function kakikaeru(file, pairs) {
  let t = readFileSync(join(WORK, file), 'utf8');
  pairs.forEach(([from, to]) => {
    const parts = t.split(from);
    if (parts.length !== 2) {
      console.error(`× ${file} に「${String(from).slice(0, 60)}…」が ${parts.length - 1} か所あります（1 か所のはず）。本番の形が変わっていないか見てください。`);
      process.exit(1);
    }
    t = parts.join(to);
  });
  writeFileSync(join(WORK, file), t);
}
// 週の表：本番はサーバーで組み立てる画面。見た目はそのまま、中身を読む1行だけを
// ブラウザの中で組み立てる関数（overlay の demo/week.ts）に替え、ログインの確認は SchoolGuard に任せる
kakikaeru('src/app/admin/booking/week/page.tsx', [
  ["import { isAdminSession, sessionSchoolId } from '@/src/utils/supabase/adminGuard';\n", "'use client';\n"],
  ["import { readWeekTable } from '@/src/utils/summary/server';", "import { useWeekTable } from '@/src/utils/supabase/demo/week';"],
  ["export const dynamic = 'force-dynamic';\nexport const fetchCache = 'force-no-store';\n", ''],
  [/export default async function WeekTablePage\(\) \{\n[\s\S]*?\n  const w = await readWeekTable\(\);\n/,
    'export default function WeekTablePage() {\n  const w = useWeekTable();\n'],
]);
// 名簿の「入口の QR」：スマホで読むと、体験版の生徒の画面が開くようにする
kakikaeru('src/app/admin/_components/StudentKeyControls.tsx', [
  ['${window.location.origin}/quiz?k=', '${window.location.origin}' + BASE + '/quiz/?k='],
  // 塾の中の手順の覚え書き（見学する人には意味が通らない）
  ['LINE の欄は Claude が入れ直します。', ''],
  ['（LINE の欄の入れ直しは Claude に一言）', ''],
]);
// 体験・入塾前面談：受付の開け閉めに使うコマンドの名前も、同じ理由で外す。
// この塾は「受付中」にしてあるので（hp.mjs）、満席の時の説明ごと替える
kakikaeru('src/app/admin/taiken/page.tsx', [
  [/HP が満席の間はどちらも閉じた画面です（<code>npm run [^<]*<\/code> で開きます）。/, 'どちらの画面も、いま受付中です。'],
]);
// 節の題：（ ）の説明に印を付ける。スマホ幅で題が 2 段になる時に「（」の前で折るため（折り方は mobile.css）。
// iPhone の Safari は、CSS の折り方の指定だけだと「（」を 1 段目の終わりに残す
kakikaeru('src/components/admin/Section.tsx', [
  ['>{title}</h2>', ">{typeof title === 'string' ? title.split(/(?=（)/).map((t, i) => (i ? <span key={i} className=\"kakko\">{t}</span> : t)) : title}</h2>"],
]);

// 名簿を開け閉めする帯の題にも、同じ印を付ける（題がまとめて 1 つの箱に入るよう、外側をもう 1 つ包む）
kakikaeru('src/app/admin/_components/StudentRoster.tsx', [
  ['👥 名簿（生徒登録・別名・タグ・クリア記録）', '<span>👥 名簿<span className="kakko">（生徒登録・別名・タグ・クリア記録）</span></span>'],
]);

// テスト（定期テストの分析）：取り込みの手順・設計の番号・コマンドの名前は、見学する人には意味が通らない（2026-12-26）
kakikaeru('src/app/admin/exams/page.tsx', [
  [/取り込まれた定期テストはまだありません。\s*<code [^>]*>scripts\/import_exam_papers\.mjs<\/code>\s*で取り込むとここに出ます。/, '取り込まれた定期テストはまだありません。'],
  // スマホ幅の表の手当て（mobile.css の .tesuto）を、この画面だけに効かせる印
  ['<AdminPage className="font-sans text-gray-800 print:max-w-none', '<AdminPage className="tesuto font-sans text-gray-800 print:max-w-none'],
]);
kakikaeru('src/app/admin/exams/_components/RangeView.tsx', [
  ['確認済の行は、目次を入れた後の自動の解決し直し（--resolve）で上書きされません', '確認済にした範囲は、あとで教科書の目次を入れ直しても変わりません'],
  ['揃ってから（設計書 §6）</p>', '揃ってから</p>'],
  ['問題文の全文は持っていません（要旨1行だけ）。中身は 📁 のフォルダの画像を開いて見ます。範囲自身の紙は除いています',
    'どの紙のどの大問を見るかの一覧です（問題文は1行の要旨）。この範囲のテストそのものは除いています'],
]);
kakikaeru('src/app/admin/exams/_components/ScoresSection.tsx', [
  ['失点の合計が点数と一致しています（設計書 §5 の自動検算）', '失点の合計が点数と一致しています（自動の検算）'],
]);
// 架空のテストの単元（seed.ts で印を付けた物）を、コース側の絞り込みと単元ツリーに出さない。
// 本番が副教科の単元を外している所で、一緒に外す
kakikaeru('src/utils/examOnlyTags.ts', [
  ['  if (!UNIT_CATEGORIES.includes(String(t.category))) return false;', '  if ((t as any).exam_only) return true;\n  if (!UNIT_CATEGORIES.includes(String(t.category))) return false;'],
]);
// 今日の教室の「前のテスト」：落とした単元から開く教材の画面は、体験版に入れていない＝文字だけにする
kakikaeru('src/app/admin/_components/ClassroomCells.tsx', [
  [/<a key=\{m\.val\} href=\{`\/admin\/materials\?unit=[^>]*>\{m\.subject\} \{m\.unit\}（\{m\.n\}問）<\/a>/, '<span key={m.val} className="text-gray-800">{m.subject} {m.unit}（{m.n}問）</span>'],
]);

/* ③-1d クリアの音（2026-12-26）。元の版は外のサイトの音のファイルを読むが、そのファイルが無くなっていて、
   コースをクリアしても音が出なかった。本番の直し（下のコミット）と同じく、その場で作る音に替える。
   元の版にその直しが入っていれば、何もしない（入った版で作るようになったら、この節は消してよい） */
const OTO = 'src/app/quiz/_lib/clearSound.ts';
const OTO_NAOSHI = 'a8863c99';
if (!existsSync(join(WORK, OTO))) {
  writeFileSync(join(WORK, OTO), git(`show ${OTO_NAOSHI}:${OTO}`) + '\n');
  kakikaeru('src/app/quiz/page.tsx', [
    ["import { watchPlayBack } from './_lib/playBack';\n", "import { watchPlayBack } from './_lib/playBack';\nimport { playClearSound, primeClearSound } from './_lib/clearSound';\n"],
    ["      clear: 'rewards/tada_fanfare.ogg',\n", ''],
    ['    audioCacheRef.current = cache;\n  }, []);', '    audioCacheRef.current = cache;\n    return primeClearSound();\n  }, []);'],
    ['    if (muted) return;\n    const a = audioCacheRef.current?.[type];', "    if (muted) return;\n    if (type === 'clear') { playClearSound(); return; }\n    const a = audioCacheRef.current?.[type];"],
  ]);
  console.log('   クリアの音を、本番の直しと同じ「その場で作る音」に替えました');
}

/* ③-1e テストの「この生徒を印刷」で、見出し「落とした欄」だけが前の紙の下に残るのを防ぐ（2027-01-02）。
   見出しがボタンなので、印刷の時だけ block にしないと「次の行と離さない」の指定が効かない。
   本番の直しと同じ 1 語。元の版に入っていれば、何もしない（入った版で作るようになったら、この節は消してよい） */
const MISS = 'src/app/admin/exams/_components/MissList.tsx';
if (!/print:block print:break-after-avoid/.test(readFileSync(join(WORK, MISS), 'utf8'))) {
  kakikaeru(MISS, [['self-start print:break-after-avoid', 'self-start print:block print:break-after-avoid']]);
  console.log('   「落とした欄」の見出しに、本番の直しと同じ印刷の指定を足しました');
}

/* ③-2 実名をつぶす。
   本番のコードには、入力例やプレースホルダの形で実在の人名・屋号が入っている
   （「例: ◯◯さん」「生徒: ◯◯ 様」など）。ビルドすると、それがそのまま
   公開されるJavaScriptに残る。置き換え表は sources.local.json の juku.anonymize。 */
const ANON = sources.juku.anonymize || [];
if (ANON.length === 0) {
  console.error('× sources.local.json の juku.anonymize がありません。実名が残るので止めます。');
  process.exit(1);
}
/* workspaces のスコープ（import '@xxx/quiz-core'）は置き換えると import が解決できなく
   なるので、置き換えの間だけ印に逃がす。モジュール名は書き出し後の JS には残らない
   （本番ビルドはモジュールを番号で呼ぶ）。残っていないかは check-names.mjs が見る。 */
const SCOPE_MARK = (i) => `\u0000WS${i}\u0000`;
const SCOPES = [...WS_SCOPES];
function scrub(dir) {
  readdirSync(dir).forEach((f) => {
    const full = join(dir, f);
    if (statSync(full).isDirectory()) {
      scrub(full);
      // フォルダ名も同じ表で置き換える（2026-12-05）。中身の import（'@/src/utils/◯◯/…'）は
      // 上の置き換えで変わるのに、フォルダ名がそのままだと解決できずビルドが落ちる
      let renamed = f;
      ANON.forEach(([from, to]) => { renamed = renamed.split(from).join(to); });
      if (renamed !== f) {
        const dest = join(dir, renamed);
        if (existsSync(dest)) {
          console.error(`× フォルダ名の置き換え先が既にあります: ${dest.replace(WORK, '')}`);
          process.exit(1);
        }
        renameSync(full, dest);
      }
      return;
    }
    if (!/\.(ts|tsx|js|jsx|mjs|css|json|md)$/.test(f)) return;
    const before = readFileSync(full, 'utf8');
    let after = before;
    SCOPES.forEach((s, i) => { after = after.split(`${s}/`).join(SCOPE_MARK(i)); });
    ANON.forEach(([from, to]) => { after = after.split(from).join(to); });
    SCOPES.forEach((s, i) => { after = after.split(SCOPE_MARK(i)).join(`${s}/`); });
    if (after !== before) writeFileSync(full, after);
  });
}
scrub(join(WORK, 'src'));
// 画面の部品（packages/）も同じ表で置き換える。ここを通さないと、部品の中の文言が素のまま出る
if (existsSync(join(WORK, 'packages'))) scrub(join(WORK, 'packages'));

/* ③-3 塾HPだけの後始末（絵のパス・架空である注釈・利用者の声の差し替え）。中身は hp.mjs */
const HONMONO = naosu(WORK, BASE);

writeFileSync(join(WORK, 'next.config.mjs'), `/** 体験版だけの設定（tools/juku/build-juku.mjs が作っています） */
const nextConfig = {
  output: 'export',
  // どの配信先でも同じURLで開けるよう、/quiz/index.html の形で書き出す
  trailingSlash: true,
  basePath: '${BASE}',
  images: { unoptimized: true },
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },
};
export default nextConfig;
`);

console.log('④ 静的なページに書き出し…');
// --webpack：本番が Next 16 に上がり既定が Turbopack になった（2026-12-05）。Turbopack は
// ①で symlink にした node_modules の外を読めず「next/package.json が無い」で止まるので、webpack で書き出す
execSync('npx next build --webpack', {
  cwd: WORK,
  stdio: 'inherit',
  env: {
    ...process.env,
    // 体験版はここにつながない。画像のURLを組み立てるのに使うだけ
    NEXT_PUBLIC_SUPABASE_URL: '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'demo',
    // 素のリンクの行き先に足す、配信先のパス（overlay の demo/links.ts が読む）
    NEXT_PUBLIC_DEMO_BASE: BASE,
  },
});

tashikameru(join(WORK, 'out'), BASE, HONMONO);

/* ④-2 偽データベース（overlay の rpc.ts・net.ts）が知らない関数と窓口が、本番に増えていないか（2026-12-25）。
   本番で「結果の保存」が別の関数に変わった時、体験版は見た目が同じまま、最後まで解いても記録が残らず
   次のコースの鍵も開かなくなっていた。増えたら止めるので、rpc.ts・net.ts に同じ形の答えを足すか、
   体験版で押せない所の物なら、ここに足す。
   関数の名前は、.rpc('名前' の形のほかに、本番のデータベースの定義にある名前が JS の中に文字で出てくるかでも
   見る（2026-12-26）。対戦の 13 個は、名前を変数で渡していて（.rpc(fn, …)）、前の見張りをすり抜けていた。 */
const TSUKAWANAI = [
  // 名前を入れて入った端末に、裏で鍵を覚えさせる物（体験版は名前だけで入れるので要らない）
  'student_claim_key',
  // 中身を入れていない画面の、その先の操作（生徒の画面のテストの結果・ノートの本・覚える物・単語・検定の診断・単元の紙）
  'student_read_exam_ranges', 'student_read_exam_results',
  'get_note_page', 'student_write_note_recall', 'student_write_must_mark', 'student_write_must_progress',
  'student_write_word_progress', '/api/kanken-diagnostic', '/api/eiken-diagnostic',
  '/api/admin/unit-papers',
  // 運営者の画面（体験版の入口から行けない）
  'super_admin_bulk_edit_question_tags', 'super_admin_sort_master_tags',
  // 画面の裏で送る記録（画面のエラー・QR を開いた数）。体験版は送り先が空なので、何も送らない
  'client_write_error', 'client_write_qr_open',
];
{
  const DEMO = join(HERE, 'overlay/src/utils/supabase/demo');
  const rpc = readFileSync(join(DEMO, 'rpc.ts'), 'utf8'), net = readFileSync(join(DEMO, 'net.ts'), 'utf8');
  const shitteru = new Set([...TSUKAWANAI, ...[...rpc.matchAll(/^    ([a-z_0-9]+): \(/gm)].map((m) => m[1]), ...(net.match(/\/api\/[a-z/-]*[a-z]/g) || [])]);
  const teigi = execSync(`git -C '${REPO}' show ${REF}:supabase/schema.sql`, { encoding: 'utf8', maxBuffer: 1 << 26 });
  const honban = new Set([...teigi.matchAll(/CREATE FUNCTION public\.([a-z_0-9]+)\(/g)].map((m) => m[1]));
  const yobu = new Set();
  const miru = (dir) => readdirSync(dir).forEach((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return miru(p);
    if (!f.endsWith('.js')) return;
    const t = readFileSync(p, 'utf8');
    for (const m of t.matchAll(/\.rpc\(["'`]([a-z_0-9]+)["'`]|["'`](\/api\/[a-z/-]*[a-z])/g)) yobu.add(m[1] || m[2]);
    for (const m of t.matchAll(/["'`]([a-z_0-9]+)["'`]/g)) if (honban.has(m[1])) yobu.add(m[1]);
  });
  miru(join(WORK, 'out', '_next'));
  const shiranai = [...yobu].filter((n) => !shitteru.has(n)).sort();
  if (!honban.has('student_read_login') || !yobu.has('student_read_login') || shiranai.length) {
    console.error(shiranai.length ? `× 偽データベースが知らない関数・窓口があります：${shiranai.join('・')}` : '× 本番の定義か、書き出した JS から、関数の名前が読めません。');
    process.exit(1);
  }
  console.log(`   偽データベース：画面が呼ぶ関数と窓口 ${yobu.size} 個を全部知っています`);
}

console.log('⑤ juku/app/ へ配置…');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(WORK, 'out'), OUT, { recursive: true });
// GitHub Pages に _next/ を無視させないための印（.nojekyll はリポジトリの根にもある）
writeFileSync(join(OUT, '.nojekyll'), '');

console.log('\n完了：juku/app/ に書き出しました。');
