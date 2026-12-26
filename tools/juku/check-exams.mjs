/* ------------------------------------------------------------------
   体験版の「テスト」の画面に入れた、架空のテスト 15 枚の検算（2026-12-26）。

     node tools/juku/check-exams.mjs

   ① 問題文の表（overlay/…/demo/examPapers.ts）が決まりどおりか。配点の合計は 100 点か
   ② 計算問題の答えが、計算し直した数と同じか
   ③ できた答案・観点別の点・学年平均・集計（exams.ts）が、別の数え方と同じか
   ④ 範囲と教科書のページ、総評とメモが、中身と食い違っていないか

   1 つでも合わなければ、何が合わないかを出して止まる。問題を足したり直したりしたら流す。
   build-juku.mjs からも呼ばれる。
   ------------------------------------------------------------------ */
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// demo/ の中の import は拡張子を書いていないので、.ts を補って読む（型は Node が外す）
registerHooks({
  resolve: (name, ctx, next) => next(/^\.\/\w+$/.test(name) && ctx.parentURL?.includes('/demo/') ? `${name}.ts` : name, ctx),
});
const DEMO = join(dirname(fileURLToPath(import.meta.url)), 'overlay/src/utils/supabase/demo');
const load = (f) => import(pathToFileURL(join(DEMO, f)).href);
const { KAMI } = await load('examPapers.ts');
const { TANGEN, TEEMA, TEN, KIMETA, SOUHYOU, readToi, readSource, examTables, makeExams, latestYear } = await load('exams.ts');

