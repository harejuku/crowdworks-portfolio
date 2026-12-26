/* ------------------------------------------------------------------
   先生の画面「テスト」（定期テストの分析）の中身。2026-12-26 に体験版へ足した。

   ・examTables()  … examPapers.ts の問題 15 枚から、紙・欄・答案・範囲の表を作る（seed.ts が呼ぶ）
   ・makeExams()   … 集計の関数（rpc.ts が呼ぶ）。本物は PostgreSQL の関数で、
                     分母の取り方・部分点の数え方（半分の正解）・並び順まで、計算の決まりを同じにしてある

   中学校・生徒・点数・答案は、すべて架空。
   答案は「だいたいの点」と「学校の正答率」から決め打ちで作る。開くたびに変わらず、
   配点・失点・観点別の点・学年平均は、どれも 1 問ずつの配点から足し上げた数になる。
   数が合っているかは tools/juku/check-exams.mjs が確かめる。
   ------------------------------------------------------------------ */
import { KAMI, type Kami } from './examPapers';
import type { Row } from './engine';

const MANTEN = 100;
const KANTEN: Record<string, string> = { 知: '知識・技能', 思: '思考・判断・表現' };
const KYOUKA = ['国語', '数学', '理科', '社会', '英語'];

const CHUGAKKO = [
  { id: 1, name: 'ほしぞら中学校', short_name: 'ほしぞら' },
  { id: 2, name: 'ひだまり中学校', short_name: 'ひだまり' },
];

/** 単元の一覧：教科・学年・単元の名前・教科書のページ（社会だけ、冊の名前）。並びが、画面に出る順になる。
    ページは体験版のために決めた数で、実在の教科書の物ではない */
export const TANGEN: [string, number, string, number, number, string?][] = [
  ['国語', 2, '枕草子', 88, 95],
  ['国語', 2, '説明文の読み取り', 0, 0],   // 初めて読む文章で出るので、教科書のページは無い
  ['国語', 2, '用言の活用', 238, 241],
  ['数学', 1, '文字と式', 60, 83],
  ['数学', 1, '一次方程式', 84, 107],
  ['数学', 1, '比例と反比例', 108, 139],
  ['数学', 1, '平面図形', 140, 169],
  ['数学', 2, '連立方程式', 36, 57],
  ['数学', 2, '一次関数', 58, 91],
  ['数学', 2, '平行と合同', 92, 125],
  ['数学', 3, '平方根', 42, 69],
  ['数学', 3, '二次方程式', 70, 93],
  ['数学', 3, '関数y=ax²', 94, 123],
  ['数学', 3, '相似な図形', 124, 159],
  ['理科', 1, '気体の性質', 88, 101],
  ['理科', 1, '水溶液', 102, 121],
  ['理科', 1, '状態変化と密度', 122, 139],
  ['理科', 2, '細胞', 84, 97],
  ['理科', 2, '植物の体のつくり', 98, 119],
  ['理科', 2, '動物の体のつくり', 120, 147],
  ['理科', 2, '刺激と反応', 148, 155],
  ['理科', 2, '気象の観測', 160, 175],
  ['理科', 2, '大気中の水の変化', 176, 187],
  ['理科', 2, '前線と天気の変化', 188, 199],
  ['理科', 2, '日本の天気', 200, 213],
  ['理科', 2, '電流の性質', 220, 249],
  ['理科', 2, '静電気と電子', 250, 263],
  ['理科', 2, '電流と磁界', 264, 285],
  ['理科', 3, '物体の運動', 122, 139],
  ['理科', 3, '仕事とエネルギー', 140, 157],
  ['理科', 3, '天体の動き', 198, 219],
  ['理科', 3, '月と惑星', 220, 233],
  ['社会', 2, '江戸時代の改革', 126, 141, '歴史'],
  ['社会', 2, '開国と明治維新', 150, 173, '歴史'],
  ['社会', 2, '九州地方', 186, 199, '地理'],
  ['英語', 2, '助動詞', 46, 51],
  ['英語', 2, '不定詞', 52, 57],
  ['英語', 2, '動名詞', 58, 63],
];

type Entry = Row;
const page = (from: number, to: number, more?: Row): Entry => ({ kind: 'pages', from, to, ...more });
const work = (from: number, to: number, label = 'ワーク'): Entry => ({ kind: 'workbook', label, from, to });
const note = (text: string): Entry => ({ kind: 'note', text });

