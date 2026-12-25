/* ------------------------------------------------------------------
   週の表（/admin/booking/week）の中身を、ブラウザの中で組み立てる。

   本番はサーバーが組み立てて返す画面。build-juku.mjs が、本番の画面の
   「サーバーで読む」1行だけをこの関数に差し替えている（見た目は本番のまま）。
   読む表と、表の組み立て（src/utils/summary/week.mjs）は本番と同じ。
   ------------------------------------------------------------------ */
import { useEffect, useState } from 'react';
import { buildWeekTable } from '@/src/utils/summary/week.mjs';
import { createDemoClient } from './index';
import { SCHOOL } from './seed';

export function useWeekTable(): any {
  const [week, setWeek] = useState(() => buildWeekTable([], [], null));
  useEffect(() => {
    const db = createDemoClient();
    Promise.all([
      db.from('booking_accounts').select('*').eq('school_id', SCHOOL),
      db.from('booking_settings').select('*').eq('school_id', SCHOOL).maybeSingle(),
    ]).then(([accounts, settings]: any[]) => setWeek(buildWeekTable(accounts.data, [], settings.data)));
  }, []);
  return week;
}
