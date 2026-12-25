/* ------------------------------------------------------------------
   日本の祝日を計算で出す。

   本番は、予約を1か月ぶん作る時に外の祝日の一覧を読みに行く。
   体験版は、見る人のブラウザから外へ問い合わせないように、ここで計算する。
   名前の付け方（「春分の日 振替休日」など）は、本番が読む一覧に合わせてある。
   ------------------------------------------------------------------ */
function pad(n: number) { return ('0' + n).slice(-2); }

/** その年の祝日。{ '2027-01-01': '元日', … } */
export function holidaysOf(year: number): Record<string, string> {
  const day = (m: number, d: number) => new Date(year, m - 1, d);
  const key = (m: number, d: number) => {
    const t = day(m, d);
    return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  };
  /** m月の第n月曜 */
  const monday = (m: number, n: number) => 1 + ((8 - day(m, 1).getDay()) % 7) + (n - 1) * 7;
  /** 春分・秋分の日（1980〜2099年に使える式） */
  const equinox = (base: number) =>
    Math.floor(base + 0.242194 * (year - 1980)) - Math.floor((year - 1980) / 4);
  const keiro = monday(9, 3), shubun = equinox(23.2488);

  const list: [number, number, string][] = [
    [1, 1, '元日'], [1, monday(1, 2), '成人の日'], [2, 11, '建国記念の日'], [2, 23, '天皇誕生日'],
    [3, equinox(20.8431), '春分の日'], [4, 29, '昭和の日'],
    [5, 3, '憲法記念日'], [5, 4, 'みどりの日'], [5, 5, 'こどもの日'],
    [7, monday(7, 3), '海の日'], [8, 11, '山の日'], [9, keiro, '敬老の日'], [9, shubun, '秋分の日'],
    [10, monday(10, 2), 'スポーツの日'], [11, 3, '文化の日'], [11, 23, '勤労感謝の日'],
  ];
  const out: Record<string, string> = {};
  list.forEach(([m, d, name]) => { out[key(m, d)] = name; });
  // 日曜に当たったら、その後の最初の「祝日でない日」が振替休日
  list.filter(([m, d]) => day(m, d).getDay() === 0).forEach(([m, d, name]) => {
    let k = d + 1;
    while (out[key(m, k)]) k++;
    out[key(m, k)] = `${name} 振替休日`;
  });
  // 敬老の日と秋分の日にはさまれた1日は休みになる
  if (shubun - keiro === 2) out[key(9, keiro + 1)] = '国民の休日';
  return out;
}

/** その日（'YYYY-MM-DD'）が祝日なら名前、ちがえば undefined */
export function holidayName(date: string): string | undefined {
  return holidaysOf(Number(date.slice(0, 4)))[date];
}