/** 学校が配ったテスト範囲。kami＝そのテストの紙（まだ受けていない回は null） */
const HANI: { jh: number; nen: number; grade: number; term: string; subj: string; kami: number | null; raw: string; entries: Entry[]; memo?: string }[] = [
  // 理科は、同じ回（中 2 の学年末）が 3 年分ある。いちばん新しい年の分は、これから受けるテスト
  { jh: 1, nen: 0, grade: 2, term: '学年末', subj: '理科', kami: null,
    raw: '教科書 p.226〜p.281\nワーク p.94〜p.117\n計算問題は、途中の式も書けるようにしておくこと',
    entries: [page(226, 281), work(94, 117), note('計算問題は、途中の式も書けるようにしておくこと')],
    memo: '去年の同じ回より、10ページ少ない。' },
  { jh: 1, nen: -1, grade: 2, term: '学年末', subj: '理科', kami: 114,
    raw: '教科書 p.220〜p.285\nワーク p.92〜p.119', entries: [page(220, 285), work(92, 119)] },
  { jh: 1, nen: -2, grade: 2, term: '学年末', subj: '理科', kami: 115,
    raw: '教科書 p.220〜p.281\nワーク p.92〜p.117', entries: [page(220, 281), work(92, 117)] },
  { jh: 1, nen: 0, grade: 2, term: '2学期期末', subj: '理科', kami: 106,
    raw: '教科書 p.160〜p.213\nワーク p.64〜p.89\n前線と天気図の記号は、必ず覚えておくこと',
    entries: [page(160, 213), work(64, 89), note('前線と天気図の記号は、必ず覚えておくこと')] },
  { jh: 1, nen: 0, grade: 2, term: '2学期中間', subj: '理科', kami: 102,
    raw: '教科書 p.84〜p.155\nワーク p.34〜p.62', entries: [page(84, 155), work(34, 62)] },
  { jh: 1, nen: 0, grade: 2, term: '2学期期末', subj: '数学', kami: 104,
    raw: '教科書 p.62〜p.125\nワーク p.54〜p.80\n合同の証明を1題出します',
    entries: [page(62, 125), work(54, 80), note('合同の証明を1題出します')] },
  { jh: 1, nen: 0, grade: 2, term: '2学期中間', subj: '数学', kami: 101,
    raw: '教科書 p.36〜p.75\nワーク p.22〜p.53', entries: [page(36, 75), work(22, 53)] },
  { jh: 1, nen: 0, grade: 2, term: '2学期期末', subj: '国語', kami: 103,
    raw: '教科書 p.88〜p.95（枕草子）、p.238〜p.241（用言の活用）\n初めて読む説明文を1題\nワーク p.40〜p.41（漢字）、p.52〜p.65\n作文（六十字以上、百二十字以内）を1題',
    entries: [page(88, 95, { label: '枕草子' }), page(238, 241, { label: '用言の活用' }),
              { kind: 'unit', label: '説明文の読み取り', grade: 2 }, work(40, 41, 'ワーク（漢字）'), work(52, 65),
              note('作文（六十字以上、百二十字以内）を1題')] },
  { jh: 1, nen: 0, grade: 2, term: '2学期期末', subj: '英語', kami: 105,
    raw: '教科書 p.46〜p.63\nワーク p.40〜p.55\n単語は授業プリント No.3 から\n放送問題あり',
    entries: [page(46, 63), work(40, 55), { kind: 'handout', text: '単語は授業プリント No.3 から' }, note('放送問題あり')] },
  { jh: 1, nen: 0, grade: 2, term: '2学期期末', subj: '社会', kami: 107,
    raw: '歴史 教科書 p.126〜p.141、p.150〜p.173\n地理 教科書 p.186〜p.199（九州地方）\nワーク p.50〜p.63、p.80〜p.87\n人物の名前は漢字で書くこと',
    entries: [page(126, 141, { book: '歴史' }), page(150, 173, { book: '歴史' }), page(186, 199, { book: '地理', label: '九州地方' }),
              work(50, 63), work(80, 87), note('人物の名前は漢字で書くこと')] },
  { jh: 2, nen: 0, grade: 1, term: '2学期中間', subj: '数学', kami: 108,
    raw: '教科書 p.60〜p.107\nワーク p.28〜p.47', entries: [page(60, 107), work(28, 47)] },
  { jh: 2, nen: 0, grade: 1, term: '2学期期末', subj: '数学', kami: 109,
    raw: '教科書 p.96〜p.169\nワーク p.48〜p.74\n作図は、コンパスと定規を使うこと',
    entries: [page(96, 169), work(48, 74), note('作図は、コンパスと定規を使うこと')] },
  { jh: 2, nen: 0, grade: 1, term: '2学期期末', subj: '理科', kami: 110,
    raw: '教科書 p.88〜p.139\nワーク p.40〜p.63', entries: [page(88, 139), work(40, 63)] },
  { jh: 2, nen: 0, grade: 3, term: '2学期中間', subj: '数学', kami: 111,
    raw: '教科書 p.42〜p.93\nワーク p.18〜p.42', entries: [page(42, 93), work(18, 42)] },
  { jh: 2, nen: 0, grade: 3, term: '2学期期末', subj: '数学', kami: 112,
    raw: '教科書 p.70〜p.159\nワーク p.36〜p.70\n相似の証明を1題出します',
    entries: [page(70, 159), work(36, 70), note('相似の証明を1題出します')] },
  { jh: 2, nen: 0, grade: 3, term: '2学期期末', subj: '理科', kami: 113,
    raw: '教科書 p.122〜p.157、p.198〜p.233\nワーク p.52〜p.82', entries: [page(122, 157), page(198, 233), work(52, 82)] },
];

/* ---------- 生徒と点 ---------- */

/** だいたいの点。ここに向けて、落とす問いを選ぶ（ぴったりにならない回もある） */
export const TEN: Record<string, Record<number, number>> = {
  たいち: { 101: 58, 102: 64, 103: 66, 104: 61, 105: 70, 106: 67, 107: 81 },
  ゆい: { 101: 88, 102: 84, 103: 83, 104: 90, 105: 93, 106: 87, 107: 85 },
  のぞみ: { 101: 52, 102: 60, 103: 72, 104: 48, 105: 63, 106: 55, 107: 66 },
  けんと: { 101: 35, 102: 41, 103: 47, 104: 38, 105: 36, 106: 44, 107: 40 },
  そうた: { 108: 57, 109: 64, 110: 61 },
  はると: { 108: 44, 109: 50, 110: 53 },
  みなと: { 111: 90, 112: 92, 113: 88 },
  あかり: { 111: 66, 112: 70, 113: 74 },
};
/** 生徒ごとの苦手（形式ごとに、どれだけ落としやすいか） */
const NIGATE: Record<string, Record<string, number>> = {
  たいち: { 記述: 0.22, 証明: 0.2 }, のぞみ: { 計算: 0.2, 作図: 0.1 }, けんと: { 用語: 0.12, 記述: 0.1 },
  そうた: { 記述: 0.1 }, はると: { 用語: 0.12 }, あかり: { 証明: 0.2, 計算: 0.08 },
};
/** 答案を出していない回。点数だけが入っている */
const TENSUU_DAKE = ['はると|108'];

/** 落とした問いと答えを、手で決めた答案。前の問いの答えを使う問いがあり、選んだだけでは話が合わなくなる物
    （人数を「3人」とまちがえた子の枚数は、4×3＋15 の「27枚」になる、など） */
