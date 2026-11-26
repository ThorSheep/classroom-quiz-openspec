// Google transport 在此檔案被測試替身取代；不代表實際 Google API 已通過。
import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleGateway } from '../server/google.js';
import { parseSheet } from '../server/parser.js';
import { fixture, snapshot } from './fixtures.js';
function gateway(request: (...args: unknown[]) => Promise<unknown>) {
  const instance = new GoogleGateway({ clientId: '', clientSecret: '', redirectUri: 'http://localhost:3001/api/auth/google/callback' });
  Object.defineProperty(instance, 'request', { value: request }); return instance;
}

test('AC-GNA-04：非法識別與缺少第一工作表不改讀其他來源', async () => {
  let calls = 0;
  const g = gateway(async () => { calls++; return { properties: { title: 'fixture' }, sheets: [] }; });
  await assert.rejects(g.read('owner', '../invalid'), /識別無效/);
  assert.equal(calls, 0);
  await assert.rejects(g.read('owner', 'fixture'), /第一工作表不存在/);
  assert.equal(calls, 1);
  let step = 0;
  const missing = gateway(async () => ++step === 1
    ? { properties: { title: 'fixture' }, sheets: [{ properties: { index: 0, sheetId: 1, title: '第一張' } }] }
    : { sheets: [{ properties: { index: 1, sheetId: 2, title: '第二張' } }] });
  await assert.rejects(missing.read('owner', 'fixture'), /無法讀取第一工作表/);
});

test('AC-GNA-02/04、GNW-07：Google 錯誤轉為可重試說明，不回傳假清單或洩漏原始錯誤', async () => {
  for (const [status, message] of [[401, /授權已失效/], [403, /讀取.*編輯權限/], [404, /找不到線上試算表/], [500, /檢查連線後重試/], [undefined, /檢查連線後重試/]] as const) {
    const g = new GoogleGateway({ clientId: '', clientSecret: '', redirectUri: 'http://localhost:3101/api/auth/google/callback' });
    const client = { request: async () => { throw Object.assign(new Error('fixture-private-detail'), { response: status ? { status } : undefined }); } };
    Object.defineProperty(g, 'clients', { value: new Map([['owner', client]]) });
    await assert.rejects(g.list('owner', '測試'), message);
    assert.equal(g.authenticated('owner'), status !== 401);
    if (status === 401) Object.defineProperty(g, 'clients', { value: new Map([['owner', client]]) });
    await assert.rejects(g.read('owner', 'fixture'), message);
  }
});
test('AC-GNA-03：transport fixture 僅讀取第一工作表，範圍依真實名稱組成', async () => {
  const sheet = fixture([1, 3], 2, 3); const urls: string[] = [];
  const g = gateway(async (_owner, raw) => {
    const url = String(raw); urls.push(url);
    if (urls.length === 1) return { properties: { title: 'fixture source' }, sheets: [{ properties: { index: 1, sheetId: 98, title: '不應讀取' } }, { properties: { index: 0, sheetId: sheet.sheetId, title: sheet.title } }] };
    return { sheets: [{ properties: { sheetId: sheet.sheetId, title: sheet.title, index: 0 }, merges: sheet.merges, data: [{ rowData: sheet.values.map(row => ({ values: row.map(formattedValue => ({ formattedValue })) })) }] }] };
  });
  const result = await g.read('owner', 'fixture'); assert.equal(result.questions.length, 2); assert.equal(result.questions[1].parts.length, 3);
  assert.equal(new URL(urls[1]).searchParams.get('ranges'), "'老師的''學習單'"); assert.equal(urls.length, 2);
});
test('AC-GNW-01/08/10：transport fixture 重新定位、完整題號批次 RAW 覆寫、不寫子題標記', async () => {
  const calls: unknown[][] = []; const original = snapshot(); const current = parseSheet('fixture-sheet', fixture([1, 2, 1], 8, 5));
  const g = gateway(async (...args) => { calls.push(args); return { totalUpdatedCells: 2, responses: [{ updatedCells: 1 }, { updatedCells: 1 }] }; });
  g.read = async () => current;
  await g.write('owner', original, original.questions[1], ['=1+1', '後來的答案']);
  const body = calls[0][3] as { valueInputOption: string; data: { range: string; values: string[][] }[] };
  assert.equal(body.valueInputOption, 'RAW'); assert.equal(body.data.length, 2);
  assert.deepEqual(body.data.map(d => d.values[0][0]), ['=1+1', '後來的答案']);
  assert.ok(body.data[0].range.endsWith('M15')); assert.ok(body.data[1].range.endsWith('M16'));
});
test('AC-GNA-05：表格移至 A1、Google 省略零起始索引及 sheetId=0 仍可辨識', async () => {
  const sheet = fixture([2], -3, -1); let calls = 0;
  const g = gateway(async () => {
    calls++;
    if (calls === 1) return { properties: { title: 'A1 fixture' }, sheets: [{ properties: { index: 1, sheetId: 9, title: '第二張' } }, { properties: { title: '第一張' } }] };
    return { sheets: [{ properties: { title: '第一張' }, merges: sheet.merges.map(m => ({ ...m, startColumnIndex: m.startColumnIndex || undefined, startRowIndex: m.startRowIndex || undefined })), data: [{ rowData: sheet.values.map(row => ({ values: row.map(formattedValue => ({ formattedValue })) })) }] }] };
  });
  const parsed = await g.read('owner', 'fixture'); assert.equal(parsed.sheetId, 0); assert.equal(parsed.sheetTitle, '第一張'); assert.equal(parsed.questions[0].parts.length, 2);
});
test('AC-GNW-04：API 未確認整題成功時不得顯示成功', async () => {
  const original = snapshot();
  for (const response of [{ totalUpdatedCells: 1, responses: [{ updatedCells: 1 }] }, { totalUpdatedCells: 2, responses: [{ updatedCells: 2 }] }]) {
    const g = gateway(async () => response); g.read = async () => original;
    await assert.rejects(g.write('owner', original, original.questions[1], ['a', 'b']), /未確認/);
  }
});

