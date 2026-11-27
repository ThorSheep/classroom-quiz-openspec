import type { Activity, Group, Submission } from '../shared/types.js';

function cell(value: string) {
  const safe = /^[\s]*[=+@\-\t\r]/u.test(value) || /^[\t\r]/u.test(value) ? "'" + value : value;
  return /[",\r\n]/u.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
}
export function exportFilename(a: Pick<Activity, 'title' | 'id'>, date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)!.value;
  // 控制字元不得進入下載檔名。
  // eslint-disable-next-line no-control-regex
  const clean = a.title.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/gu, '_').replace(/[ .]+$/u, '') || '未命名活動';
  return `搶答結果_${clean}_${a.id}_${get('year')}${get('month')}${get('day')}-${get('hour')}${get('minute')}${get('second')}.csv`;
}
export function exportCsv(a: Activity, groups: Group[], submissions: Submission[]) {
  const questions = a.snapshot.questions.filter(q => a.selected.includes(q.no));
  const entries = questions.map(q => ({ q, answers: submissions.filter(s => s.no === q.no).sort((a, b) => a.rank - b.rank), absent: groups.filter(g => !submissions.some(s => s.no === q.no && s.groupNo === g.number)) }));
  const accepted = Math.max(0, ...entries.map(e => e.answers.length));
  const absent = Math.max(0, ...entries.map(e => e.absent.length));
  const header = ['題號', '子題', '題目'];
  for (let i = 1; i <= accepted; i++) header.push(`第${i}順位組別`, `第${i}順位答案`);
  for (let i = 1; i <= absent; i++) header.push(`未作答組別${i}`, `未作答狀態${i}`);
  const name = (number: number) => { const g = groups.find(g => g.number === number); return `第${number}組${g?.name ? '-' + g.name : ''}`; };
  const rows = [header];
  for (const { q, answers, absent: missing } of entries) q.parts.forEach((part, index) => {
    const row = [q.no, q.parts.length > 1 ? part.label : '', part.prompt];
    for (let i = 0; i < accepted; i++) row.push(answers[i] ? name(answers[i].groupNo) : '', answers[i]?.answers[index] ?? '');
    for (let i = 0; i < absent; i++) row.push(missing[i] ? name(missing[i].number) : '', missing[i] ? '未作答' : '');
    rows.push(row);
  });
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