export const KIMETA: Record<string, Record<string, string>> = {
  'そうた|108': { '2-(5)': 'x＝－8', '3-(2)': '3人', '3-(3)': '27枚', '3-(4)': '16分後', '4-(2)': '3n', '4-(3)': '' },
  'けんと|101': { '1-(1)': 'x＝3、y＝4', '1-(3)': 'x＝2、y＝1', '2-(1)': 'x＋y＝15 だけ', '2-(2)': '8個', '2-(3)': '', '3-(2)': '－7',
                  '3-(4)': '－3＜y＜5', '3-(5)': '', '4-(1)': '', '4-(2)': '', '4-(3)': '' },
  'のぞみ|104': { '1-(3)': '6', '1-(5)': '', '2-(1)': '2点の間だけで止まっている直線', '2-(3)': '27 cm²', '3-(1)': '10分',
                  '3-(2)': 'y＝150x＋600', '3-(3)': '4分後', '4-(2)': '720°', '4-(3)': '150°', '5-(4)': '' },
  'みなと|113': { '1-(4)': '速さのふえ方が大きくなる。（理由なし）', '2-(2)': '400W', '2-(6)': '摩擦があるから。' },
  'あかり|113': { '1-(4)': '速さのふえ方が大きくなる。（理由なし）', '2-(1)': '10J', '2-(2)': '2.5W', '3-(6)': '太陽に近づくから。',
                  '4-(2)': '太陽に近いから。' },
};

/** その回の総評（先生が面談の前に書く欄） */
export const SOUHYOU: Record<string, string> = {
  'たいち|104': '計算の基本は取れている。速さの文章題（大問3）は、歩いた 10分を式に入れる所で止まった。先にグラフをかいてから、式にする練習をする。',
  'たいち|106': '用語は全問正解。落とした 8問のうち 7問が説明で、そのうち 4問は半分まで書けている。学年末までに、「だから、どうなる」まで書き切る練習を入れる。',
  'たいち|107': '目標の 80点をこえた。用語は全問正解で、残りは説明の 4問だけ。',
  'ゆい|104': '合同の証明は満点。落としたのは 2問だけで、どちらも応用。',
  'のぞみ|104': '七角形の内角の和と、正十二角形の外角で 8点。ここは決まりを思い出せば取れるので、先に戻す。文章題は、いっしょに図をかく所から始める。',
  'けんと|103': '作文は満点。漢字と、動詞の活用の種類を先に覚える。',
  'そうた|109': '方程式と比例の計算は全問正解。文章題は、式を立てる前で止まっている。',
  'みなと|112': '落としたのは 1問だけ。市立高校の過去問に進む。',
  'あかり|111': '方程式は立てられている。「答えに合わない解を外す」所で 3問落とした（縦の長さ・その理由・自然数）。',
};
/** 落とした問いの原因メモ：[生徒, 紙, 問い, 原因の印, 一言] */
const GENIN: [string, number, string, string[], string][] = [
  ['たいち', 104, '2-(2)', ['ケアレス'], 'x は合っている。y の符号のまちがい。'],
  ['たいち', 104, '5-(3)', ['答え方'], '「対頂角は等しいから」を、必ず書く。'],
  ['たいち', 106, '2-(3)', ['読み違い'], '割る数と割られる数が逆。「今ある量 ÷ 入る量」と言ってから計算する。'],
  ['たいち', 106, '2-(5)', ['答え方'], '「気圧が低い」で止まっている。「だから膨張する」まで書く。'],
  ['たいち', 106, '3-(6)', ['知識不足'], '「偏西風」が出てこなかった。'],
  ['たいち', 106, '4-(3)', ['知識不足'], '季節風が日本海で水蒸気をふくむ所を、図で覚え直す。'],
  ['ゆい', 107, '2-(3)', ['知識不足'], '不平等な点を、2つセットで言えるようにする。'],
  ['のぞみ', 104, '4-(2)', ['知識不足'], '分けた三角形の数を、1つ少なく数えている。'],
  ['のぞみ', 104, '4-(3)', ['読み違い'], '内角を答えている。外角は 360 ÷ 12。'],
  ['あかり', 111, '3-(5)', ['答え方'], '「自然数」に線を引いてから解く。'],
];

/** 塾の手書き教材の数。書いていない単元とテーマは、0 と出る（＝次に作る物が分かる） */
const KYOUZAI_NASHI = ['静電気と電子', '静電気', '電子の流れ'];

/** 文字から、いつも同じ 0 以上 1 未満の数を作る（決め打ちの「ばらつき」に使う） */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/* ---------- 問題文の 1 行を読む ---------- */

export type Toi = {
  key: string; large: number; small: string; points: number; viewpoint: string; format: string;
  unit: string; topic: string; rate: number | null; level: number; src: string;
  gist: string; text: string; answer: string; misses: { text: string; lost: number }[];
};

export function readToi(k: Kami): Toi[] {
  return k.toi.trim().split('\n').map((line) => {
    const c = line.split(' | ');
    const m = /^(\d+)(\(\d+\))$/.exec(c[0]) as RegExpExecArray;
    const points = Number(c[1]);
    return {
      key: `${m[1]}-${m[2]}`, large: Number(m[1]), small: m[2], points,
      viewpoint: KANTEN[c[2]], format: c[3], unit: c[4] === '-' ? '' : c[4], topic: c[5],
      rate: c[6] === '-' ? null : Number(c[6]), level: Number(c[7]), src: c[8],
      gist: c[9], text: c[10].replace(/　?【本文】/, '\n【本文】'), answer: c[11],
      misses: c[12] === '-' ? [] : c[12].split(' / ').map((x) => {
        const part = /^△(\d+) (.+)$/.exec(x);
        if (part) return { text: part[2], lost: Number(part[1]) };
        return { text: x === '（空欄）' ? '' : x, lost: points };
      }),
    };
  });
}

const unitVal = (label: string, grade: number) => `単元_${label}(中${grade})`;
/** 理科と社会はテーマ、国語・数学・英語は問題の型（同じ列に、頭の言葉を変えて入る） */
const topicVal = (subj: string, topic: string) =>
  (subj === '理科' || subj === '社会' ? `テーマ_${topic}` : `型_${subj}_${topic}`);

