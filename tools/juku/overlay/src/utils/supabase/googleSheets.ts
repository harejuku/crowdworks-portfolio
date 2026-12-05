// 体験版だけの差し替え。
// 本番はここでサービスアカウントを使って Google スプレッドシートにつなぐが、
// 体験版はブラウザの中の架空のシート（demo/sheets.ts）を返す。
// 読み取り側（billing.ts）は googleapis を呼んでいるつもりのまま動く。
import { getDemoSheets } from './demo/sheets';

export async function getSheets(): Promise<any> {
  return getDemoSheets();
}

// 本番は 2026-11 に読み取りを「429 の時だけやり直す」この 2 つの関数に通すようになった。
// 架空のシートは上限に当たらないので、そのまま読むだけ（batchGet は範囲ごとに get を呼んで束ねる）。
export function sheetsGetValues(sheets: any, params: any, _opts?: unknown) {
  return sheets.spreadsheets.values.get(params);
}

export async function sheetsBatchGetValues(sheets: any, params: any, _opts?: unknown) {
  const ranges: string[] = params.ranges || [];
  const parts = await Promise.all(ranges.map((range) => sheets.spreadsheets.values.get({ ...params, range })));
  return { data: { valueRanges: parts.map((p: any, i: number) => ({ range: ranges[i], values: p.data.values })) } };
}
