/* ------------------------------------------------------------------
   画面の一部は、データベースを直接見るのではなく自分のサーバー（/api/…）を呼んでいる。
   静的なページとして書き出した体験版にはサーバーが無いので、
   ブラウザの fetch を横取りして、同じ答えを返す。

   ・/api/clear-list       … コースをクリアした生徒の一覧（本番はサーバーの鍵で塾内横断に読む）
   ・/api/booking/generate … 固定枠から1か月ぶんの予約を作る（体験版でも実際に作る）
   ・/api/booking/notify   … 予約が入ったことの通知（体験版では飛ばさない）
   ・/api/booking/calendar-sync … Googleカレンダーへの反映（体験版ではつながない）
   ・/api/mendan/notify・/api/trial/notify … 面談・体験の予約の通知（体験版では飛ばさない）
   ・/api/kanken-daily・/api/eiken-daily … 生徒ごとの「1日10字／20語」（体験版では作らない）
   ・/api/admin/range-diagnosis・/api/range-diagnosis … 「今日やること」の材料と、先生の固定
   ・/api/admin/kanken-override・/api/admin/eiken-override … 名簿で選ぶ検定の級（体験版には検定のコースが無い）
   ・/api/admin/exam-item-sources … テストの 1 問ずつが、ワークや教科書のどこから出たか（元の紙の写真は体験版に無い）
   ・/api/admin/exam-paper-images … 問題用紙の写真（架空のテストなので 0 枚。答えないと「読み込めませんでした」が出る）
   ------------------------------------------------------------------ */
import type { DemoStore } from './engine';
import { holidaysOf } from './holidays';
import { juniorHighOf } from './exams';

function json(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json' },
  });
}

function pad(n: number) { return ('0' + n).slice(-2); }
function ymd(d: Date) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

function datesOfMonth(year: number, month: number): string[] {
  const out: string[] = [];
  const last = new Date(year, month, 0).getDate();
  for (let i = 1; i <= last; i++) out.push(`${year}-${pad(month)}-${pad(i)}`);
  return out;
}
function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