/** 単元ごとのテーマ（理科と社会だけ）。並びは、問題に出てくる順 */
export const TEEMA: Record<string, { key: string; label: string }[]> = {};
KAMI.forEach((k) => {
  if (k.subj !== '理科' && k.subj !== '社会') return;
  readToi(k).forEach((t) => {
    const list = TEEMA[unitVal(t.unit, k.grade)] || (TEEMA[unitVal(t.unit, k.grade)] = []);
    const key = topicVal(k.subj, t.topic);
    if (!list.some((x) => x.key === key)) list.push({ key, label: t.topic });
  });
});

/* ---------- 日付 ---------- */

/** 2 学期期末まで終わっている、いちばん新しい年度（12 月になったら、その年） */
export function latestYear(now = new Date()): number {
  return now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1;
}
/** 実施日。[月, その月の何回目の水曜か, そこから何日後か]。1〜3 月は、年度の次の年 */
function examDate(year: number, [month, nth, plus]: [number, number, number]): string {
  const y = month >= 4 ? year : year + 1;
  const wed = 1 + ((3 - new Date(y, month - 1, 1).getDay() + 7) % 7) + (nth - 1) * 7;
  const p = (n: number) => ('0' + n).slice(-2);
  return `${y}-${p(month)}-${p(wed + plus)}`;
}

/* ---------- 出どころと段の言葉 ---------- */

/** 「W24-1~」→ 学校ワークの p.24 問1 の、数字や語を変えた問い */
export function readSource(code: string) {
  const m = /^([WTQPNL])(\d+)?(?:-(\d+))?([=~+])?$/.exec(code) as RegExpExecArray;
  const [, k, p, q, mark] = m;
  const kind: Record<string, string> = {
    W: '学校ワーク', T: '教科書本文', Q: '教科書の問題', P: '授業プリント', N: '初見', L: 'リスニング・作文など',
  };
  const ref = k === 'W' ? `ワーク p.${p}-問${q}` : k === 'Q' ? `教科書 p.${p}-問${q}`
    : k === 'T' ? `教科書 p.${p}` : k === 'P' ? `授業プリント No.${p}` : '';
  const match: Record<string, string> = { '=': 'そのまま', '~': '数字・語を変えた類題', '+': '関連' };
  return { kind: kind[k], ref, page: p ? Number(p) : null, match: mark ? match[mark] : '' };
}
const KATA: Record<string, string> = {
  用語: '語句', 選択: '見分け', 計算: '計算', 記述: '説明', 作図: '作図', 証明: '証明',
  抜き出し: '読み取り', 英作文: '英作文', リスニング: '聞き取り',
};
/** 段を付けた理由。どこに載っていたかと、何が要るかを 1 文ずつ */
function levelReason(t: Toi): string {
  const s = readSource(t.src);
  const doko = s.kind === '初見' ? 'ワークにも教科書にも無い、初めて見る問い。'
    : s.kind === 'リスニング・作文など' ? 'その場で聞き取る、または書く問い。'
    : s.match === 'そのまま' ? `${s.ref.replace('-', ' ')} と同じ問い。`
    : s.match === '数字・語を変えた類題' ? `${s.ref.replace('-', ' ')} の、数字や語を変えた問い。`
    : `${s.ref.replace('-', ' ')} に載っている。`;
  return doko + ['', '覚えていれば取れた。', '基本の手順どおりに解けば取れた。', '条件をていねいに読めば、あと一歩で取れた。',
                 'いくつかの考えを組み合わせるので、解き方から練習する。'][t.level];
}

/* ---------- 表を作る ---------- */

/** 1 人の 1 枚ぶんの、まちがえた問い。手で決めた物が無ければ、学校の正答率が低い問い・苦手な形式から順に、点が目標に届くまで落とす */
function wrongAnswers(name: string, k: Kami, tois: Toi[]) {
  const kimeta = KIMETA[`${name}|${k.id}`];
  if (kimeta) {
    return tois.map((t, n) => ({ n, t, m: t.misses.filter((x) => x.text === kimeta[t.key])[0] })).filter((w) => w.m)
      .map(({ n, t, m }) => ({ n, t, text: m.text, lost: m.lost }));
  }
  const goal = TEN[name][k.id], nigate = NIGATE[name] || {};
  let left = MANTEN - goal;
  const order = tois
    .map((t, n) => ({ t, n, w: (t.rate || 0) / 100 + 0.5 * (hash(`${name}|${k.id}|${t.key}`) - 0.5) - (nigate[t.format] || 0) }))
    .sort((a, b) => a.w - b.w);
  const out: { n: number; t: Toi; text: string; lost: number }[] = [];
  order.forEach(({ t, n }) => {
    const cand = t.misses.filter((m) => m.lost <= left);
    if (!cand.length) return;
    // 点の高い子は「あと少し」の答え、低い子は空欄になりやすい
    const omomi = cand.map((m) => (m.lost < t.points ? goal * 1.5 : m.text === '' ? (100 - goal) * 1.2 : 70));
    let r = hash(`${name}|${k.id}|${t.key}|答え`) * omomi.reduce((a, b) => a + b, 0);
    const i = Math.max(0, omomi.findIndex((w) => (r -= w) < 0));
    out.push({ n, t, text: cand[i].text, lost: cand[i].lost });
    left -= cand[i].lost;
  });
  return out.sort((a, b) => a.n - b.n);
}

