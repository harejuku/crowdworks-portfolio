/* ------------------------------------------------------------------
   データベース側の関数（RPC）を、同じ答えを返すように JavaScript で書き直したもの。

   本物はこれらを PostgreSQL の関数として持っていて、
   「どの塾の生徒か」をログイン情報から導いて自分の行だけを触る、という守りを
   データベースの側でかけている（画面のコードを直しても抜けられない作り）。
   体験版はブラウザの中だけで動くので守りの意味は無いが、
   **返す値の形と計算のしかたは本物と同じ**にしてある。
   ------------------------------------------------------------------ */
import type { DemoStore, Row } from './engine';
import { SCHOOL } from './seed';
import { makeExams } from './exams';
import { makeBattles } from './battle';
import { makeMastery } from './mastery';

const day = 24 * 60 * 60 * 1000;

function rows(store: DemoStore, t: string): Row[] {
  if (!store.tables[t]) store.tables[t] = [];
  return store.tables[t];
}
function today() { return new Date(); }
function isoDate(d: Date) {
  const p = (n: number) => ('0' + n).slice(-2);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function nextId(list: Row[]): number {
  return list.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
}

export function makeRpc(store: DemoStore, session: { school: string }) {
  const T = (t: string) => rows(store, t);
  const exams = makeExams(T, session.school);
  const battles = makeBattles(store, T, session.school);
  const mastery = makeMastery(store, T, session.school);
  const mine = (t: string, studentId: string) =>
    T(t).filter((r) => r.school_id === session.school && r.student_id === studentId);

  /** 本番の鍵・教室の印と同じ、16進32文字のでたらめ（この形でないと画面が覚えない） */
  const hex32 = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => ('0' + b.toString(16)).slice(-2)).join('');
  /* 生徒の入口の鍵を作る。体験版のデータは端末ごとに別々なので、QR を別のスマホで読んでも
     同じ生徒に入れるよう、頭の2文字に名簿の番号（sd0〜sd7）を入れる（本番の鍵に、こういう意味は無い）。
     見学者が足した生徒は番号が無い（ff）＝足した端末の中だけで引ける */
  const issueKey = (r: Row): string => {
    const seat = /^sd(\d+)$/.exec(String(r.id));
    r.student_key = ('0' + (seat ? Number(seat[1]) : 255).toString(16)).slice(-2) + hex32().slice(2);
    store.commit();
    return r.student_key;
  };

  const fns: Record<string, (a: any) => any> = {

    /* ---------- 入口 ---------- */
    is_admin: () => true,
    session_school_id: () => session.school,

    student_read_login: (a) => {
      const name = String(a.p_name || '').replace(/\s+/g, '');
      const dir = T('student_directory').filter((r) => r.school_id === session.school);
      if (dir.some((r) => r.student_id === name)) return [{ status: 'ok', student_id: name }];
      // 別名タグ（alias_◯◯）でも引ける。2人に同じ別名が付いていたら決められないので弾く
      const alias = 'alias_' + name;
      const hit = dir.filter((r) => (r.tags || []).indexOf(alias) >= 0);
      if (hit.length > 1) return [{ status: 'alias_ambiguous', student_id: null }];
      if (hit.length === 1) return [{ status: 'ok', student_id: hit[0].student_id }];
      return [{ status: 'not_found', student_id: null }];
    },

    /* ---------- 持ち点・ログインボーナス ---------- */
    student_read_points: (a) => {
      const r = mine('student_directory', a.p_student_id)[0];
      return r ? { points: r.points || 0, granted: false } : null;
    },

    student_write_login_bonus: (a) => {
      const r = mine('student_directory', a.p_student_id)[0];
      if (!r) return null;
      const last = r.last_login_bonus_at ? new Date(r.last_login_bonus_at) : null;
      const same = last && isoDate(last) === isoDate(today());
      if (same) return { points: r.points || 0, granted: false };
      r.points = (r.points || 0) + 1;
      r.last_login_bonus_at = new Date().toISOString();
      store.commit();
      return { points: r.points, granted: true };
    },

    /* ---------- 進み具合 ---------- */
    student_read_progress: (a) =>
      mine('student_progress', a.p_student_id)
        .filter((r) => r.is_cleared === true)
        .map((r) => ({
          course_menu_id: r.course_menu_id, created_at: r.created_at,
          clear_time: r.clear_time, miss_count: r.miss_count,
          clears_since_unlock: r.clears_since_unlock,
        })),

    /**
     * 1回ぶんの結果を書く。習得モードは「出題語を全部おぼえたか」を
     * ここで突き合わせてクリア判定する（画面からの申告は信用しない）。
     */
    student_write_progress: (a) => {
      const sid = a.p_student_id;
      const cid = Number(a.p_course_menu_id);
      const list = T('student_progress');
      const prog = list.filter((r) => r.school_id === session.school && r.student_id === sid
                                   && Number(r.course_menu_id) === cid)[0];

      if (!a.p_win) {
        // 失敗した回は連続クリア数を0に戻すだけ。未クリアのコースに行は作らない
        if (prog) { prog.clears_since_unlock = 0; store.commit(); }
        return { clears_since_unlock: 0, cleared: false };
      }

      let allOk = true;
      if (a.p_is_mastery) {
        const course = T('course_menus').filter((c) => c.school_id === session.school && c.id === cid)[0];
        const fixed: string[] = (course && course.fixed_question_ids) || [];
        const mastered = T('student_word_mastery').filter(
          (w) => w.school_id === session.school && w.student_id === sid
              && Number(w.course_menu_id) === cid && w.is_mastered);
        if (fixed.length > 0) {
          const set = new Set(mastered.map((w) => String(w.question_id)));
          allOk = fixed.every((id) => set.has(String(id)));
        } else {
          allOk = mastered.length >= (a.p_played_count || 0);
        }
      }

      // 一度クリアしたら解放は維持する（あとで1語が未習得に戻っても再ロックしない）
      const cleared = allOk || !!(prog && prog.is_cleared);

      // ベストタイム・ベストミスは悪化しても既存を残す（同着も既存を優先）
      let bestTime = a.p_final_time, bestMiss = a.p_final_miss;
      if (prog && prog.clear_time != null && Number(prog.clear_time) <= Number(a.p_final_time)) {
        bestTime = prog.clear_time;
        bestMiss = prog.miss_count != null ? prog.miss_count : a.p_final_miss;
      }
      const clears = ((prog && prog.clears_since_unlock) || 0) + 1;

      if (prog) {
        Object.assign(prog, { is_cleared: cleared, clear_time: bestTime,
                              miss_count: bestMiss, clears_since_unlock: clears });
      } else {
        list.push({ id: nextId(list), school_id: session.school, student_id: sid,
                    course_menu_id: cid, is_cleared: cleared, clear_time: bestTime,
                    miss_count: bestMiss, clears_since_unlock: clears,
                    created_at: new Date().toISOString() });
      }
      store.commit();
      return { clears_since_unlock: clears, cleared };
    },

    student_write_mastery_cleared: (a) => {
      const list = T('student_progress');
      const cid = Number(a.p_course_menu_id);
      const prog = list.filter((r) => r.school_id === session.school
                                   && r.student_id === a.p_student_id
                                   && Number(r.course_menu_id) === cid)[0];
      if (prog) { prog.is_cleared = true; }
      else {
        list.push({ id: nextId(list), school_id: session.school, student_id: a.p_student_id,
                    course_menu_id: cid, is_cleared: true, clear_time: null, miss_count: null,
                    clears_since_unlock: 1, created_at: new Date().toISOString() });
      }
      store.commit();
      return 'ok';
    },

    /* ---------- 順位表 ---------- */
    student_write_ranking: (a) => {
      if (a.p_mode_id === 'weakness') return 'skipped';   // 弱点特訓は順位表に載せない
      const list = T('rankings');
      const same = list.filter((r) => r.school_id === session.school
                                   && r.mode_id === a.p_mode_id
                                   && r.student_name === a.p_student_id);
      const best = same.reduce((m, r) => Math.min(m, Number(r.clear_time)), Infinity);
      if (same.length && Number(a.p_clear_time) >= best) return 'kept';   // 自己ベスト未更新

      // 自分の行だけを消してから入れ直す（塾ぜんぶを消せないようにするのが本物の要点）
      store.tables['rankings'] = list.filter((r) => !(r.school_id === session.school
                                                   && r.mode_id === a.p_mode_id
                                                   && r.student_name === a.p_student_id));
      store.tables['rankings'].push({
        id: nextId(list), school_id: session.school, mode_id: a.p_mode_id,
        student_name: a.p_student_id, clear_time: a.p_clear_time,
        miss_count: a.p_miss_count, created_at: new Date().toISOString(),
      });
      store.commit();
      return 'ok';
    },

    /* ---------- まちがえた記録 ---------- */
    student_write_mistake: (a) => {
      const list = T('student_mistakes');
      const hit = list.filter((r) => r.school_id === session.school
                                  && r.student_id === a.p_student_id
                                  && String(r.question_id) === String(a.p_question_id))[0];
      if (hit) {
        hit.mistake_count = (hit.mistake_count || 0) + 1;
        hit.last_wrong_answer = a.p_answer || '';
        hit.is_cleared = false;
        hit.created_at = new Date().toISOString();
      } else {
        list.push({ id: nextId(list), school_id: session.school, student_id: a.p_student_id,
                    question_id: a.p_question_id, mistake_count: 1, wrong_history: [],
                    last_wrong_answer: a.p_answer || '', is_cleared: false,
                    created_at: new Date().toISOString() });
      }
      store.commit();
      return 'ok';
    },

    student_write_mistake_cleared: (a) => {
      mine('student_mistakes', a.p_student_id)
        .filter((r) => String(r.question_id) === String(a.p_question_id))
        .forEach((r) => { r.is_cleared = true; });
      store.commit();
      return 'ok';
    },

    /** 復習ボックス。まちがえた扱いにはせず、出題対象にだけ入れる */
    student_write_review_box: (a) => {
      const list = T('student_mistakes');
      const hit = list.filter((r) => r.school_id === session.school
                                  && r.student_id === a.p_student_id
                                  && String(r.question_id) === String(a.p_question_id))[0];
      if (hit) { hit.is_cleared = false; hit.created_at = new Date().toISOString(); }
      else {
        list.push({ id: nextId(list), school_id: session.school, student_id: a.p_student_id,
                    question_id: a.p_question_id, mistake_count: 0, wrong_history: [],
                    last_wrong_answer: '', is_cleared: false,
                    created_at: new Date().toISOString() });
      }
      store.commit();
      return 'ok';
    },

    student_read_weakness_ids: (a) => {
      const limit = a.p_limit == null ? 500 : a.p_limit;
      const list = mine('student_mistakes', a.p_student_id)
        .filter((r) => r.is_cleared === false)
        .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))
        .slice(0, Math.max(limit, 0));
      const seen = new Set<string>();
      const out: string[] = [];
      list.forEach((r) => {
        const id = String(r.question_id);
        if (!seen.has(id)) { seen.add(id); out.push(id); }
      });
      return out;
    },

    /* ---------- 英単語の習得 ---------- */
    student_read_word_mastery: (a) => {
      const list = T('student_word_mastery').filter(
        (w) => w.school_id === session.school && w.student_id === a.p_student_id && w.is_mastered
            && (a.p_course_menu_id == null || Number(w.course_menu_id) === Number(a.p_course_menu_id)));
      const byCourse: Record<string, string[]> = {};
      list.forEach((w) => {
        const k = String(w.course_menu_id);
        (byCourse[k] = byCourse[k] || []).push(String(w.question_id));
      });
      return Object.keys(byCourse).map((k) => ({
        course_menu_id: Number(k),
        question_ids: byCourse[k].slice().sort(),
      }));
    },

    /**
     * 速答が続いた語を「習得」にする。
     * しきい値（何秒以内・何回連続）はコース側の設定から画面が渡してくる。
     */
    student_write_word_mastery: (a) => {
      const list = T('student_word_mastery');
      const hit = list.filter((w) => w.school_id === session.school
                                  && w.student_id === a.p_student_id
                                  && Number(w.course_menu_id) === Number(a.p_course_menu_id)
                                  && String(w.question_id) === String(a.p_question_id))[0];
      const streakNeeded = Math.max(1, Number(a.p_threshold) || 2);
      if (hit) {
        hit.fast_streak = a.p_is_fast ? (hit.fast_streak || 0) + 1 : 0;
        hit.last_time_ms = a.p_elapsed_ms;
        hit.updated_at = new Date().toISOString();
        if (hit.fast_streak >= streakNeeded) hit.is_mastered = true;
      } else {
        const streak = a.p_is_fast ? 1 : 0;
        list.push({ school_id: session.school, student_id: a.p_student_id,
                    course_menu_id: Number(a.p_course_menu_id), question_id: String(a.p_question_id),
                    is_mastered: streak >= streakNeeded, fast_streak: streak,
                    last_time_ms: a.p_elapsed_ms, updated_at: new Date().toISOString() });
      }
      store.commit();
      return 'ok';
    },

    /* ---------- 目標 ---------- */
    student_read_goals: (a) => {
      const g = mine('student_goals', a.p_student_id)[0];
      const w = mine('student_weekly_records', a.p_student_id)
        .filter((r) => r.start_date === a.p_date_key)[0];
      return {
        long: (g && g.long_term_goal) || '',
        weekly: (w && w.goal_text) || '',
        result: (w && w.result_text) || '',
      };
    },

    student_write_goals: (a) => {
      const goals = T('student_goals');
      const g = goals.filter((r) => r.school_id === session.school && r.student_id === a.p_student_id)[0];
      if (g) g.long_term_goal = a.p_long;
      else goals.push({ id: nextId(goals), school_id: session.school, student_id: a.p_student_id,
                        long_term_goal: a.p_long, updated_at: new Date().toISOString() });

      const wk = T('student_weekly_records');
      const w = wk.filter((r) => r.school_id === session.school && r.student_id === a.p_student_id
                              && r.start_date === a.p_target_week)[0];
      if (w) { w.goal_text = a.p_weekly; w.result_text = a.p_result; w.updated_at = new Date().toISOString(); }
      else wk.push({ id: nextId(wk), school_id: session.school, student_id: a.p_student_id,
                     start_date: a.p_target_week, goal_text: a.p_weekly, result_text: a.p_result,
                     updated_at: new Date().toISOString() });
      store.commit();
      return 'ok';
    },

    student_write_exam_result: (a) => {
      if (!mine('student_directory', a.p_student_id).length) return 'not_found';
      const list = T('exam_results');
      list.push({ id: nextId(list), school_id: session.school, student_id: a.p_student_id,
                  subject_mode: a.p_subject_mode, clear_time: a.p_clear_time,
                  miss_count: a.p_miss_count, is_cleared: a.p_is_cleared,
                  created_at: new Date().toISOString(), wrong_details: a.p_wrong_details || [] });
      store.commit();
      return 'ok';
    },

    /* ---------- 管理者が見る集計 ---------- */
    admin_read_student_activity: (a) => {
      const ex = T('exam_results').filter((r) => r.school_id === a.p_school_id
                                              && r.student_id === a.p_student_id);
      const now = Date.now();
      const within = (n: number) => ex.filter((r) => now - new Date(r.created_at).getTime() <= n * day);
      const in30 = within(30);
      const days = new Set(in30.map((r) => String(r.created_at).slice(0, 10)));
      const last = ex.slice().sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0];

      const byCourse: Record<string, { attempts: number; last_at: string }> = {};
      ex.forEach((r) => {
        const m = String(r.subject_mode).match(/^dyn_(\d+)/);
        if (!m) return;
        const k = m[1];
        if (!byCourse[k]) byCourse[k] = { attempts: 0, last_at: r.created_at };
        byCourse[k].attempts++;
        if (String(r.created_at) > String(byCourse[k].last_at)) byCourse[k].last_at = r.created_at;
      });

      return {
        total_plays: ex.length,
        plays7: within(7).length,
        plays30: in30.length,
        cleared30: in30.filter((r) => r.is_cleared).length,
        days30: days.size,
        last_at: last ? last.created_at : null,
        last_subject_mode: last ? last.subject_mode : null,
        last_cleared: last ? !!last.is_cleared : false,
        courses: Object.keys(byCourse)
          .map((k) => ({ course_id: Number(k), attempts: byCourse[k].attempts, last_at: byCourse[k].last_at }))
          .sort((x, y) => y.attempts - x.attempts || x.course_id - y.course_id),
      };
    },

    /** まちがえた問題についているタグを数える。塾ぜんぶ／生徒1人を切り替えられる */
    admin_read_mistake_tag_counts: (a) => {
      const ms = T('student_mistakes').filter((m) => m.school_id === a.p_school_id
                                    && (a.p_student_id == null || m.student_id === a.p_student_id));
      const qids = new Set(ms.map((m) => String(m.question_id)));
      const counts: Record<string, number> = {};
      T('questions').forEach((q) => {
        if (q.is_deleted) return;
        if (q.school_id !== a.p_school_id && q.school_id !== 'common') return;
        if (!qids.has(String(q.id))) return;
        (q.tags || []).forEach((t: string) => {
          if (t.slice(0, 9) === 'ans_limit' || t.slice(0, 6) === 'style_') return;
          counts[t] = (counts[t] || 0) + 1;
        });
      });
      return Object.keys(counts)
        .map((t) => ({ tag: t, cnt: counts[t] }))
        .sort((x, y) => y.cnt - x.cnt || x.tag.localeCompare(y.tag));
    },

    /** コースごと・生徒ごとの習得語数。出題語に入っている語だけ数える */
    admin_read_mastery_summary: (a) => {
      const out: Record<string, number> = {};
      T('student_word_mastery').forEach((w) => {
        if (w.school_id !== a.p_school_id || !w.is_mastered) return;
        const cm = T('course_menus').filter((c) => c.school_id === w.school_id
                                                && Number(c.id) === Number(w.course_menu_id))[0];
        const fixed: string[] = (cm && cm.fixed_question_ids) || [];
        if (fixed.length > 0 && fixed.map(String).indexOf(String(w.question_id)) < 0) return;
        const k = `${w.course_menu_id} ${w.student_id}`;
        out[k] = (out[k] || 0) + 1;
      });
      return Object.keys(out).map((k) => {
        const [cid, sid] = k.split(' ');
        return { course_menu_id: Number(cid), student_id: sid, mastered: out[k] };
      }).sort((x, y) => x.course_menu_id - y.course_menu_id || y.mastered - x.mastered);
    },

    /** クラス共通の弱点。何人が引っかかっているかの順に並べる */
    admin_read_group_mistakes: (a) => {
      const ids: string[] = a.p_student_ids || [];
      const agg: Record<string, { students: Set<string>; total: number }> = {};
      T('student_mistakes').forEach((m) => {
        if (m.school_id !== a.p_school_id) return;
        if (ids.indexOf(m.student_id) < 0) return;
        if (m.is_cleared !== false) return;
        const k = String(m.question_id);
        if (!agg[k]) agg[k] = { students: new Set(), total: 0 };
        agg[k].students.add(m.student_id);
        agg[k].total += (m.mistake_count || 0) === 0 ? 1 : m.mistake_count;
      });
      return Object.keys(agg).map((qid) => {
        const q = T('questions').filter((x) => String(x.id) === qid)[0];
        if (!q || q.is_deleted) return null;
        return {
          question_id: qid, question_text: q.question_text, answer_text: q.answer_text,
          tags: q.tags || [], student_count: agg[qid].students.size, total_mistakes: agg[qid].total,
        };
      }).filter(Boolean)
        .sort((x: any, y: any) => y.student_count - x.student_count || y.total_mistakes - x.total_mistakes);
    },

    /* ---------- 2026-09〜10 に本番で増えた関数（2026-10-21 に体験版へ足した） ----------
       足していないと、画面は動くがコンソールに「rpc error」が並ぶ。
       値の形は本番の関数（supabase/schema.sql）と同じ。中身の計算は体験版で意味のある範囲だけ。 */

    // 生徒の学年（名簿のタグから。小5〜中3 のうち最初の1つ）
    student_read_grade: (a) => {
      const tags: string[] = (mine('student_directory', a.p_student_id)[0] || {}).tags || [];
      return ['小5', '小6', '中1', '中2', '中3'].filter((g) => tags.indexOf(g) >= 0)[0] || null;
    },
    // 講師のアカウントか（名簿のタグ「講師」）。体験版の8人はみな生徒
    student_read_is_teacher: (a) =>
      ((mine('student_directory', a.p_student_id)[0] || {}).tags || []).indexOf('講師') >= 0,

    // 最近遊んだコース（「つづきから」の材料）。1回ぶんの結果の記録から数える
    student_read_recent_courses: (a) => {
      const by: Record<string, { last_at: string; attempts: number }> = {};
      mine('exam_results', a.p_student_id).forEach((r) => {
        const m = String(r.subject_mode).match(/^dyn_(\d+)/);
        if (!m) return;
        const k = m[1];
        if (!by[k]) by[k] = { last_at: r.created_at, attempts: 0 };
        by[k].attempts++;
        if (String(r.created_at) > by[k].last_at) by[k].last_at = r.created_at;
      });
      return Object.keys(by)
        .map((k) => ({ course_menu_id: Number(k), last_at: by[k].last_at, attempts: by[k].attempts }))
        .sort((x, y) => y.last_at.localeCompare(x.last_at))
        .slice(0, Number(a.p_limit) || 10);
    },

    // 「もう一度」の元＝まだ克服していない間違い（90日以内・削除済みの問題は除く）
    student_read_retry_items: (a) => {
      const since = Date.now() - 90 * day;
      return mine('student_mistakes', a.p_student_id)
        .filter((m) => !m.is_cleared && new Date(m.created_at).getTime() >= since)
        .map((m) => {
          const q = T('questions').filter((x) => String(x.id) === String(m.question_id))[0];
          if (!q || q.is_deleted) return null;
          return { question_id: q.id, last_missed_at: m.created_at, q_school_id: q.school_id,
                   tags: q.tags || [], is_active: q.is_active !== false,
                   question_text: q.question_text, answer_text: q.answer_text };
        })
        .filter(Boolean)
        .sort((x: any, y: any) => String(y.last_missed_at).localeCompare(String(x.last_missed_at)));
    },

    // ⚔️ 対戦と、1 人で遊ぶ「👻 記録と対戦」。順位や締め切りの決まりは battle.ts（2026-12-26 に体験版へ足した）
    student_read_battle_lobby: (a) => battles.lobby(a),
    student_read_battle_records: (a) => battles.records(a),
    student_read_battle_ghosts: (a) => battles.ghosts(a),
    student_read_battle: (a) => battles.read(a),
    student_write_battle_create: (a) => battles.create(a),
    student_write_battle_ghost: (a) => battles.ghost(a),
    student_write_battle_join: (a) => battles.join(a),
    student_write_battle_ready: (a) => battles.ready(a),
    student_write_battle_declare: (a) => battles.declare(a),
    student_write_battle_start: (a) => battles.start(a),
    student_write_battle_answer: (a) => battles.answer(a),
    student_write_battle_finish: (a) => battles.finish(a),
    student_write_battle_tick: (a) => battles.tick(a),
    student_write_battle_leave: (a) => battles.leave(a),

    // 1問ごとの解答の記録（本番は分析用に貯める）。体験版では受け取るだけ
    student_write_answer_events: () => 'ok',

    // 途中でやめた回の記録（クリアでも失敗でもない1回）
    student_write_partial_result: (a) => {
      if ((Number(a.p_miss_count) || 0) <= 0 && (Number(a.p_answered_count) || 0) <= 0) return 'skipped';
      if (!mine('student_directory', a.p_student_id).length) return 'not_found';
      const list = T('exam_results');
      list.push({ id: nextId(list), school_id: session.school, student_id: a.p_student_id,
                  subject_mode: 'dyn_' + a.p_course_menu_id, clear_time: Math.max(Number(a.p_clear_time) || 0, 0),
                  miss_count: Math.max(Number(a.p_miss_count) || 0, 0), is_cleared: null,
                  created_at: new Date().toISOString(), wrong_details: a.p_wrong_details || [] });
      store.commit();
      return 'ok';
    },

    // 習得モードの「何回目か」・累計ミス・順位・やり直し（リセット）。決まりは mastery.ts
    student_write_mastery_ranking: (a) => mastery.ranking(a.p_student_id, Number(a.p_course_menu_id)),
    student_read_mastery_miss_total: (a) => mastery.missTotal(a.p_student_id, Number(a.p_course_menu_id)),
    student_read_mastery_rounds: (a) => mastery.rounds(a.p_student_id, Number(a.p_course_menu_id)),
    admin_read_mastery_rounds: (a) => mastery.allRounds(a.p_student_id),
    student_reset_mastery: (a) => (mine('student_directory', a.p_student_id).length
      ? mastery.reset(a.p_student_id, Number(a.p_course_menu_id)) : { status: 'not_found' }),
    admin_reset_mastery: (a) => mastery.reset(a.p_student_id, Number(a.p_course_menu_id)),

    // 習得済み一覧（1語ずつ）。体験版の記録から出す
    student_read_word_mastery_detail: (a) =>
      T('student_word_mastery')
        .filter((w) => w.school_id === session.school && w.student_id === a.p_student_id
                    && Number(w.course_menu_id) === Number(a.p_course_menu_id))
        .map((w) => ({ question_id: String(w.question_id), is_mastered: !!w.is_mastered, fast_streak: w.fast_streak || 0 })),
    student_unmaster_word: (a) => {
      const ids = (a.p_question_ids || []).map(String);
      let n = 0;
      T('student_word_mastery').forEach((w) => {
        if (w.school_id === session.school && w.student_id === a.p_student_id
            && Number(w.course_menu_id) === Number(a.p_course_menu_id)
            && ids.indexOf(String(w.question_id)) >= 0 && w.is_mastered) {
          w.is_mastered = false; w.fast_streak = 0; n++;
        }
      });
      store.commit();
      return n;
    },

    // 歴史の分かれ道の「みんなはどう選んだ？」。本番も5人未満なら出さない＝体験版では出さない
    student_read_wakaremichi_choices: () => ({ status: 'too_few' }),

    // 先生が持ち点を足し引きする
    admin_write_points_delta: (a) => {
      const r = T('student_directory').filter((x) => x.school_id === a.p_school_id && x.student_id === a.p_student_id)[0];
      if (!r) return null;
      r.points = Math.max(0, (r.points || 0) + (Number(a.p_delta) || 0));
      store.commit();
      return r.points;
    },

    // 定期テストの分析（テスト画面）。紙も答案も架空の物で、計算は exams.ts（2026-12-26 に体験版へ足した）
    admin_read_exam_papers: () => exams.papers(),
    admin_read_exam_student_rates: (a) => exams.studentRates(a),
    admin_read_exam_student_subjects: (a) => exams.studentSubjects(a),
    admin_read_exam_student_units: (a) => exams.studentUnits(a),
    admin_read_exam_topic_rates: (a) => exams.topicRates(a),
    admin_read_range_analysis: (a) => exams.rangeAnalysis(a),
    admin_read_range_candidates: (a) => exams.rangeCandidates(a),
    admin_read_range_history: (a) => exams.rangeHistory(a),

    /* ---------- 2026-12 に本番で増えた関数（2026-12-25 に体験版へ足した） ----------
       結果の保存が 3 つの関数から 1 つ（student_write_play_result）にまとまった。
       無いと、クイズを最後まで解いても結果が残らず、次のコースの鍵も開かない。
       ほかは、無いと画面に「読めませんでした」が出るか、コンソールに「rpc error」が並ぶ。
       本番に関数が増えて、ここに無い時は、build-juku.mjs の ④-2 が名前を出して止まる。 */

    // 1 回ぶんの結果（記録・進み・順位）をまとめて受け取る。同じ印の 2 回目は数えずに、今の進みだけ返す
    student_write_play_result: (a) => {
      const sid = a.p_student_id;
      const mode = String(a.p_subject_mode || '').trim();
      if (!/^[A-Za-z0-9-]{8,64}$/.test(String(a.p_play_id || '')) || !mode) return { status: 'bad_input' };
      if (!mine('student_directory', sid).length) return { status: 'not_found' };
      const m = mode.match(/^dyn_(\d{1,9})$/);
      const cid = m ? Number(m[1]) : null;
      const win = a.p_is_win === true, mastery = a.p_is_mastery === true;

      const list = T('exam_results');
      if (mine('exam_results', sid).some((r) => r.client_play_id === a.p_play_id)) {
        const p = mine('student_progress', sid).filter((r) => Number(r.course_menu_id) === cid)[0];
        return { status: 'dup', ranking: null,
                 progress: p ? { clears_since_unlock: p.clears_since_unlock || 0, cleared: !!p.is_cleared } : null };
      }
      // 送り直しで遅れて届いた分は、解いた時刻で残す（1 分以内のずれは今の時刻）
      const ago = Number(a.p_ago_ms) > 60000 ? Number(a.p_ago_ms) : 0;
      list.push({ id: nextId(list), school_id: session.school, student_id: sid, subject_mode: mode,
                  clear_time: a.p_clear_time, miss_count: a.p_miss_count, is_cleared: win,
                  created_at: new Date(Date.now() - ago).toISOString(),
                  wrong_details: a.p_wrong_details || [], client_play_id: a.p_play_id });
      store.commit();

      const progress = cid === null ? null : fns.student_write_progress({
        p_student_id: sid, p_course_menu_id: cid, p_win: win, p_final_time: a.p_clear_time,
        p_final_miss: a.p_miss_count, p_is_mastery: mastery, p_played_count: a.p_played_count || 0 });
      let ranking: string | null = null;
      if (mastery) {
        // 習得のコースは、全部の語を覚え切った回だけ順位に載せる
        if (progress && progress.cleared) {
          ranking = fns.student_write_mastery_ranking({ p_student_id: sid, p_course_menu_id: cid }).status;
        }
      } else if (win && mode !== 'weakness') {
        ranking = fns.student_write_ranking({ p_student_id: sid, p_mode_id: mode,
                                              p_clear_time: a.p_clear_time, p_miss_count: a.p_miss_count });
      }
      return { status: 'ok', progress, ranking };
    },

    // 開いていた時間の記録。始まりだけ番号を返す。体験版では貯めない
    student_write_app_session: (a) =>
      (a.p_action === 'start' ? '00000000-0000-4000-8000-000000000000' : 'ok'),
    // 名前の一覧のうち、名簿に居る人だけを返す（順位表に退塾した人を出さないため）
    student_read_roster_filter: (a) => {
      const names: string[] = a.p_names || [];
      return T('student_directory')
        .filter((r) => r.school_id === session.school && names.indexOf(r.student_id) >= 0)
        .map((r) => r.student_id);
    },

    // テストまでに覚える物の一覧・単語をおぼえる・ノートの本。体験版には中身を入れていないので空
    // （null を返すと「読めなかった」になる）
    student_read_must: (a) => {
      const g = String(fns.student_read_grade(a) || '').match(/^中(\d)$/);
      const d = new Date();
      return { staff: false, grades: g ? [Number(g[1])] : [], school: null,
               year: d.getMonth() < 3 ? d.getFullYear() - 1 : d.getFullYear(),
               terms: [], items: [], so: [], pg: [] };
    },
    student_read_word_units: (a) => ({ grade: fns.student_read_grade(a), staff: false, due: 0, units: [] }),
    student_read_word_due: () => ({ n: 0, items: [] }),
    student_read_words: () => ({ items: [] }),
    get_note_shelf: (a) => ({ known: true, is_staff: false, grade: fns.student_read_grade(a), units: [] }),

    // 先生の画面。ログインしている人の役（塾長か講師か）と、予約の名前
    staff_session: () => ({ role: 'owner', school_id: session.school }),
    staff_read_booking_names: (a) =>
      T('booking_accounts').filter((r) => r.school_id === a.p_school_id)
        .map((r) => ({ id: r.id, student_name: r.student_name })),
    // 記録の数（どの紙の QR が何回開かれたか）。体験版では数えていない＝節ごと出さない
    staff_read_record_counts: () => null,
    // 生徒別の「単元ごと」と「教科ごと」を 1 回で読む
    admin_read_exam_student_units_subjects: (a) => ({ units: exams.studentUnits(a), subjects: exams.studentSubjects(a) }),

    /* ---------- 名簿の画面：入口の鍵と教室の端末（2026-12-25 に体験版へ足した） ---------- */
    admin_read_student_key: (a) => {
      const r = mine('student_directory', a.p_student_id)[0];
      return r ? r.student_key || issueKey(r) : null;
    },
    admin_reissue_student_key: (a) => {
      const r = mine('student_directory', a.p_student_id)[0];
      return r ? issueKey(r) : null;
    },
    // 入口の QR（?k=鍵）で開いた時。この端末で鍵を作り直した生徒は、今の鍵でだけ入れる
    student_read_key_login: (a) => {
      const key = String(a.p_key || '');
      const seat = `sd${parseInt(key.slice(0, 2), 16)}`;
      return T('student_directory')
        .filter((r) => (r.student_key ? r.student_key === key : r.id === seat))
        .map((r) => ({ school_id: r.school_id, student_id: r.student_id }));
    },
    // 教室の端末で名前を入れた時に出る「テストの結果」。体験版のテストは先生の画面だけに入れている
    student_read_has_exam_results: () => false,

    admin_list_classroom_devices: (a) =>
      T('classroom_devices').map((d) => ({
        id: d.id, label: d.label, registered_at: d.registered_at, revoked_at: d.revoked_at,
        is_this: !!a.p_token && d.device_token === a.p_token,
      })),
    admin_register_classroom_device: (a) => {
      const list = T('classroom_devices');
      const token = hex32();
      list.push({ id: nextId(list), school_id: session.school, label: String(a.p_label || '').slice(0, 40),
                  device_token: token, registered_at: new Date().toISOString(), revoked_at: null });
      store.commit();
      return token;
    },
    admin_revoke_classroom_device: (a) => {
      const hit = T('classroom_devices').filter((d) => !d.revoked_at
        && (d.id === a.p_id || (!!a.p_token && d.device_token === a.p_token)));
      hit.forEach((d) => { d.revoked_at = new Date().toISOString(); });
      store.commit();
      return hit.length;
    },

    // ホームページの「無料体験のご予約」「入塾前面談のご予約」。決まりは本番と同じ
    // （12 時間前まで・閉じた枠と埋まった枠は出さない・同じ名前で同じ枠は 1 回）。入った予約は先生の画面にも出る
    list_trial_slots: (a) => {
      const limit = Date.now() + 12 * 3600_000;
      return T('demo_trial_slots')
        .map((s) => ({ id: s.id, starts_at: s.starts_at, duration_min: Number(s.duration_min), kind: s.kind, closed: s.closed,
          remaining: Number(s.capacity) - T('demo_trial_bookings').filter((b) => b.slot_id === s.id && b.status === 'booked').length }))
        .filter((s) => s.kind === a.p_kind && !s.closed && s.remaining > 0 && Date.parse(s.starts_at) > limit)
        .sort((x, y) => Date.parse(x.starts_at) - Date.parse(y.starts_at))
        .map(({ id, starts_at, duration_min, remaining }) => ({ id, starts_at, duration_min, remaining }));
    },
    book_trial: (a) => {
      const name = String(a.p_name ?? '').trim();
      if (!name || name.length > 40) return { status: 'invalid_name' };
      if (!['小5', '小6', '中1', '中2', '中3'].includes(a.p_grade)) return { status: 'invalid_grade' };
      const s = T('demo_trial_slots').filter((x) => x.id === a.p_slot_id)[0];
      if (!s) return { status: 'not_found' };
      if (s.closed) return { status: 'closed' };
      if (Date.parse(s.starts_at) <= Date.now() + 12 * 3600_000) return { status: 'deadline' };
      const rows = T('demo_trial_bookings');
      const booked = rows.filter((b) => b.slot_id === s.id && b.status === 'booked');
      if (booked.some((b) => b.display_name === name)) return { status: 'already' };
      if (booked.length >= Number(s.capacity)) return { status: 'full' };
      const id = Math.max(0, ...rows.map((b) => Number(b.id) || 0)) + 1;
      rows.push({ id, slot_id: s.id, kind: s.kind, display_name: name, grade: a.p_grade, memo: String(a.p_memo ?? '').trim() || null,
        status: 'booked', created_at: new Date().toISOString(), cancelled_at: null });
      store.commit();
      return { status: 'ok', id, kind: s.kind, starts_at: s.starts_at, duration_min: s.duration_min };
    },
    // 体験・入塾前面談の予約を、先生の画面から取り消す
    cancel_trial_booking: (a) => {
      const b = T('demo_trial_bookings').filter((x) => x.id === a.p_id && x.status === 'booked')[0];
      if (!b) return 'not_found';
      b.status = 'cancelled';
      b.cancelled_at = new Date().toISOString();
      store.commit();
      return 'ok';
    },

    /* 保護者向けの画面は体験版に入れていないので、空で返す */
    get_household: () => null,
    get_household_students: () => [],
  };

  return function rpc(name: string, args?: any) {
    return new Promise((resolve) => setTimeout(() => {
      const fn = fns[name];
      if (!fn) {
        console.warn('[体験版] 未実装のRPC:', name);
        resolve({ data: null, error: { message: 'function not found: ' + name } });
        return;
      }
      try { resolve({ data: fn(args || {}), error: null }); }
      catch (e: any) { resolve({ data: null, error: { message: String(e && e.message ? e.message : e) } }); }
    }, 45));
  };
}

export { SCHOOL };