export function installFetchShim(store: DemoStore, school: string) {
  if (typeof window === 'undefined') return;
  const original = window.fetch.bind(window);
  if ((window as any).__demoFetchInstalled) return;
  (window as any).__demoFetchInstalled = true;

  window.fetch = async function (input: any, init?: any): Promise<Response> {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const path = String(url).split('?')[0];

    /* --- クリア者一覧 --- */
    if (path.endsWith('/api/clear-list')) {
      const q = new URLSearchParams(String(url).split('?')[1] || '');
      const courseId = Number(q.get('course_id'));
      const list = (store.tables['student_progress'] || [])
        .filter((r) => r.school_id === school && Number(r.course_menu_id) === courseId && r.is_cleared)
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
        .slice(0, 100)
        .map((r) => ({ student_name: r.student_id, cleared_at: r.created_at }));
      return json({ list });
    }

    /* --- 固定枠から1か月ぶんの予約を作る --- */
    if (path.endsWith('/api/booking/generate')) {
      let body: any = {};
      try { body = JSON.parse(init && init.body ? init.body : '{}'); } catch (e) { /* 既定値で進む */ }
      const year = Number(body.year), month = Number(body.month);
      const result: any = {
        school_id: school, target: `${year}-${pad(month)}`,
        inserted: 0, skipped_existing: 0, skipped_closed: 0, skipped_special: 0,
        holidays_registered: 0, calendar: { skipped: true, created: 0, remaining: 0 },
      };

      const settings = (store.tables['booking_settings'] || [])
        .filter((s) => s.school_id === school)[0];
      if (!settings) { result.error = '予約受付設定が見つかりません'; return json({ ok: false, results: [result] }); }

      const weekly = settings.weekly_hours || {};
      const special = settings.special_days || {};
      // 先に、その月の祝日を休講に登録する（本番と同じ。開校日にした祝日と、もう終日休講の日は足さない）。
      // 下の「休講の日には作らない」が、祝日にもそのまま効く
      const allClosures = store.tables['booking_closures'] || (store.tables['booking_closures'] = []);
      const holidays = holidaysOf(year);
      datesOfMonth(year, month).forEach((date) => {
        if (!holidays[date] || special[date]) return;
        if (allClosures.some((c) => c.school_id === school && c.date === date && c.time == null)) return;
        allClosures.push({
          id: `hol-${date}`, school_id: school, date, time: null,
          reason: `祝日（${holidays[date]}）`, created_at: new Date().toISOString(),
        });
        result.holidays_registered++;
      });
      const closures = allClosures.filter((c) => c.school_id === school);
      const accounts = (store.tables['booking_accounts'] || [])
        .filter((a) => a.school_id === school && a.is_active);
      const bookings = store.tables['bookings'] || (store.tables['bookings'] = []);

      const taken = new Set(bookings
        .filter((b) => b.school_id === school && b.status === 'booked')
        .map((b) => `${b.account_id}_${b.date}_${b.time}`));

      const today = ymd(new Date());
      let n = bookings.length;

      datesOfMonth(year, month).forEach((date) => {
        accounts.forEach((acc) => {
          const slots = Array.isArray(acc.fixed_slots) ? acc.fixed_slots : [];
          slots.forEach((slot: any) => {
            const hours = weekly[String(slot.weekday)] || [];
            if (hours.indexOf(slot.time) < 0) return;      // 受付時間外の固定枠は作らない
            if (weekdayOf(date) !== slot.weekday) return;
            if (date < today) return;                       // 過去日は作らない
            // 特別開校日（ふだん休みの日を開けた日）に固定枠は作らない。
            // 来たい生徒が自分で取るか、塾が手で入れる決まりにしてある
            if (special[date]) { result.skipped_special++; return; }
            const closed = closures.some((c) => c.date === date && (c.time == null || c.time === slot.time));
            if (closed) { result.skipped_closed++; return; }

            const key = `${acc.id}_${date}_${slot.time}`;
            if (taken.has(key)) { result.skipped_existing++; return; }
            taken.add(key);
            bookings.push({
              id: `gen${n++}`, school_id: school, account_id: acc.id, date, time: slot.time,
              status: 'booked', source: 'auto', created_at: new Date().toISOString(), cancelled_at: null,
            });
            result.inserted++;
          });
        });
      });

      store.commit();
      return json({ ok: true, results: [result] });
    }

    /* --- 予約が入ったことの通知 --- */
    if (path.endsWith('/api/booking/notify')) {
      return json({ ok: true, skipped: 'demo' });
    }

    /* --- 面談・体験の予約が入ったことの通知（2026-10 に本番へ追加） --- */
    if (path.endsWith('/api/mendan/notify') || path.endsWith('/api/trial/notify')) {
      return json({ ok: true, skipped: 'demo' });
    }

    /* --- 名簿で先生が選ぶ「いま進める級」。検定のコースを入れていないので、選べる級は無い（欄ごと出ない） --- */
    if (path.endsWith('/api/admin/kanken-override') || path.endsWith('/api/admin/eiken-override')) {
      return json({ ranks: [] });
    }

    /* --- 漢検・英検の「きみの1日10字／20語」（2026-10 に本番へ追加）。
       本番は生徒画面を開くたびに、診断の結果から生徒ごとのコースを作る。
       体験版の生徒は診断を受けていない扱い＝何も作らず、「次はこれ」も出さない。
       答えないと画面がエラーをコンソールに出す（中身はそのまま動く）。 --- */
    if (path.endsWith('/api/kanken-daily') || path.endsWith('/api/eiken-daily')) {
      return json({ created: 0, status: null });
    }

    /* --- 「今日やること」の材料（2026-12-25 に体験版へ足した。先生の分析画面は、開いた時に自動で読む）。
       本番は、先生の固定・テスト期間・検定の進みなどを、サーバーの鍵で生徒ごとにまとめて読む。
       体験版にあるのは先生の固定だけ＝足す・外すは実際に動き、生徒の画面の先頭にも出る。 --- */
    const sensei = path.endsWith('/api/admin/range-diagnosis');
    if (sensei || path.endsWith('/api/range-diagnosis')) {
      let body: any = {};
      try { body = JSON.parse(init && init.body ? init.body : '{}'); } catch (e) { /* 空で進む */ }
      const roster = (store.tables['student_directory'] || []).filter((r) => r.school_id === school);
      const pins = store.tables['today_pins'] || (store.tables['today_pins'] = []);
      const material = (sid: string) => ({
        pins: pins.filter((p) => p.student_id === sid && !p.removed_at).sort((x, y) => x.sort - y.sort),
        open: [], cores: [], period: null, notEnrolled: false, ended: [],
      });

      if (body.action === 'today' && !sensei) return json(material(String(body.student_id || '')));
      if (body.action === 'today') {
        const wanted: string[] = body.student_ids || [];
        const servers: any = {}, daily: any = {};
        roster.filter((r) => wanted.indexOf(r.student_id) >= 0).forEach((r) => {
          const tags: string[] = r.tags || [];
          servers[r.student_id] = material(r.student_id);
          daily[r.student_id] = {
            kanken: null, eiken: null,
            grade: ['小5', '小6', '中1', '中2', '中3'].filter((g) => tags.indexOf(g) >= 0)[0] || null,
            isTeacher: tags.indexOf('講師') >= 0,
          };
        });
        return json(body.with_daily === true ? { servers, daily } : { servers });
      }
      if (body.action === 'list') return json({ open: [] });
      if (body.action === 'roster_info') {
        const info: any = {};
        roster.forEach((r) => { info[r.student_id] = { notEnrolled: false, junior_high_id: juniorHighOf(r.student_id) }; });
        return json({ info });
      }
      if (body.action === 'pin_add') {
        const last = pins.reduce((m, p) => (p.student_id === body.student_id && !p.removed_at ? Math.max(m, p.sort) : m), 0);
        const id = `pin${pins.length + 1}`;
        pins.push({ id, school_id: school, student_id: body.student_id, target_kind: body.target_kind,
                    target_ref: body.target_kind === 'text' ? '' : String(body.target_ref || ''),
                    label: body.label || '', due_on: body.due_on || null, sort: last + 1,
                    removed_at: null, created_at: new Date().toISOString() });
        store.commit();
        return json({ ok: true, id });
      }
      if (body.action === 'pin_remove') {
        const hit = pins.filter((p) => p.id === body.pin_id && !p.removed_at);
        hit.forEach((p) => { p.removed_at = new Date().toISOString(); });
        store.commit();
        return json({ ok: true, removed: hit.length });
      }
      return json({ error: '体験版では使えません。' }, 400);
    }

    /* --- テストの 1 問ずつの出どころ（2026-12-26 に体験版へ足した） --- */
    if (path.endsWith('/api/admin/exam-item-sources')) {
      const paperId = Number(new URLSearchParams(String(url).split('?')[1] || '').get('paper_id'));
      const sources = (store.tables['exam_item_sources'] || []).filter((s) => s.paper_id === paperId)
        .map((s) => ({ ...s, pages: [], handwritten: [] }));
      return json({ sources });
    }

    /* --- テストの問題用紙の写真（体験版には無い） --- */
    if (path.endsWith('/api/admin/exam-paper-images')) return json({ images: [] });

    /* --- Googleカレンダーへの反映 --- */
    if (path.endsWith('/api/booking/calendar-sync')) {
      return json({
        error: '体験版ではGoogleカレンダーにつないでいません。'
             + '本番では、この画面の予約とカレンダーの予定を突き合わせて、'
             + '足りない予定を追加し、取り消された予定を削除します。',
      }, 400);
    }

    return original(input, init);
  } as any;
}