export function examTables(school: string, now = new Date()) {
  const thisYear = latestYear(now);
  const made = now.toISOString();

  const tangen = TANGEN.map(([subj, grade, label], i) => ({
    label, val: unitVal(label, grade),
    sort_order: (KYOUKA.indexOf(subj) + 1) * 10000 + (grade + 2) * 1000
      + TANGEN.slice(0, i + 1).filter((u) => u[0] === subj && u[1] === grade).length,
  }));
  const textbook_units: Row[] = TANGEN.map(([subj, grade, label, from, to, book], i) => ({
    id: i + 1, school_id: school, subject_val: `教科_${subj}`, book: book || `中${grade}`, edition_year: 2025,
    page_from: from, page_to: to, unit_val: unitVal(label, grade), sort_order: i + 1, is_deleted: false,
  })).filter((u) => u.page_from > 0);

  const exam_papers: Row[] = [], exam_items: Row[] = [], exam_item_stats: Row[] = [], exam_item_sources: Row[] = [];
  const exam_scores: Row[] = [], exam_answers: Row[] = [], exam_answer_levels: Row[] = [], exam_answer_notes: Row[] = [];

  KAMI.forEach((k) => {
    const tois = readToi(k), hani = HANI.filter((h) => h.kami === k.id)[0];
    const sum = (list: { points: number }[]) => list.reduce((n, x) => n + x.points, 0);
    const viewpoint_max = Object.fromEntries(Object.values(KANTEN).map((v) => [v, sum(tois.filter((t) => t.viewpoint === v))]));
    const rated = tois.every((t) => t.rate !== null);
    const paper = {
      id: k.id, school_id: school, junior_high_id: k.jh, school_year: thisYear + k.nen, grade: k.grade, term: k.term,
      subject_val: `教科_${k.subj}`, exam_date: examDate(thisYear + k.nen, k.hi), full_marks: MANTEN, viewpoint_max,
      answer_key_source: k.kotae,
      scoring_marks: '問題番号の横の ★＝思考・判断・表現。★ の無い問いは知識・技能。配点は解答用紙の右下に印字。',
      grading_marks: '○＝正解　✓＝誤答　△＝部分点（横の数字が、もらえた点）',
      test_range_raw: hani ? hani.raw : '', note: k.memo || '', source_dir: '',
      // 学年平均＝1 問ずつの「配点 × 学校の正答率」の合計
      school_average: rated ? Math.round(tois.reduce((n, t) => n + t.points * (t.rate as number), 0) / 10) / 10 : null,
      is_deleted: false, created_at: made,
    };
    exam_papers.push(paper);

    const itemId = (n: number) => k.id * 1000 + n + 1;
    tois.forEach((t, n) => {
      const id = itemId(n), s = readSource(t.src);
      exam_items.push({
        id, paper_id: k.id, item_key: t.key, large_no: t.large, small_no: t.small, cell_no: '',
        question_text: t.gist, question_full: t.text, correct_answer: t.answer, points: t.points,
        viewpoint: t.viewpoint, format: t.format, kanji_required: t.topic === '漢字（書き）',
        unit_vals: t.unit ? [unitVal(t.unit, k.grade)] : [], topic_keys: [topicVal(k.subj, t.topic)],
        answer_source: k.kotae, note: '', sort_order: n + 1,
      });
      if (t.rate !== null) exam_item_stats.push({ item_id: id, school_correct_rate: t.rate });
      exam_item_sources.push({
        id, paper_id: k.id, large_no: t.large, small_no: t.small, cell_no: '', kind: s.kind, ref_text: s.ref,
        match_level: s.match, confidence: s.ref ? '高' : '', also_text: '', note: '',
        handwritten_file: '', handwritten_match: '', source_run: '', analyzed_at: made,
      });
    });

    Object.keys(TEN).forEach((name, i) => {
      if (TEN[name][k.id] === undefined) return;
      const id = k.id * 100 + i + 1;
      const sheet = !TENSUU_DAKE.includes(`${name}|${k.id}`);
      const wrong = sheet ? wrongAnswers(name, k, tois) : [];
      const lost = (v?: string) => wrong.reduce((n, w) => n + (!v || w.t.viewpoint === v ? w.lost : 0), 0);
      const answers = wrong.map((w) => ({ item_id: itemId(w.n), points_lost: w.lost, written_answer: w.text }));
      exam_scores.push({
        id, paper_id: k.id, school_id: school, student_id: name, score: sheet ? MANTEN - lost() : TEN[name][k.id],
        viewpoint_scores: sheet ? Object.fromEntries(Object.entries(viewpoint_max).map(([v, max]) => [v, max - lost(v)])) : null,
        grade_average: null, examinee_count: null, has_answer_sheet: sheet, verify_status: sheet ? 'ok' : '未検算',
        verify_note: '', teacher_note: SOUHYOU[`${name}|${k.id}`] || '', is_deleted: false, created_at: made,
        // 画面は、紙と答案をつないだ形で 1 回で読む（偽データベースは表をつなげないので、つないだ形で持つ）
        exam_papers: paper, 'exam_papers.is_deleted': false, exam_answers: answers,
      });
      wrong.forEach((w, n) => {
        const item_id = itemId(w.n);
        exam_answers.push({ id: id * 100 + n + 1, score_id: id, ...answers[n],
                            exam_items: { unit_vals: w.t.unit ? [unitVal(w.t.unit, k.grade)] : [] } });
        exam_answer_levels.push({ id: id * 100 + n + 1, score_id: id, item_id, level: w.t.level, type_label: KATA[w.t.format],
                                  level_reason: levelReason(w.t), source: 'rule', correct_disp: null, wrote_disp: null });
      });
    });
    GENIN.filter((g) => g[1] === k.id).forEach(([name, , key, causes, text]) => exam_answer_notes.push({
      id: exam_answer_notes.length + 1, school_id: school, student_id: name,
      item_id: itemId(tois.findIndex((t) => t.key === key)), causes, note: text, created_at: made,
    }));
  });

  const exam_ranges: Row[] = HANI.map((h, i) => {
    const pages = h.entries.filter((e) => e.kind === 'pages');
    const units = TANGEN.filter(([subj, grade, label, from, to, book]) => subj === h.subj && grade === h.grade
      && (h.entries.some((e) => e.kind === 'unit' && e.label === label)
        || (from > 0 && pages.some((e) => (e.book || '') === (book || '') && e.from <= to && from <= e.to))));
    return {
      id: i + 1, school_id: school, junior_high_id: h.jh, school_year: thisYear + h.nen, grade: h.grade, term: h.term,
      subject_val: `教科_${h.subj}`, paper_id: h.kami, range_raw: h.raw, entries: h.entries,
      unit_vals: units.map((u) => unitVal(u[2], u[1])).sort(), topic_keys: [],
      page_count: pages.reduce((n, e) => n + e.to - e.from + 1, 0),
      resolve_status: h.kami ? '確認済' : '自動', source_file: '', note: h.memo || '', is_deleted: false, created_at: made,
    };
  });

  return {
    tangen,
    tables: {
      junior_highs: CHUGAKKO.map((j) => ({ ...j, school_id: school, sort_order: j.id, is_deleted: false })) as Row[],
      textbook_units, exam_papers, exam_items, exam_item_stats, exam_item_sources,
      exam_scores, exam_answers, exam_answer_levels, exam_answer_notes, exam_ranges,
      exam_paper_images: [] as Row[], report_cards: [] as Row[],
    },
  };
}