test('AC-GNW-06/07：回應遺失重試寫相同答案，403 寫入失敗不誤報成功', async () => {
  const original = snapshot(); const payloads: unknown[] = []; let lost = true;
  const g = gateway(async (...args) => {
    payloads.push(args[3]);
    if (lost) { lost = false; throw new Error('fixture 已寫入但回應遺失'); }
    return { totalUpdatedCells: 1, responses: [{ updatedCells: 1 }] };
  });
  g.read = async () => original;
  await assert.rejects(g.write('owner', original, original.questions[0], ['固定答案']), /回應遺失/);
  await g.write('owner', original, original.questions[0], ['固定答案']);
  assert.deepEqual(payloads[0], payloads[1]);
  const denied = new GoogleGateway({ clientId: '', clientSecret: '', redirectUri: 'http://localhost:3101/api/auth/google/callback' });
  Object.defineProperty(denied, 'clients', { value: new Map([['owner', { request: async () => { throw { response: { status: 403 } }; } }]]) });
  denied.read = async () => original;
  await assert.rejects(denied.write('owner', original, original.questions[0], ['固定答案']), /編輯權限/);
});
test('AC-GNW-09：第一工作表被替換或題目內容衝突時不發出寫入', async () => {
  const original = snapshot(); let writes = 0;
  const g = gateway(async () => { writes++; }); g.read = async () => ({ ...original, sheetId: 99 });
  await assert.rejects(g.write('owner', original, original.questions[0], ['a']), /已被替換/);
  const changed = fixture(); changed.values[4][2] = '已換成不同題目'; g.read = async () => parseSheet('fixture-sheet', changed);
  await assert.rejects(g.write('owner', original, original.questions[0], ['a']), /無法唯一對應/); assert.equal(writes, 0);
});
test('AC-GNA-02：未設定 OAuth 或 state 不合法時拒絕，不呼叫 Google', async () => {
  const g = new GoogleGateway({ clientId: '', clientSecret: '', redirectUri: 'http://localhost:3001/api/auth/google/callback' });
  assert.throws(() => g.begin('s'), /尚未設定/);
  await assert.rejects(g.finish('s', 'invalid', 'invalid'), /驗證已失效/); assert.equal(g.authenticated('owner'), false);
});
