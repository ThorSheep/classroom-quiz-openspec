import type { Question, Snapshot } from '../shared/types.js';
export interface Merge { startRowIndex: number; endRowIndex: number; startColumnIndex: number; endColumnIndex: number }
export interface GridSheet { sheetId: number; title: string; values: string[][]; merges: Merge[] }
export const normalize = (v: string) => v.normalize('NFKC').trim();
export function parseSheet(spreadsheetId: string, sheet: GridSheet, title = sheet.title): Snapshot {
  const value = (r: number, c: number) => normalize(String(sheet.values[r]?.[c] ?? ''));
  const region = (r: number, c: number): Merge => sheet.merges.find(m => r >= m.startRowIndex && r < m.endRowIndex && c >= m.startColumnIndex && c < m.endColumnIndex)
    ?? { startRowIndex: r, endRowIndex: r + 1, startColumnIndex: c, endColumnIndex: c + 1 };
  const headers: { row: number; number: number; prompt: number; answer: number; end: number }[] = [];
  sheet.values.forEach((row, r) => row.forEach((_, c) => {
    if (value(r, c) !== '題號') return;
    const p = row.findIndex((_, j) => j > c && value(r, j) === '題目');
    const a = row.findIndex((_, j) => j > p && p > c && value(r, j) === '作答');
    if (a > p && p > c) headers.push({ row: r, number: c, prompt: p, answer: a, end: region(r, a).endColumnIndex });
  }));
  if (headers.length !== 1) throw new Error('無法唯一辨識「題號／題目／作答」表頭，請保留範本結構後重新載入。');
  const h = headers[0]; const questions: Question[] = []; const seen = new Set<string>();
  const fail = (r: number, detail: string): never => { throw new Error(`第 ${r + 1} 列：${detail}，請修正後重新載入。`); };
  for (let r = h.row + 1; r < sheet.values.length; r++) {
    const raw = value(r, h.number);
    if (!raw) {
      if (value(r, h.prompt)) fail(r, '題目缺少可歸屬的題號');
      continue;
    }
    // 空白分隔列有時橫向合併，只有含正整數的題號才是題目。
    if (!/^[1-9]\d*$/.test(raw)) fail(r, '題號必須為正整數');
    const no = String(Number(raw)); if (seen.has(no)) fail(r, '題號重複'); seen.add(no);
    const n = region(r, h.number);
    if (n.startRowIndex !== r || n.startColumnIndex !== h.number || n.endColumnIndex !== h.number + 1) fail(r, '題號合併範圍不正確');
    const grouped = n.endRowIndex > r + 1; const parts: Question['parts'] = [];
    for (let pr = r; pr < n.endRowIndex; pr++) {
      const prompt = value(pr, h.prompt); if (!prompt) fail(pr, '題目內容缺失');
      let col = h.answer; let label = '1';
      if (grouped) {
        const marker = /^\(([1-9]\d*)\)$/.exec(value(pr, h.answer));
        if (!marker || Number(marker[1]) !== parts.length + 1) fail(pr, '子題標記需從（1）起連續且不得重複');
        label = marker![1]; col++;
      }
      const answer = region(pr, col);
      if (col >= h.end || answer.startRowIndex !== pr || answer.endRowIndex !== pr + 1 || answer.startColumnIndex !== col || answer.endColumnIndex !== h.end) fail(pr, '作答區無法唯一對應或跨越子題');
      parts.push({ label, prompt, row: pr, col });
    }
    questions.push({ no, parts }); r = n.endRowIndex - 1;
  }
  if (!questions.length) throw new Error('第一工作表沒有可辨識題目，請修正後重新載入。');
  return { spreadsheetId, sheetId: sheet.sheetId, sheetTitle: sheet.title, title, questions };
}
export function relocate(original: Question, current: Snapshot): Question {
  const matches = current.questions.filter(q => q.no === original.no && q.parts.length === original.parts.length && q.parts.every((p, i) => p.label === original.parts[i].label && normalize(p.prompt) === normalize(original.parts[i].prompt)));
  if (matches.length !== 1) throw new Error(`題號 ${original.no} 的來源已改動或無法唯一對應，請恢復題目結構後重試。`);
  return matches[0];
}
export function cellRange(title: string, row: number, col: number): string {
  let letters = ''; for (let n = col + 1; n; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + (n - 1) % 26) + letters;
  return `'${title.replaceAll("'", "''")}'!${letters}${row + 1}`;
}