/** 生徒の中学校（名簿の材料）。見学者が足した生徒は、まだ決まっていない＝1 */
export function juniorHighOf(name: string): number {
  const k = KAMI.filter((x) => TEN[name] && TEN[name][x.id] !== undefined)[0];
  return k ? k.jh : 1;
}

/* ---------- 集計（本物は PostgreSQL の関数） ---------- */

const FORMATS: [string, string][] = [
  ['fmt_kijutsu', '記述'], ['fmt_sentaku', '選択'], ['fmt_yougo', '用語'], ['fmt_keisan', '計算'], ['fmt_sakuzu', '作図'],
  ['fmt_nukidashi', '抜き出し'], ['fmt_eisakubun', '英作文'], ['fmt_shoumei', '証明'], ['fmt_listening', 'リスニング'],
];
const KIND_ORDER = ['unit_total', 'topic', 'orphan', 'type'];
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const distinct = <T,>(list: T[]): T[] => Array.from(new Set(list));
const total = (list: Row[], col: string) => list.reduce((n, r) => n + (Number(r[col]) || 0), 0);
/** 百分率を小数第 1 位まで（四捨五入）。先に整数にしてから割るので、ちょうど半分の時も本物と同じ向きに丸まる */
const percent = (n: number, all: number) => Math.round((n * 1000) / all) / 10;

