// 僅供測試的範本結構 fixture；不是 Google 線上整合結果。
import { parseSheet, type GridSheet } from '../server/parser.js';
export function fixture(kinds = [1, 2, 1], rowOffset = 0, colOffset = 0): GridSheet {
  const values: string[][] = []; const merges: GridSheet['merges'] = [];
  const put = (r: number, c: number, v: string) => { values[r] ??= []; values[r][c] = v; };
  const merge = (r: number, c: number, height: number, width: number) => merges.push({ startRowIndex: r, endRowIndex: r + height, startColumnIndex: c, endColumnIndex: c + width });
  let r = rowOffset + 3; const c = colOffset + 1;
  put(r, c, '題號'); put(r, c + 1, '題目'); put(r, c + 5, '作答'); merge(r, c + 1, 1, 4); merge(r, c + 5, 1, 2); r++;
  kinds.forEach((parts, i) => {
    put(r, c, String(i + 1)); if (parts > 1) merge(r, c, parts, 1);
    for (let p = 0; p < parts; p++) {
      put(r + p, c + 1, `題目 ${i + 1} 子題 ${p + 1}`); merge(r + p, c + 1, 1, 4);
      if (parts > 1) put(r + p, c + 5, `（${p + 1}）`); else merge(r + p, c + 5, 1, 2);
    }
    r += parts + 1;
  });
  return { sheetId: 17, title: "老師的'學習單", values, merges };
}
export const snapshot = () => parseSheet('fixture-sheet', fixture());