const dame = [];
let kazu = 0;
/** 1 つ確かめる。違えば、ためておいて最後にまとめて出す */
const same = (what, a, b) => {
  kazu++;
  if (JSON.stringify(a) !== JSON.stringify(b)) dame.push(`${what}：${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
};
const ok = (what, yes) => { kazu++; if (!yes) dame.push(what); };

/* ---------- ① 問題文の表 ---------- */
const FORMATS = ['選択', '用語', '記述', '計算', '作図', '抜き出し', '英作文', '証明', 'リスニング'];
const TYPES = {
  国語: ['漢字（読み）', '漢字（書き）', '語句・ことわざ・故事成語', '文法', '古典（古文・漢文）', '読解（記号・抜き出し）', '読解（記述）', '作文'],
  数学: ['計算', '数の性質・推論', '方程式・式の利用（文章題の立式）', '関数・グラフの読み取り', '図形（角度・長さ・面積）', '作図', '証明', '資料の活用・確率'],
  英語: ['単語・語形', '文法（選択・書きかえ）', '並べかえ', '英作文', '読解（本文）', 'リスニング'],
};
const toiOf = {};
for (const k of KAMI) {
  const na = `${k.id} ${k.subj}中${k.grade} ${k.term}`;
  k.toi.trim().split('\n').forEach((l) => ok(`${na}：列が 13 個でない「${l.slice(0, 30)}」`, l.split(' | ').length === 13));
  const tois = toiOf[k.id] = readToi(k);
  same(`${na} 配点の合計`, tois.reduce((n, t) => n + t.points, 0), 100);
  same(`${na} 問いの番号`, new Set(tois.map((t) => t.key)).size, tois.length);
  let [large, small] = [0, 0];
  for (const t of tois) {
    const w = `${na} ${t.key}`, s = Number(t.small.slice(1, -1));
    ok(`${w}：番号がとんでいる`, t.large === large ? s === small + 1 : t.large === large + 1 && s === 1);
    [large, small] = [t.large, s];
    ok(`${w}：形式「${t.format}」`, FORMATS.includes(t.format));
    ok(`${w}：観点`, t.viewpoint);
    ok(`${w}：段 ${t.level}`, [1, 2, 3, 4].includes(t.level));
    ok(`${w}：正答率 ${t.rate}`, t.rate === null || (t.rate > 0 && t.rate < 100));
    if (TYPES[k.subj]) ok(`${w}：型「${t.topic}」`, TYPES[k.subj].includes(t.topic));
    const unit = TANGEN.find((u) => u[0] === k.subj && u[1] === k.grade && u[2] === t.unit);
    ok(`${w}：単元「${t.unit}」が一覧に無い`, unit || (!t.unit && (k.subj === '国語' || k.subj === '英語')));
    const src = readSource(t.src);
    ok(`${w}：出どころ ${t.src}`, src.kind && (src.ref || ['初見', 'リスニング・作文など'].includes(src.kind)));
    // 教科書から出た問いのページは、その単元のページの中
    if (/^教科書/.test(src.kind)) ok(`${w}：教科書 p.${src.page} は「${t.unit}」の外`, unit && src.page >= unit[3] && src.page <= unit[4]);
    for (const m of t.misses) {
      ok(`${w}：まちがいの例が正答と同じ「${m.text}」`, m.text !== t.answer);
      ok(`${w}：部分点の失点 ${m.lost}`, m.lost > 0 && m.lost <= t.points);
    }
    ok(`${w}：まちがいの例が無い`, t.misses.length || t.rate === null);
  }
}

/* ---------- ② 計算し直す ---------- */
const z = (n) => { const r = Math.round(n * 1e6) / 1e6; return r < 0 ? `－${-r}` : `${r}`; };
const cut = (n) => (n < 0 ? `－${z(-n)}` : `＋${z(n)}`);
/** ax＋by＝c、dx＋ey＝f */
const renritsu = (a, b, c, d, e, f) => { const D = a * e - b * d; return [(c * e - b * f) / D, (a * f - c * d) / D]; };
const xy = (p) => `x＝${z(p[0])}、y＝${z(p[1])}`;
/** 式を x で動かして、左辺－右辺 が 0 になる x（一次方程式） */
const ichiji = (f) => -f(0) / (f(1) - f(0));
/** x²＋bx＋c＝0 の解 */
const niji = (b, c, a = 1) => { const r = Math.sqrt(b * b - 4 * a * c); return [(-b - r) / 2 / a, (-b + r) / 2 / a]; };
const line = (x1, y1, x2, y2) => { const m = (y2 - y1) / (x2 - x1); return `y＝${z(m)}x${cut(y1 - m * x1)}`; };
const ringo = renritsu(1, 1, 15, 120, 80, 1480), hashiru = renritsu(1, 1, 18, 60, 150, 1800)[1];
const ellM = ichiji((x) => 2 * x - 3 - (-x + 6)), origami = ichiji((x) => 4 * x + 15 - (5 * x - 12));
const kaeru = (18 - hashiru) * (60 - 150);

const KEISAN = {
  101: {
    '1-(1)': xy(renritsu(1, 1, 7, 1, -1, 1)), '1-(2)': xy(renritsu(2, 1, 8, 1, -1, 1)), '1-(3)': xy(renritsu(3, 2, 4, 1, -2, 4)),
    '1-(4)': xy(renritsu(-2, 1, -1, 3, 1, 9)), '1-(5)': xy(renritsu(0.2, 0.3, 1.3, 1, -1, -1)),
    '2-(2)': `${z(ringo[0])}個`, '2-(3)': `${z(renritsu(1, 1, 300, 1.05, 0.9, 294)[0] * 1.05)}人`,
    '3-(2)': z(4 * -2 - 1), '3-(3)': z((-2 * 1 + 3) - (-2 * 0 + 3)), '3-(4)': `${z(-2 * 3 + 3)}≦y≦${z(-2 * -1 + 3)}`,
    '3-(5)': line(1, -2, 2, -2 + 3), '4-(1)': `y＝－3x${cut(40)}`, '4-(2)': `${z((40 - 10) / 3)}分後`,
    '4-(3)': `${Math.floor(40 / 3)}分${z((40 / 3 - 13) * 60)}秒`,
  },
  104: {
    '1-(1)': z(2 * 3 + 5), '1-(2)': z(-3), '1-(3)': z(-3 * 2), '1-(5)': line(1, 5, 3, 1),
    '2-(1)': `2点 (0, ${z(2 * 0 - 3)})、(2, ${z(2 * 2 - 3)}) を通る直線`, '2-(2)': `(${z(ellM)}, ${z(2 * ellM - 3)})`,
    '2-(3)': `27/2 cm²（${z(((6 - -3) * ellM) / 2)}cm²）`, '3-(1)': `${z(hashiru)}分`, '3-(2)': `y＝150x${cut(kaeru)}`,
    '3-(3)': `${z((1200 - kaeru) / 150)}分後`, '4-(1)': '65°', '4-(2)': `${180 * (7 - 2)}°`, '4-(3)': `${360 / 12}°`, '4-(4)': `${48 + 67}°`,
  },
  108: {
    '1-(1)': `${3 + 2}a${cut(-5 + 8)}`, '1-(2)': `${4 - 1}x${cut(-3 + 7)}`, '1-(3)': `${3 * 2 - 2}x${cut(3 * -1 - 2 * 4)}`,
    '1-(4)': z((-3) ** 2 - 2 * -3), '1-(5)': `4x${cut(80 * 3)}（円）`, '2-(1)': `x＝${z(ichiji((x) => x - 8 + 3))}`,
    '2-(2)': `x＝${z(ichiji((x) => 4 * x + 3 - 19))}`, '2-(3)': `x＝${z(ichiji((x) => 7 * x - 4 - 2 * x - 11))}`,
    '2-(4)': `x＝${z(ichiji((x) => 2 * (x - 3) - 5 * x - 9))}`, '2-(5)': `x＝${z(ichiji((x) => (x + 1) / 3 - (x - 2) / 2))}`,
    '3-(2)': `${z(origami)}人`, '3-(3)': `${z(4 * origami + 15)}枚`, '3-(4)': `${z(ichiji((x) => 60 * (x + 10) - 160 * x))}分後`,
    '4-(1)': `${4 + 3 * (5 - 1)}本`, '4-(2)': `3n＋${4 - 3}（本）`, '4-(3)': `${Math.floor((100 - 1) / 3)}個`,
  },
  109: {
    '1-(1)': `x＝${z(ichiji((x) => 3 * x + 5 - 14))}`, '1-(2)': `x＝${z(ichiji((x) => 5 * x - 7 - 2 * x - 8))}`, '1-(3)': `x＝${z((12 * 3) / 4)}`,
    '1-(4)': `${z(renritsu(1, 1, 10, 130, 90, 1100)[0])}個`, '2-(1)': `y＝${z(-6 / 2)}x`, '2-(2)': z((-6 / 2) * -4),
    '2-(3)': `原点と点 (3, ${z((2 / 3) * 3)}) を通る直線`, '2-(4)': `y＝${3 * 4}/x`,
    '2-(5)': `${Array.from({ length: 12 }, (_, i) => i + 1).filter((n) => 12 % n === 0).length}個`, '3-(1)': `y＝${160 / 40}x`,
    '3-(2)': `${920 / (160 / 40)}枚`, '4-(2)': `${z((2 * 6 * 60) / 360)}πcm`, '4-(3)': `${z((36 * 60) / 360)}πcm²`,
  },
  111: {
    '1-(1)': `±${Math.sqrt(49)}`, '1-(2)': `${z((Math.sqrt(18) + Math.sqrt(8)) / Math.SQRT2)}√2`, '1-(3)': `${z(Math.sqrt(18) / Math.SQRT2)}√2`,
    '1-(4)': `${z(6 / Math.sqrt(3) / Math.sqrt(3))}√3`, '1-(5)': z((Math.sqrt(5) + 2) * (Math.sqrt(5) - 2)),
    '1-(6)': `${Array.from({ length: 20 }, (_, i) => i).filter((a) => Math.sqrt(a) > 3 && Math.sqrt(a) < 4).length}個`,
    '2-(1)': `x＝±${niji(0, -25)[1]}`, '2-(2)': `x＝${niji(-7, 0).map(z).join('、')}`, '2-(3)': `x＝${niji(4, -12).map(z).join('、')}`,
    '2-(4)': `x＝${niji(-10, 25)[0]}`, '2-(5)': `x＝(－5±√${5 * 5 - 4 * 2 * 1})/${2 * 2}`,
    '2-(6)': `a＝${z((8 - 4) / 2)}、もう 1つの解は ${z(-8 / 2)}`, '3-(2)': `${niji(3, -40)[1]}cm`,
    '3-(4)': `${z(niji(3, -10 - 60)[1])}m`, '3-(5)': z(niji(-3, -28)[1]),
  },
  112: {
    '1-(1)': `x＝${niji(-5, 6).map(z).join('、')}`, '1-(3)': `x＝(－3±√${3 * 3 + 4})/2`, '1-(4)': `${niji(1, -56)[1]} と ${niji(1, -56)[1] + 1}`,
    '2-(1)': `y＝${12 / 2 ** 2}x²`, '2-(2)': z(-2 * (-3) ** 2), '2-(3)': z((36 / 2 - 4 / 2) / (6 - 2)), '2-(4)': `0≦y≦${Math.max((-2) ** 2, 3 ** 2)}`,
    '2-(5)': niji(-1, -2).map((x) => `(${z(x)}, ${z(x * x)})`).join('、'), '2-(6)': `${z((2 * (niji(-1, -2)[1] - niji(-1, -2)[0])) / 2)}cm²`,
    '3-(1)': `${2 ** 2}：${3 ** 2}`, '3-(2)': `${(6 * (4 + 6)) / 4}cm`, '3-(4)': `18/5 cm（${z((6 * 6) / 10)}cm）`,
    '4-(1)': `${z((1.6 / 2) * 15)}m`, '4-(2)': `${z(8 * (60 / 40) ** 2)}m`,
  },
  102: { '2-(6)': `${(12 - 4).toFixed(1)}g` },
  106: { '1-(4)': `${1000 * 100}Pa`, '1-(5)': `${z(40 / 0.02)}Pa`, '2-(3)': `${Math.round((12.8 / 17.3) * 100)}%`, '2-(4)': `${z(12.8 - 9.4)}g` },
  110: { '2-(2)': `${(20 / (80 + 20)) * 100}%`, '2-(3)': `${z(200 * 0.05)}g`, '2-(6)': `${z(100 - 31.6)}g`, '4-(1)': `${54 / 20}g/cm³` },
  113: { '1-(1)': `${z(4 / (5 / 50))}cm/s`, '2-(1)': `${(5000 / 100) * 2}J`, '2-(2)': `${((5000 / 100) * 2) / 4}W` },
  114: { '1-(2)': `${z(6 / 20)}A`, '1-(3)': `${10 + 15}Ω`, '1-(4)': `${z(1 / (1 / 20 + 1 / 30))}Ω`, '2-(1)': `${500 / 100}A`, '2-(2)': `${6 * 2 * 5 * 60}J` },
  115: { '1-(2)': `${z(15 * 0.4)}V`, '1-(3)': `${z(9 / 0.3)}Ω`, '1-(4)': `${z(0.8 - 0.3)}A`, '2-(2)': `${800 * 10 * 60}J` },
};
// 数で答える問いは、上のどれかで必ず計算し直してある（作図・証明・言葉で答える物と、下の一覧だけ別）
const KOTOBA = ['101 2-(1)', '101 3-(1)', '104 1-(4)', '106 2-(2)', '108 3-(1)', '111 3-(1)', '112 1-(2)', '113 2-(3)'];
for (const k of KAMI) for (const t of toiOf[k.id]) {
  const calc = KEISAN[k.id]?.[t.key];
  if (calc !== undefined) same(`${k.id} ${t.key} の答え`, t.answer, calc);
  else ok(`${k.id} ${t.key}：計算の答えを確かめていない「${t.answer}」`, t.format !== '計算' || KOTOBA.includes(`${k.id} ${t.key}`));
}
same('101 2-(1) の式', toiOf[101].find((t) => t.key === '2-(1)').answer, 'x＋y＝15、120x＋80y＝1480');
same('106 2-(2) 飽和水蒸気量が 12.8g の温度', toiOf[106].find((t) => t.key === '2-(2)').answer, '15℃');
same('104 1-(4)', toiOf[104].find((t) => t.key === '1-(4)').answer, '傾き ½、切片 －3');
same('112 1-(2)', toiOf[112].find((t) => t.key === '1-(2)').answer, 'x＝3±√7');

/* ---------- ③ できた表と集計 ---------- */
const { tangen, tables } = examTables('demo');
tables.master_tags = tangen.map((u) => ({ ...u, category: 'unit_medium' }));
const E = makeExams((t) => tables[t] || (tables[t] = []), 'demo');
const { exam_papers, exam_items, exam_scores, exam_answers, exam_answer_levels, exam_answer_notes, exam_ranges } = tables;
const r1 = (n) => Math.round(Number(`${n.toFixed(9)}`) * 10) / 10;

for (const t of ['exam_papers', 'exam_items', 'exam_scores', 'exam_answers', 'exam_answer_levels', 'exam_answer_notes', 'exam_ranges', 'exam_item_sources']) {
  same(`${t} の番号が重ならない`, new Set(tables[t].map((r) => r.id)).size, tables[t].length);
}
same('単元の並びの番号が重ならない', new Set(tangen.map((u) => u.sort_order)).size, tangen.length);
for (const p of exam_papers) {
  same(`${p.id} 観点の満点`, Object.values(p.viewpoint_max).reduce((a, b) => a + b, 0), 100);
  const d = new Date(`${p.exam_date}T12:00:00`);
  ok(`${p.id} 実施日 ${p.exam_date} が平日でない・これから先の日`, d.getDay() % 6 && d < new Date());
}
for (const s of exam_scores) {
  const w = `${s.student_id} ${s.paper_id}`, ans = exam_answers.filter((a) => a.score_id === s.id);
  same(`${w} つないだ答案`, s.exam_answers.length, ans.length);
  if (!s.has_answer_sheet) { ok(`${w} 点数だけの回に答案がある`, !ans.length && s.score > 0); continue; }
  same(`${w} 点数＝満点－失点`, s.score, 100 - ans.reduce((n, a) => n + a.points_lost, 0));
  same(`${w} 観点別の合計`, Object.values(s.viewpoint_scores).reduce((a, b) => a + b, 0), s.score);
  ans.forEach((a) => {
    const i = exam_items.find((x) => x.id === a.item_id);
    ok(`${w} ${i?.item_key} 失点`, i && i.paper_id === s.paper_id && a.points_lost > 0 && a.points_lost <= i.points);
    ok(`${w} ${i?.item_key} 段`, exam_answer_levels.some((l) => l.score_id === s.id && l.item_id === a.item_id));
  });
}
for (const s of exam_scores) ok(`${s.student_id} ${s.paper_id}：点数 ${s.score} が目安の ${TEN[s.student_id][s.paper_id]} から離れている`,
  Math.abs(s.score - TEN[s.student_id][s.paper_id]) <= 3);
const sheetOf = (key) => exam_scores.find((s) => `${s.student_id}|${s.paper_id}` === key);
for (const [key, list] of Object.entries(KIMETA)) same(`手で決めた答案 ${key}`,
  Object.fromEntries(sheetOf(key).exam_answers.map((a) => [exam_items.find((i) => i.id === a.item_id).item_key, a.written_answer])), list);
for (const key of Object.keys(SOUHYOU)) ok(`総評 ${key} の答案が無い`, sheetOf(key)?.has_answer_sheet);
for (const n of exam_answer_notes) {
  ok(`メモ：${n.student_id} の ${n.item_id} は落としていない`, exam_answers.some((a) => a.item_id === n.item_id
    && exam_scores.find((s) => s.id === a.score_id).student_id === n.student_id));
}

// 集計を、答案の表から直に数え直した物と比べる
const sheets = exam_scores.filter((s) => s.has_answer_sheet);
for (const subj of ['国語', '数学', '理科', '社会', '英語']) for (const p_grade of [null, 1, 2, 3]) {
  const a = { p_subject_val: `教科_${subj}`, p_school_year: null, p_junior_high_id: null, p_grade, p_term: null };
  const ps = exam_papers.filter((p) => p.subject_val === a.p_subject_val && (p_grade === null || p.grade === p_grade));
  const its = exam_items.filter((i) => ps.some((p) => p.id === i.paper_id));
  const rows = E.topicRates(a), rates = E.studentRates(a), w = `${subj} 学年 ${p_grade ?? 'すべて'}`;
  same(`${w} 単元の欄の合計`, rows.filter((r) => r.kind === 'unit_total').reduce((n, r) => n + r.cells, 0), its.filter((i) => i.unit_vals.length).length);
  same(`${w} テーマか型の欄の合計`, rows.filter((r) => r.kind === 'topic' || r.kind === 'type').reduce((n, r) => n + r.cells, 0), its.length);
  same(`${w} テーマの無い欄`, rows.filter((r) => r.kind === 'orphan').length, 0);
  for (const r of rows) {
    const hit = (i) => (r.kind === 'type' ? i.topic_keys.includes(r.topic_key)
      : i.unit_vals.includes(r.unit_val) && (r.kind === 'unit_total' || i.topic_keys.includes(r.topic_key)));
    const list = its.filter(hit), na = `${w} ${r.unit_val}${r.topic_key}`;
    same(`${na} 回・分母・欄・点`, [r.papers, r.denom, r.cells, r.points],
      [new Set(list.map((i) => i.paper_id)).size, ps.length, list.length, list.reduce((n, i) => n + i.points, 0)]);
    same(`${na} 形式の合計`, Object.keys(r).filter((c) => c.startsWith('fmt_')).reduce((n, c) => n + r[c], 0), r.cells);
    let [all, toreta] = [0, 0];
    for (const s of sheets) for (const i of list) if (i.paper_id === s.paper_id) {
      const x = exam_answers.find((y) => y.score_id === s.id && y.item_id === i.id);
      all++; toreta += !x ? 1 : x.points_lost < i.points ? 0.5 : 0;
    }
    const sr = rates.find((x) => x.kind === r.kind && x.unit_val === r.unit_val && x.topic_key === r.topic_key);
    if (all) same(`${na} 塾生正答率`, [sr.cells_total, sr.correct_rate], [all, r1((toreta / all) * 100)]);
    else same(`${na} 答案の無い軸`, sr, undefined);
  }
}
for (const name of new Set(exam_scores.map((s) => s.student_id))) {
  const [units, subjects] = [E.studentUnits({ p_student_id: name }), E.studentSubjects({ p_student_id: name })];
  for (const s of subjects.filter((x) => x.kind === 'subject_total')) {
    const mine = sheets.filter((x) => x.student_id === name && x.exam_papers.subject_val === s.subject_val);
    same(`${name} ${s.subject_val} 失点の合計`, s.points_lost, mine.reduce((n, x) => n + 100 - x.score, 0));
    same(`${name} ${s.subject_val} 満点の合計`, s.points_total, mine.length * 100);
    const lost = (kind) => units.filter((u) => u.subject_val === s.subject_val && u.kind === kind).reduce((n, u) => n + u.points_lost, 0);
    const none = subjects.find((x) => x.subject_val === s.subject_val && x.kind === 'no_unit');
    same(`${name} ${s.subject_val} 単元ごとの失点の合計`, lost('unit_total') + (none ? none.points_lost : 0), s.points_lost);
  }
}

/* ---------- ④ 範囲 ---------- */
const nendo = latestYear();
for (const r of exam_ranges) {
  const w = `範囲 ${r.id}（${r.school_year} 中${r.grade} ${r.term} ${r.subject_val}）`;
  ok(`${w}：単元が無い`, r.unit_vals.length && r.page_count > 0);
  // 原文に書いた数字と、行に分けた数字が同じか
  const nums = (s) => (s.match(/p\.(\d+)/g) || []).map((x) => Number(x.slice(2))).sort((a, b) => a - b);
  same(`${w} 原文のページ`, nums(r.range_raw), r.entries.flatMap((e) => [e.from, e.to]).filter((n) => n != null).sort((a, b) => a - b));
  if (!r.paper_id) continue;
  const p = exam_papers.find((x) => x.id === r.paper_id);
  same(`${w} 紙と同じ回`, [p.junior_high_id, p.school_year, p.grade, p.term, p.subject_val], [r.junior_high_id, r.school_year, r.grade, r.term, r.subject_val]);
  const units = [...new Set(exam_items.filter((i) => i.paper_id === p.id).flatMap((i) => i.unit_vals))].sort();
  same(`${w} 単元＝出た単元`, r.unit_vals, units);
  // ワークと教科書から出た問いは、範囲のページの中
  const inside = (kind, n) => r.entries.some((e) => e.kind === kind && e.from <= n && n <= e.to);
  toiOf[p.id].map((t) => readSource(t.src)).forEach((s) => {
    if (s.kind === '学校ワーク') ok(`${w}：ワーク p.${s.page} が範囲の外`, inside('workbook', s.page));
    if (/^教科書/.test(s.kind)) ok(`${w}：教科書 p.${s.page} が範囲の外`, inside('pages', s.page));
  });
  const sum = E.rangeAnalysis({ p_range_id: r.id });
  same(`${w} 分析の行`, sum.length, r.unit_vals.length + 1);
  same(`${w} 分析の欄`, sum.slice(1).every((u) => u.appeared_papers >= 1 && u.appeared_papers <= u.in_range_papers), true);
}
same('紙の無い範囲は 1 つ（これから受ける回）', exam_ranges.filter((r) => !r.paper_id).map((r) => [r.school_year, r.term]), [[nendo, '学年末']]);
same('どの紙にも範囲がある', KAMI.filter((k) => !exam_ranges.some((r) => r.paper_id === k.id)).length, 0);
const tsugi = exam_ranges.find((r) => !r.paper_id), kouho = E.rangeCandidates({ p_range_id: tsugi.id, p_limit: 300 });
same('次のテストの候補＝去年とおととしの同じ回の全部の欄', kouho.length, toiOf[114].length + toiOf[115].length);
ok('候補の並び', kouho.every((c, i) => !i || kouho[i - 1].score >= c.score));
ok('テーマが 1 つも無い理科・社会の単元', TANGEN.filter((u) => u[0] === '理科' || u[0] === '社会').every((u) => TEEMA[`単元_${u[2]}(中${u[1]})`]?.length));

if (dame.length) {
  console.error(`× 合わない所が ${dame.length} か所あります。\n  ${dame.slice(0, 40).join('\n  ')}`);
  process.exit(1);
}
console.log(`   架空のテスト ${KAMI.length} 枚・${exam_items.length} 問・答案 ${sheets.length} 枚の検算：${kazu} か所すべて合っています`);
