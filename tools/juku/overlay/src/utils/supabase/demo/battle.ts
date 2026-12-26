/* ------------------------------------------------------------------
   通信対戦（⚔️ 対戦）の、データベース側の決まり。2026-12-26 に体験版へ足した。

   だれが部屋に居るか・いつ始まるか・何点か・何位かは、本物でもぜんぶデータベースの側が決め、
   画面は返ってきた行を並べるだけ。その決まりを、同じ答えになるように JavaScript で書き直した物。

   ・記録と対戦（1 人で遊ぶ）… 自分のいちばん速い回と、塾でいちばん速い回が、いっしょに走る
   ・部屋をつくる … 相手を待つ。体験版のデータはこのタブの中だけにあるので、ほかの人は入ってこない

   本物にある 1 問ごとの時間の記録は、体験版では貯めていない。その時の本物と同じように、
   相手（👻）は、記録のタイムを問題数で等分して進む。
   ------------------------------------------------------------------ */
import type { DemoStore, Row } from './engine';

const SEC = 1000;
const MIN = 60 * SEC;

export function makeBattles(store: DemoStore, T: (t: string) => Row[], school: string) {
  const iso = (plus = 0) => new Date(Date.now() + plus).toISOString();
  const passed = (at: string | null, ms: number) => !!at && Date.now() >= Date.parse(at) + ms;
  const err = (status: string) => ({ status, server_now: iso() });

  const find = (id: any) => T('battles').filter((b) => b.school_id === school && b.id === id)[0];
  const membersOf = (b: Row) => T('battle_members').filter((m) => m.battle_id === b.id);
  const staying = (b: Row) => membersOf(b).filter((m) => !m.left_at);
  const answersOf = (b: Row, name: string) =>
    T('battle_events').filter((e) => e.battle_id === b.id && e.student_id === name);
  const waiting = (b: Row) => b.status === 'waiting' || b.status === 'matched';
  const cancel = (b: Row) => { b.status = 'cancelled'; b.finish_reason = 'abandoned'; };
  const newest = (x: Row, y: Row) => String(y.created_at).localeCompare(String(x.created_at));

  /** 画面へ返す部屋の 1 行。作った人が先頭で、あとは入った順 */
  const payload = (b: Row) => ({
    ...b,
    members: membersOf(b)
      .sort((x, y) => Number(y.student_id === b.host_student_id) - Number(x.student_id === b.host_student_id)
        || String(x.joined_at).localeCompare(String(y.joined_at)))
      .map((m) => {
        const kotae = answersOf(b, m.student_id);
        return {
          student_id: m.student_id, is_host: m.student_id === b.host_student_id, ready: m.ready,
          confident: m.confident, confident_ok: m.confident_ok,
          progress: kotae.length, answered: kotae.some((e) => e.q_index === b.q_index),
          result: m.result, rank: m.rank, left_at: m.left_at, finish_reason: m.finish_reason,
        };
      }),
    member_count: membersOf(b).length,
    active_count: staying(b).length,
    server_now: iso(),
  });
  const ok = (b: Row) => ({ status: 'ok', server_now: iso(), battle: payload(b) });

  /* ---------- 決着 ---------- */

  /** 順位をつけて終わらせる。順位のつけ方はここ 1 か所だけ */
  const decide = (b: Row, reason: string) => {
    const stay = staying(b);
    const buzzer = b.mode === 'buzzer';
    if (buzzer) {
      stay.forEach((m) => {
        m.result = {
          score: b.q_results.filter((r: Row) => r.point.indexOf(m.student_id) >= 0).length,
          sum_ms: b.q_results.reduce((n: number, r: Row) => {
            const k = r.answers[m.student_id];
            return k && k.ok ? n + k.ms : n;
          }, 0),
        };
      });
    }
    // 🎯 自信あり：誤答 0 で走り切れば成功、誤答があれば失敗。どちらでもなければ「ふつう」
    stay.forEach((m) => {
      const kotae = answersOf(b, m.student_id);
      const missed = buzzer ? kotae.some((e) => !e.is_correct) : !!m.result && m.result.miss_count > 0;
      const reached = buzzer ? kotae.some((e) => e.is_correct) : !!m.result && m.result.cleared;
      m.confident_ok = !m.confident ? null : missed ? false : reached ? true : null;
    });
    // 組（自信ありで成功 → ふつう → 自信ありで失敗）が先。同じ組の中は、早押し＝点の多い順、
    // タイム勝負＝クリアした人のタイム順で、クリアしていない人は全員がその下。同じなら同じ順位
    const key = (group: number, r: Row | null) =>
      buzzer ? [group, -((r && r.score) || 0), 0]
        : r && r.cleared ? [group, 0, r.total_ms] : [group, 1, 0];
    const ahead = (x: number[], y: number[]) => {
      const i = [0, 1, 2].filter((n) => x[n] !== y[n])[0];
      return i !== undefined && x[i] < y[i];
    };
    const memberKey = (m: Row) => key(m.confident_ok === true ? 1 : m.confident_ok === false ? 3 : 2, m.result);
    const ghostKey = (g: Row) => key(2, { cleared: true, total_ms: g.total_ms });
    const all = stay.map(memberKey).concat((b.ghosts || []).map(ghostKey));
    const rankOf = (k: number[]) => 1 + all.filter((x) => ahead(x, k)).length;

    stay.forEach((m) => {
      m.rank = rankOf(memberKey(m));
      m.finish_reason = m.finish_reason || (m.result ? 'normal' : 'timeout');
    });
    if (b.ghosts) b.ghosts = b.ghosts.map((g: Row) => ({ ...g, rank: rankOf(ghostKey(g)) }));
    // 途中で抜けた人は、いちばん下を分け合う
    membersOf(b).filter((m) => m.left_at).forEach((m) => {
      m.rank = all.length + 1;
      m.finish_reason = m.finish_reason || 'forfeit';
    });
    Object.assign(b, { status: 'finished', finished_at: iso(), finish_reason: reason, q_open_at: null });
  };

  /** 終わる時が来ていれば、終わらせる（来ていなければ何もしない） */
  const settle = (b: Row) => {
    if (b.status !== 'playing') return;
    const stay = staying(b);
    // だれかが抜けて残りが 1 人になったら、その場で決着
    if (membersOf(b).length > stay.length && stay.length <= 1) { decide(b, 'forfeit'); return; }

    if (b.mode === 'time') {
      const goal = stay.filter((m) => m.result).length;
      if (goal > 0 && goal === stay.length) decide(b, 'normal');
      else if (goal > 0 && passed(b.first_finish_at, 90 * SEC)) decide(b, 'timeout');   // 先にゴールした人から 90 秒
      else if (passed(b.started_at, 10 * MIN)) decide(b, 'abandoned');
      return;
    }

    // 早押し：全員が答えるか、時間が切れたら、その問題を締める
    const kotae: Row = {};
    stay.forEach((m) => {
      const e = answersOf(b, m.student_id).filter((x) => x.q_index === b.q_index)[0];
      kotae[m.student_id] = e ? { ok: e.is_correct, ms: e.elapsed_ms } : null;
    });
    const names = Object.keys(kotae);
    if (!names.every((n) => kotae[n]) && !passed(b.q_open_at, b.q_limit_ms)) return;
    const hit = names.filter((n) => kotae[n] && kotae[n].ok);
    const best = Math.min(...hit.map((n) => kotae[n].ms));   // 正解した人のうち、いちばん速い人に 1 点（同着は全員）
    b.q_results = b.q_results.concat({
      q: b.q_index, answers: kotae, point: hit.filter((n) => kotae[n].ms === best).sort(),
    });
    b.q_index += 1;
    b.q_open_at = iso(1.5 * SEC);
    if (b.q_index >= b.question_ids.length) decide(b, 'normal');
  };

  /* ---------- 部屋を作る前に確かめる事 ---------- */

  /** 作れない理由（名簿に居ない・配っていないコース・対戦を止めているコース）。作れるなら null */
  const refuse = (a: any, ghost: boolean): string | null => {
    const c = T('course_menus').filter((x) => x.school_id === school && Number(x.id) === Number(a.p_course_menu_id)
                                           && x.is_active === true && !x.is_deleted)[0];
    const listed = T('student_directory').some((r) => r.school_id === school && r.student_id === a.p_student_id);
    if (!c || !listed) return 'not_found';
    const q = c.quiz_settings || {};
    // 習得のコースの対戦は記録に残さない約束なので、記録とは比べない
    if (q.battle_enabled === false || (ghost && (q.mastery_mode === true || q.wakaremichi === true))) return 'disabled';
    return null;
  };

  /** 1 人 1 部屋。待っている自分の部屋は畳み、人の部屋からは抜ける */
  const fold = (name: string, except?: string) => {
    const others = T('battles').filter((b) => b.school_id === school && waiting(b) && b.id !== except);
    others.filter((b) => b.host_student_id === name).forEach(cancel);
    const out = others.filter((b) => b.host_student_id !== name).map((b) => b.id);
    store.tables['battle_members'] = T('battle_members')
      .filter((m) => m.student_id !== name || out.indexOf(m.battle_id) < 0);
  };

  const enter = (b: Row, name: string, more: Row = {}) => {
    T('battle_members').push({
      battle_id: b.id, student_id: name, joined_at: iso(), ready: false, result: null, rank: null,
      left_at: null, finish_reason: null, confident: false, confident_ok: null, ...more,
    });
  };

  const open = (a: any, room: Row, me: Row = {}): Row => {
    const b: Row = {
      id: `battle-${T('battles').length + 1}`, school_id: school, course_menu_id: Number(a.p_course_menu_id),
      mode: 'time', status: 'waiting', host_student_id: a.p_student_id,
      question_ids: a.p_question_ids, seed: a.p_seed, q_limit_ms: 10 * SEC, start_at: null,
      q_index: 0, q_open_at: null, q_results: [], finish_reason: null, created_at: iso(),
      started_at: null, first_finish_at: null, finished_at: null, ghosts: null, ...room,
    };
    T('battles').push(b);
    enter(b, a.p_student_id, me);
    store.commit();
    return b;
  };

  /** 👻 いっしょに走る記録＝自分のベストと、塾の記録（同じ 1 回なら 1 つにまとめる）。塾の記録の持ち主の名前は返さない */
  const ghostsFor = (a: any): Row[] => {
    const runs = T('exam_results')
      .filter((r) => r.school_id === school && r.subject_mode === `dyn_${a.p_course_menu_id}`
                  && r.is_cleared && Number(r.clear_time) > 0)
      .sort((x, y) => x.clear_time - y.clear_time
        || String(x.created_at).localeCompare(String(y.created_at)) || x.id - y.id);
    const top = runs[0];
    const mine = runs.filter((r) => r.student_id === a.p_student_id)[0];
    const ghost = (kind: string, r: Row, also: boolean) =>
      ({ kind, total_ms: Math.round(r.clear_time * 1000), splits: null, also_school: also });
    const out: Row[] = [];
    if (mine) out.push(ghost('self', mine, mine === top));
    if (top && top !== mine) out.push(ghost('school', top, false));
    return out;
  };

  /** 人と走って決着した回の数（記録と対戦の回は数えない） */
  const tally = (name: string, courseId: number) => {
    const done = T('battles')
      .filter((b) => b.school_id === school && b.course_menu_id === courseId && b.status === 'finished' && !b.ghosts)
      .map((b) => membersOf(b).filter((m) => m.student_id === name)[0])
      .filter(Boolean);
    const n = (rank: number) => done.filter((m) => m.rank === rank).length;
    return { played: done.length, first: n(1), second: n(2), third: n(3),
             confident_first: done.filter((m) => m.rank === 1 && m.confident_ok).length };
  };

  /** 部屋に居る人だけが通る書き込みの入口。断る時は、理由の文字を返す */
  const write = (a: any, act: (b: Row, me: Row) => string | void, evenIfLeft = false) => {
    const b = find(a.p_battle_id);
    if (!b) return err('not_found');
    const me = (evenIfLeft ? membersOf(b) : staying(b)).filter((m) => m.student_id === a.p_student_id)[0];
    if (!me) return err('not_member');
    const no = act(b, me);
    if (no) return err(no);
    store.commit();
    return ok(b);
  };

  /* ---------- 画面が呼ぶ関数 ---------- */
  return {
    /** 待っている部屋・自分が居る部屋・このコースの成績 */
    lobby: (a: any) => {
      const name = a.p_student_id, courseId = Number(a.p_course_menu_id);
      if (!T('student_directory').some((r) => r.school_id === school && r.student_id === name)) return err('not_found');
      const all = T('battles').filter((b) => b.school_id === school).sort(newest);
      const mine = all.filter((b) => (waiting(b) || b.status === 'playing') && !passed(b.created_at, 30 * MIN)
                                  && staying(b).some((m) => m.student_id === name))[0];
      return {
        status: 'ok', server_now: iso(),
        rooms: all
          .filter((b) => b.course_menu_id === courseId && b.status === 'waiting' && !passed(b.created_at, 10 * MIN)
                      && !membersOf(b).some((m) => m.student_id === name))
          .map((b) => ({ id: b.id, mode: b.mode, host_student_id: b.host_student_id, created_at: b.created_at,
                         member_count: staying(b).length, q_count: b.question_ids.length })),
        my_battle: mine ? payload(mine) : null,
        record: tally(name, courseId),
      };
    },

    records: (a: any) => ({
      status: 'ok', server_now: iso(),
      records: T('battles').map((b) => b.course_menu_id)
        .filter((id, i, list) => list.indexOf(id) === i).sort((x, y) => x - y)
        .map((id) => {
          const { played, first, confident_first } = tally(a.p_student_id, id);
          return { course_menu_id: id, played, first, confident_first };
        })
        .filter((r) => r.played > 0),
    }),

    // 途中で抜けた人も、結果は読める
    read: (a: any) => {
      const b = find(a.p_battle_id);
      if (!b) return err('not_found');
      return membersOf(b).some((m) => m.student_id === a.p_student_id) ? ok(b) : err('not_member');
    },

    ghosts: (a: any) => {
      const no = refuse(a, true);
      if (no) return err(no);
      return { status: 'ok', server_now: iso(),
               ghosts: ghostsFor(a).map((g) => ({ kind: g.kind, total_ms: g.total_ms, also_school: g.also_school, has_splits: false })) };
    },

    /** 部屋をつくる */
    create: (a: any) => {
      if (['time', 'buzzer'].indexOf(a.p_mode) < 0) return err('bad_mode');
      if (!(a.p_question_ids || []).length) return err('no_questions');
      const no = refuse(a, false);
      if (no) return err(no);
      fold(a.p_student_id);
      return ok(open(a, { mode: a.p_mode }));
    },

    /** 記録と対戦。作った時にはもう走っていて、始まるのは 3 秒後。相手の記録は、ここで決めたら変えない */
    ghost: (a: any) => {
      if (!(a.p_question_ids || []).length) return err('no_questions');
      const no = refuse(a, true);
      if (no) return err(no);
      const ghosts = ghostsFor(a);
      if (!ghosts.length) return err('no_record');
      fold(a.p_student_id);
      T('battles').filter((b) => b.school_id === school && b.host_student_id === a.p_student_id
                              && b.ghosts && b.status === 'playing').forEach(cancel);
      return ok(open(a, { status: 'playing', start_at: iso(3 * SEC), started_at: iso(), ghosts },
                     { ready: true, confident: a.p_confident === true }));
    },

    join: (a: any) => {
      const b = find(a.p_battle_id);
      if (!b) return err('not_found');
      if (staying(b).some((m) => m.student_id === a.p_student_id)) return ok(b);
      if (b.status !== 'waiting') return err('gone');
      if (passed(b.created_at, 10 * MIN)) { cancel(b); store.commit(); return err('gone'); }
      fold(a.p_student_id, b.id);
      enter(b, a.p_student_id);
      store.commit();
      return ok(b);
    },

    ready: (a: any) => write(a, (b, me) => {
      if (b.status === 'playing') return;
      if (!waiting(b)) return 'gone';
      me.ready = true;
    }),

    // 🎯 自信あり。始まったら変えられない
    declare: (a: any) => write(a, (b, me) => {
      if (!waiting(b)) return 'not_waiting';
      me.confident = a.p_on === true;
    }),

    /** はじめる。作った人だけ・2 人以上・全員が準備 OK の時だけ */
    start: (a: any) => write(a, (b) => {
      if (b.status === 'playing') return;
      if (!waiting(b)) return 'gone';
      if (b.host_student_id !== a.p_student_id) return 'not_host';
      if (staying(b).length < 2) return 'too_few';
      if (staying(b).some((m) => !m.ready)) return 'not_ready';
      const at = iso(3 * SEC);
      Object.assign(b, { status: 'playing', start_at: at, started_at: iso(), q_open_at: b.mode === 'buzzer' ? at : null });
    }, true),

    /** 1 問ぶんの答え。同じ問題には 1 回だけ */
    answer: (a: any) => write(a, (b, me) => {
      const ms = Math.max(0, Number(a.p_elapsed_ms) || 0), q = Number(a.p_q_index);
      if (b.status !== 'playing') return 'not_playing';
      if (b.mode === 'buzzer' && (q !== b.q_index || ms > b.q_limit_ms)) return 'late';
      if (!answersOf(b, me.student_id).some((e) => e.q_index === q)) {
        T('battle_events').push({ battle_id: b.id, student_id: me.student_id, q_index: q,
                                  is_correct: a.p_is_correct === true, elapsed_ms: ms, created_at: iso() });
      }
      if (b.mode === 'buzzer') settle(b);
    }),

    /** タイム勝負のゴール */
    finish: (a: any) => write(a, (b, me) => {
      if (b.status === 'finished') return;
      if (b.status !== 'playing') return 'not_playing';
      if (b.mode !== 'time') return 'bad_mode';
      if (!me.result) {
        me.result = { total_ms: Math.max(0, Number(a.p_total_ms) || 0),
                      miss_count: Math.max(0, Number(a.p_miss_count) || 0), cleared: a.p_cleared === true };
        b.first_finish_at = b.first_finish_at || iso();
      }
      settle(b);
    }),

    /** 期限が来たかを見る（画面が、来たと思った時に呼ぶ） */
    tick: (a: any) => write(a, (b) => {
      if (waiting(b) && passed(b.created_at, 10 * MIN)) cancel(b);
      else settle(b);
    }, true),

    /** やめる・あきらめる */
    leave: (a: any) => write(a, (b, me) => {
      if (b.status === 'playing') {
        if (!me.left_at) { me.left_at = iso(); me.finish_reason = 'forfeit'; }
        settle(b);
      } else if (waiting(b)) {
        if (b.host_student_id === me.student_id) cancel(b);   // 作った人がやめたら、部屋ごと閉じる
        else store.tables['battle_members'] = T('battle_members').filter((m) => m !== me);
      }
    }, true),
  };
}
