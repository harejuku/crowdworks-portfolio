/* ------------------------------------------------------------------
   習得モードの「何回目か」と、やり直し（リセット）。2026-12-26 に体験版へ足した。

   生徒の「もう一度習得する」と、先生の「リセット」で消えるのは、その生徒の、そのコースの
   「習得ずみ」とクリアの記録だけ。順位表の自己ベストと、解いた記録は残り、
   何回目だったかと、そこまでの累計ミスが student_mastery_rounds に積まれる。
   何を消して何を残すかは、本物と同じで、画面ではなくこちら（データベースの側）が決める。
   ------------------------------------------------------------------ */
import type { DemoStore, Row } from './engine';

type Done = { miss_total: number; completed_at: string; clear_time: number };

export function makeMastery(store: DemoStore, T: (t: string) => Row[], school: string) {
  const time = (at: any) => new Date(at).getTime();
  const missOf = (list: Row[]) => list.reduce((n, r) => n + (Number(r.miss_count) || 0), 0);
  const own = (t: string, name: string, courseId: number) =>
    T(t).filter((r) => r.school_id === school && r.student_id === name && Number(r.course_menu_id) === courseId);
  const drop = (t: string, gone: Row[]) => { store.tables[t] = T(t).filter((r) => gone.indexOf(r) < 0); };

  /** 覚える語の id。習得モードのコースでなければ空 */
  const wordsOf = (courseId: number): string[] => {
    const c = T('course_menus').filter((x) => x.school_id === school && Number(x.id) === courseId)[0];
    return c && (c.quiz_settings || {}).mastery_mode === true ? (c.fixed_question_ids || []).map(String) : [];
  };

  /** 回の履歴（古い順）。いちばん後ろが今の回。1 回目を覚え切るまでは、行が無い */
  const rounds = (name: string, courseId: number) =>
    own('student_mastery_rounds', name, courseId).sort((x, y) => x.round_no - y.round_no);
  const current = (name: string, courseId: number): Row | undefined => rounds(name, courseId).pop();
  const begin = (name: string, courseId: number, no: number, at: number): Row => {
    const r = { school_id: school, student_id: name, course_menu_id: courseId, round_no: no,
                started_at: new Date(at).toISOString(), completed_at: null, miss_total: null };
    T('student_mastery_rounds').push(r);
    return r;
  };

  /** 今の回に解いた記録 */
  const plays = (name: string, courseId: number) => {
    const r = current(name, courseId);
    return T('exam_results').filter((e) => e.school_id === school && e.student_id === name
      && e.subject_mode === `dyn_${courseId}` && (!r || time(e.created_at) >= time(r.started_at)));
  };

  /** 今の回で全部の語を覚え切っていれば、そこまでの累計ミス。1 語でもまだなら null */
  const done = (name: string, courseId: number): Done | null => {
    const words = wordsOf(courseId);
    const got = own('student_word_mastery', name, courseId)
      .filter((w) => w.is_mastered && words.indexOf(String(w.question_id)) >= 0);
    const ids = got.map((w) => String(w.question_id));
    if (!words.length || words.some((id) => ids.indexOf(id) < 0)) return null;
    // 最後の語を覚えた回の記録まで数える（その後の復習のミスは入れない）
    const last = Math.max(...got.map((w) => time(w.updated_at)));
    const list = plays(name, courseId);
    const goal = list.filter((e) => time(e.created_at) >= last)
      .sort((x, y) => time(x.created_at) - time(y.created_at) || x.id - y.id)[0];
    const until = goal ? time(goal.created_at) : last;
    return { miss_total: missOf(list.filter((e) => time(e.created_at) <= until)),
             completed_at: new Date(until).toISOString(), clear_time: goal ? Number(goal.clear_time) || 0 : 0 };
  };

  return {
    rounds: (name: string, courseId: number) => rounds(name, courseId)
      .map((r) => ({ round_no: r.round_no, started_at: r.started_at, completed_at: r.completed_at, miss_total: r.miss_total })),

    /** 先生の分析の画面。その生徒の、全部のコースの履歴 */
    allRounds: (name: string) => T('student_mastery_rounds')
      .filter((r) => r.school_id === school && r.student_id === name)
      .sort((x, y) => x.course_menu_id - y.course_menu_id || x.round_no - y.round_no)
      .map((r) => ({ course_menu_id: r.course_menu_id, round_no: r.round_no, started_at: r.started_at,
                     completed_at: r.completed_at, miss_total: r.miss_total })),

    /** 結果の画面の「ここまでのミス 累計 n回」。覚え切った回は、覚え切るまでの数 */
    missTotal: (name: string, courseId: number) => {
      const d = done(name, courseId);
      return d ? d.miss_total : missOf(plays(name, courseId));
    },

    /** 覚え切った回を履歴に残し、累計ミスが今までで一番少なければ、順位表の自己ベストを入れ替える */
    ranking: (name: string, courseId: number) => {
      if (!wordsOf(courseId).length) return { status: 'not_mastery' };
      const d = done(name, courseId);
      if (!d) return { status: 'not_complete' };
      const r = current(name, courseId) || begin(name, courseId, 1, 0);
      if (!r.completed_at) Object.assign(r, { completed_at: d.completed_at, miss_total: d.miss_total });

      const mode = `dyn_${courseId}`;
      const mine = T('rankings').filter((x) => x.school_id === school && x.mode_id === mode && x.student_name === name);
      const best = mine.length ? Math.min(...mine.map((x) => Number(x.miss_count) || 0)) : null;
      if (best === null || d.miss_total < best) {
        drop('rankings', mine);
        const list = T('rankings');
        list.push({ id: list.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1, school_id: school,
                    mode_id: mode, student_name: name, clear_time: d.clear_time, miss_count: d.miss_total,
                    created_at: d.completed_at });
      }
      store.commit();
      if (best === null) return { status: 'inserted', miss_count: d.miss_total };
      return d.miss_total < best ? { status: 'updated', miss_count: d.miss_total, previous: best }
        : { status: 'kept', miss_count: best };
    },

    /** やり直し。今の回を閉じて、次の回を始める */
    reset: (name: string, courseId: number) => {
      if (!wordsOf(courseId).length) return { status: 'not_mastery' };
      const r = current(name, courseId) || begin(name, courseId, 1, 0);
      const d = done(name, courseId);
      const miss = d ? d.miss_total : missOf(plays(name, courseId));
      if (!r.completed_at) r.completed_at = d ? d.completed_at : new Date().toISOString();
      if (r.miss_total === null) r.miss_total = miss;
      drop('student_word_mastery', own('student_word_mastery', name, courseId));
      drop('student_progress', own('student_progress', name, courseId));
      begin(name, courseId, r.round_no + 1, Date.now());
      store.commit();
      return { status: 'ok', round_no: r.round_no + 1, closed_round_no: r.round_no, closed_miss_total: miss };
    },
  };
}