export function makeExams(T: (t: string) => Row[], school: string) {
  const papers = () => T('exam_papers').filter((p) => p.school_id === school && !p.is_deleted);
  const itemsOf = (paperId: number) => T('exam_items').filter((i) => i.paper_id === paperId);
  const master = (val: string) => T('master_tags').filter((m) => m.category === 'unit_medium' && m.val === val)[0];
  const teema = (unit: string) => TEEMA[unit] || [];
  /** 配点が確定している紙（配点の合計＝満点）だけを、正答率の計算に入れる */
  const fixed = (p: Row) => { const list = itemsOf(p.id); return list.length > 0 && total(list, 'points') === p.full_marks; };

  /** 1 つの問いが、どの軸に数えられるか（単元の合計・テーマ・テーマの無い問い・問題の型） */
  const axes = (i: Row) => {
    const out: { unit_val: string; kind: string; topic_key: string }[] = [];
    i.unit_vals.forEach((unit_val: string) => {
      out.push({ unit_val, kind: 'unit_total', topic_key: '' });
      const hit = teema(unit_val).filter((t) => i.topic_keys.includes(t.key));
      hit.forEach((t) => out.push({ unit_val, kind: 'topic', topic_key: t.key }));
      if (teema(unit_val).length && !hit.length) out.push({ unit_val, kind: 'orphan', topic_key: '' });
    });
    i.topic_keys.filter((t: string) => t.startsWith('型_')).forEach((t: string) => out.push({ unit_val: '', kind: 'type', topic_key: t }));
    return out;
  };
  /** 同じ軸の物をまとめる */
  const groups = <C extends Row>(cells: C[], more: (c: C) => string = () => '') => {
    const by = new Map<string, { unit_val: string; kind: string; topic_key: string; cells: C[] }>();
    cells.forEach((c) => axes(c.item).forEach((x) => {
      const key = [more(c), x.unit_val, x.kind, x.topic_key].join('\n');
      const g = by.get(key) || { ...x, cells: [] };
      g.cells.push(c);
      by.set(key, g);
    }));
    return Array.from(by.values());
  };
  const byAxis = (a: Row, b: Row) => Number(a.kind === 'type') - Number(b.kind === 'type') || byText(a.unit_val, b.unit_val)
    || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || byText(a.topic_key, b.topic_key);

  /** 画面の絞り込み（教科・年度・中学校・学年・回）。空の物は絞らない */
  const scope = (a: Row) => papers().filter((p) => p.subject_val === a.p_subject_val
    && (a.p_school_year == null || p.school_year === a.p_school_year)
    && (a.p_junior_high_id == null || p.junior_high_id === a.p_junior_high_id)
    && (a.p_grade == null || p.grade === a.p_grade) && (a.p_term == null || p.term === a.p_term));

  /** 答案 × 問い を 1 つずつ並べる（配点が確定した紙で、検算が通った答案だけ）。まちがえた物には失点が付く */
  const cellsOf = (list: Row[], studentId?: string) => {
    const lost = new Map(T('exam_answers').map((x) => [`${x.score_id}|${x.item_id}`, x.points_lost]));
    return list.filter(fixed).flatMap((paper) => {
      const items = itemsOf(paper.id);
      return T('exam_scores').filter((s) => s.paper_id === paper.id && s.school_id === school && !s.is_deleted
        && s.has_answer_sheet && s.verify_status === 'ok' && (studentId === undefined || s.student_id === studentId))
        .flatMap((score) => items.map((item) => ({ paper, score, item, lost: lost.get(`${score.id}|${item.id}`) as number | undefined })));
    });
  };
  type Cell = ReturnType<typeof cellsOf>[number];
  const wrongOf = (c: Cell[]) => c.filter((x) => x.lost !== undefined);
  /** まちがいのうち、部分点をもらえた物 */
  const partialOf = (c: Cell[]) => c.filter((x) => x.lost !== undefined && x.lost < x.item.points);
  /** 正答率。部分点は半分の正解として数える */
  const rateOf = (c: Cell[]) => percent(c.length - wrongOf(c).length + 0.5 * partialOf(c).length, c.length);
  /** 1 人ぶんの集計の列（単元ごとと、教科ごとで同じ） */
  const mine = (c: Cell[]) => ({
    papers: distinct(c.map((x) => x.paper.id)).length, cells_total: c.length, cells_wrong: wrongOf(c).length,
    points_total: c.reduce((n, x) => n + x.item.points, 0), points_lost: c.reduce((n, x) => n + (x.lost || 0), 0),
    correct_rate: rateOf(c), cells_partial: partialOf(c).length,
  });

  const rangeOf = (id: number) => {
    const r = T('exam_ranges').filter((x) => x.id === id && !x.is_deleted)[0];
    if (!r) throw new Error('range not found');
    return r;
  };
  const materials = (name: string) => (KYOUZAI_NASHI.includes(name) ? 0 : 1 + Math.floor(hash(`教材|${name}`) * 3));

  const fns = {
    /** 取り込んだテストの一覧 */
    papers: () => papers().map((p) => {
      const j = T('junior_highs').filter((x) => x.id === p.junior_high_id)[0], items = itemsOf(p.id);
      const points_sum = total(items, 'points');
      return {
        id: p.id, junior_high_id: p.junior_high_id, junior_high_name: j.name, junior_high_short: j.short_name,
        school_year: p.school_year, grade: p.grade, term: p.term, subject_val: p.subject_val, exam_date: p.exam_date,
        full_marks: p.full_marks, cells: items.length, points_sum,
        points_provisional: items.length > 0 && points_sum !== p.full_marks, viewpoint_max: p.viewpoint_max,
        vp_none_cells: items.filter((i) => i.viewpoint == null).length, answer_key_source: p.answer_key_source,
        scoring_marks: p.scoring_marks, grading_marks: p.grading_marks, test_range_raw: p.test_range_raw, note: p.note,
        school_average: p.school_average, source_dir: p.source_dir,
        stats_cells: T('exam_item_stats').filter((s) => items.some((i) => i.id === s.item_id)).length, sort: j.sort_order,
      };
    }).sort((a, b) => a.sort - b.sort || a.junior_high_id - b.junior_high_id || b.school_year - a.school_year
      || a.grade - b.grade || byText(a.term, b.term) || byText(a.subject_val, b.subject_val)),

    /** 何がどれだけ出題されたか（単元・テーマ・問題の型ごと） */
    topicRates: (a: Row) => {
      const list = scope(a);
      const cells = list.flatMap((p) => { const kari = !fixed(p); return itemsOf(p.id).map((item) => ({ item, kari })); });
      return groups(cells).map((g) => {
        const items = g.cells.map((c) => c.item), m = master(g.unit_val), i = teema(g.unit_val).findIndex((t) => t.key === g.topic_key);
        const row: Row = {
          unit_val: g.unit_val, unit_sort: m ? m.sort_order : null, unit_exists: g.kind === 'type' || !!m,
          has_topics: teema(g.unit_val).length > 0, kind: g.kind, topic_key: g.topic_key,
          topic_label: i >= 0 ? teema(g.unit_val)[i].label : '', topic_sort: g.kind === 'orphan' ? 999999 : i + 1,
          papers: distinct(items.map((x) => x.paper_id)).length, denom: list.length, cells: items.length,
          points: total(g.cells.filter((c) => !c.kari).map((c) => c.item), 'points'),
          cells_provisional: g.cells.filter((c) => c.kari).length, vp_none_cells: items.filter((x) => x.viewpoint == null).length,
          paper_ids: distinct(items.map((x) => x.paper_id)).sort((x, y) => x - y),
        };
        FORMATS.forEach(([col, name]) => { row[col] = items.filter((x) => x.format === name).length; });
        return row;
      }).sort((x, y) => Number(x.kind === 'type') - Number(y.kind === 'type') || (x.unit_sort ?? 1e9) - (y.unit_sort ?? 1e9)
        || byText(x.unit_val, y.unit_val) || KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind)
        || x.topic_sort - y.topic_sort || byText(x.topic_key, y.topic_key));
    },

    /** 塾の生徒が、どれだけ取れているか（軸は出題率と同じ） */
    studentRates: (a: Row) => {
      const list = scope(a), denom = list.filter(fixed).length;
      return groups(cellsOf(list)).map((g) => ({
        unit_val: g.unit_val, kind: g.kind, topic_key: g.topic_key,
        papers_scored: distinct(g.cells.map((c) => c.paper.id)).length, denom,
        students: distinct(g.cells.map((c) => c.score.student_id)).length, cells: distinct(g.cells.map((c) => c.item.id)).length,
        cells_total: g.cells.length, cells_correct: g.cells.length - wrongOf(g.cells).length, cells_wrong: wrongOf(g.cells).length,
        correct_rate: rateOf(g.cells), cells_partial: partialOf(g.cells).length,
      })).sort(byAxis);
    },

    /** 1 人ぶんの「落としやすい単元」 */
    studentUnits: (a: Row) => groups(cellsOf(papers(), a.p_student_id), (c) => c.paper.subject_val)
      .map((g) => ({ subject_val: g.cells[0].paper.subject_val as string, unit_val: g.unit_val, kind: g.kind, topic_key: g.topic_key, ...mine(g.cells) }))
      .sort((x, y) => byText(x.subject_val, y.subject_val) || byAxis(x, y)),

    /** 1 人ぶんの教科の合計と、単元の無い問い（漢字・単語など）の合計 */
    studentSubjects: (a: Row) => {
      const cells = cellsOf(papers(), a.p_student_id);
      return distinct(cells.map((c) => c.paper.subject_val as string)).sort(byText).flatMap((subject_val) => {
        const all = cells.filter((c) => c.paper.subject_val === subject_val);
        return [{ kind: 'subject_total', list: all }, { kind: 'no_unit', list: all.filter((c) => !c.item.unit_vals.length) }]
          .filter((g) => g.list.length).map((g) => ({ subject_val, unit_val: '', kind: g.kind, topic_key: '', ...mine(g.list) }));
      });
    },

    /** 同じ回のテスト範囲を、年度の古い順に */
    rangeHistory: (a: Row) => T('exam_ranges').filter((r) => !r.is_deleted && r.junior_high_id === a.p_junior_high_id
      && r.grade === a.p_grade && r.term === a.p_term && r.subject_val === a.p_subject_val)
      .sort((x, y) => x.school_year - y.school_year)
      .map((r) => ({
        range_id: r.id, school_year: r.school_year, range_raw: r.range_raw, entries: r.entries, unit_vals: r.unit_vals,
        page_count: r.page_count, resolve_status: r.resolve_status, paper_id: r.paper_id ?? null,
        item_count: r.paper_id == null ? null : itemsOf(r.paper_id).length,
      })),

    /** 範囲の分析。1 行目がページあたりの問いの数、2 行目からが単元ごとの教材の数と出題 */
    rangeAnalysis: (a: Row) => {
      const r = rangeOf(a.p_range_id), subject = papers().filter((p) => p.subject_val === r.subject_val);
      const all = T('exam_ranges').filter((x) => !x.is_deleted && x.subject_val === r.subject_val && subject.some((p) => p.id === x.paper_id));
      const past = all.filter((x) => x.junior_high_id === r.junior_high_id && x.grade === r.grade && x.term === r.term
        && x.school_year < r.school_year && x.page_count > 0);
      const cells = past.reduce((n, x) => n + itemsOf(x.paper_id).length, 0), pages = total(past, 'page_count');
      const per = (n: number, d: number) => (past.length && d ? Math.round((n * 100) / d) / 100 : null);
      const none = { unit_val: null, unit_label: null, unit_sort: null, material_count: null, topics: null,
                     appeared_papers: null, in_range_papers: null, formats: null, avg_points: null };
      const summary: Row = {
        kind: 'summary', ...none, page_count: r.page_count, past_ranges: past.length,
        past_cells: past.length ? Math.round((cells * 10) / past.length) / 10 : null,
        past_pages: past.length ? Math.round((pages * 10) / past.length) / 10 : null,
        past_density: per(cells, pages), expected_density: per(cells, past.length * (r.page_count || 0)),
      };
      const units = distinct(r.unit_vals as string[]).map((unit_val): Row => {
        const m = master(unit_val), list = teema(unit_val), label = m ? m.label : null;
        const inRange = all.filter((x) => x.unit_vals.includes(unit_val));
        const items = inRange.flatMap((x) => itemsOf(x.paper_id)).filter((i) => i.unit_vals.includes(unit_val));
        const scored = items.filter((i) => fixed(subject.filter((p) => p.id === i.paper_id)[0]));
        const topics = list.map((t) => ({
          topic_key: t.key, label: t.label, material_count: materials(t.label),
          appeared_papers: distinct(items.filter((i) => i.topic_keys.includes(t.key)).map((i) => i.paper_id)).length,
        }));
        const formats: Row = {};
        items.forEach((i) => { formats[i.format || '不明'] = (formats[i.format || '不明'] || 0) + 1; });
        return {
          kind: 'unit', unit_val, unit_label: label, unit_sort: m ? m.sort_order : null,
          material_count: (label ? materials(label) : 0) + total(topics, 'material_count'), topics,
          appeared_papers: distinct(items.map((i) => i.paper_id)).length, in_range_papers: inRange.length, formats,
          avg_points: scored.length ? Math.round((total(scored, 'points') * 10) / scored.length) / 10 : null,
          page_count: null, past_ranges: null, past_cells: null, past_pages: null, past_density: null, expected_density: null,
        };
      }).sort((x, y) => (x.unit_sort ?? 1e9) - (y.unit_sort ?? 1e9) || byText(x.unit_val, y.unit_val));
      return [summary, ...units];
    },

    /** 範囲に当たる過去の問い。同じ中学 → 同じ学年と回 → 新しい年度 → 学校の正答率が低い順 */
    rangeCandidates: (a: Row) => {
      const r = rangeOf(a.p_range_id), keys: string[] = r.topic_keys || [];
      // テーマで絞っている単元は、そのテーマの問いだけ。絞っていない単元は、全部の問い
      const open = (r.unit_vals || []).filter((u: string) => !teema(u).some((t) => keys.includes(t.key)));
      const rate = new Map(T('exam_item_stats').map((s) => [s.item_id, s.school_correct_rate as number]));
      const list = papers().filter((p) => p.subject_val === r.subject_val && p.id !== r.paper_id).flatMap((p) => itemsOf(p.id)
        .filter((i) => i.unit_vals.some((u: string) => open.includes(u)) || i.topic_keys.some((t: string) => keys.includes(t)))
        .map((i) => ({ p, i })));
      const oldest = Math.min(...list.map(({ p }) => p.school_year));
      return list.map(({ p, i }): Row => ({
        item_id: i.id, paper_id: p.id, junior_high: T('junior_highs').filter((j) => j.id === p.junior_high_id)[0].short_name,
        school_year: p.school_year, grade: p.grade, term: p.term, item_key: i.item_key, large_no: i.large_no, small_no: i.small_no,
        question_text: i.question_text, format: i.format, points: i.points, unit_vals: i.unit_vals, topic_keys: i.topic_keys,
        school_correct_rate: rate.get(i.id) ?? null, source_dir: p.source_dir, sort: i.sort_order,
        score: (p.junior_high_id === r.junior_high_id ? 3 : 0) + (p.grade === r.grade && p.term === r.term ? 2 : 0) + p.school_year - oldest,
      })).sort((x, y) => y.score - x.score || (x.school_correct_rate ?? 1e9) - (y.school_correct_rate ?? 1e9)
        || x.paper_id - y.paper_id || x.sort - y.sort).slice(0, Math.max(1, Math.min(a.p_limit ?? 100, 500)));
    },
  };
  return fns;
}
