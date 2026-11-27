import test from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { QuizStore } from '../server/store.js';
import { createQuizApp } from '../server/app.js';
import type { GoogleAccess } from '../server/google.js';
import { snapshot } from './fixtures.js';
import type { ActivityView } from '../shared/types.js';

test('結束活動學生收到新活動通知，加入下一場後仍可讀舊結果', async () => {
  const store = new QuizStore(':memory:'); const teacher = store.session(); store.teacher(teacher.id, 'teacher');
  const one = store.session(); const a = store.create('teacher', '舊活動', 1, snapshot());
  store.join(one.id, a.id, 1, '舊組'); store.start(a.id); store.submit(one.id, a.id, '1', ['舊答案']); store.end(a.id);
  const fake: GoogleAccess = { authenticated: () => true, read: async () => snapshot(), list: async () => [], write: async () => {} };
  const app = createQuizApp(store, fake, 'http://localhost:5173');
  await new Promise<void>(done => app.http.listen(0, '127.0.0.1', done));
  const address = app.http.address(); assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  const request = (sid: string, path: string, body?: unknown) => fetch(url + '/api' + path, { headers: { Cookie: `quiz_sid=${sid}`, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }) });
  const socket = connect(url, { extraHeaders: { Cookie: `quiz_sid=${one.id}` }, transports: ['websocket'], forceNew: true });
  try {
    await new Promise<void>((done, reject) => { socket.once('connect', done); socket.once('connect_error', reject); });
    const preview = await request(teacher.id, '/source', { spreadsheetId: 'fixture' });
    const source = await preview.json();
    const changed = new Promise<void>((done, reject) => { const timeout = setTimeout(() => reject(new Error('未收到活動通知')), 2000); socket.once('changed', () => { clearTimeout(timeout); done(); }); });
    const created = await request(teacher.id, '/activities', { title: '下一場', groups: 2, spreadsheetId: source.spreadsheetId, previewId: source.previewId });
    assert.equal(created.status, 201); const next = await created.json() as { id: string }; await changed;
    const list = await (await request(one.id, '/activities')).json() as { id: string }[];
    assert.ok(list.some(x => x.id === next.id)); assert.ok(list.some(x => x.id === a.id));
    assert.equal((await request(one.id, `/activities/${next.id}/join`, { number: 2, name: '新組' })).status, 200);
    const me = await (await request(one.id, '/me')).json() as { activity: string }; assert.equal(me.activity, next.id);
    const old = await (await request(one.id, `/activities/${a.id}`)).json() as ActivityView;
    assert.equal(old.mine?.name, '舊組'); assert.equal(old.submissions[0].answers[0], '舊答案');
    const rivals = [store.session(), store.session()];
    const joined = await Promise.all(rivals.map((s, i) => request(s.id, `/activities/${next.id}/join`, { number: 1, name: `競爭組${i}` })));
    assert.equal(joined.filter(r => r.ok).length, 1); assert.equal(joined.filter(r => r.status === 400).length, 1);
    assert.equal(store.groups(next.id).filter(g => rivals.some(s => s.id === g.sid)).length, 1);
  } finally { socket.disconnect(); await app.close(); }
});

test('fixture 整合：師生資料隔離、Socket.IO 不洩漏他組送出、結束自動回寫與重試', async () => {
  const store = new QuizStore(':memory:'); const teacher = store.session(); store.teacher(teacher.id, 'teacher');
  const a = store.create('teacher', '整合活動', 2, snapshot());
  const one = store.session(); const two = store.session(); store.join(one.id, a.id, 1, '一組'); store.join(two.id, a.id, 2, '二組'); store.start(a.id);
  const written: string[] = []; let fail = true;
  const google: GoogleAccess = { authenticated: () => true, list: async () => [], read: async () => snapshot(), write: async (_owner, _snapshot, q) => { if (q.no === '2' && fail) throw new Error('fixture 網路中斷'); written.push(q.no); } };
  const app = createQuizApp(store, google, 'http://localhost:5173');
  await new Promise<void>(done => app.http.listen(0, '127.0.0.1', done)); const address = app.http.address(); assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  const request = (sid: string, path: string, body?: unknown) => fetch(url + '/api' + path, { headers: { Cookie: `quiz_sid=${sid}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
  const studentSocket = connect(url, { extraHeaders: { Cookie: `quiz_sid=${two.id}` }, transports: ['websocket'], forceNew: true });
  let changes = 0; studentSocket.on('changed', () => { changes++; });
  try {
    await new Promise<void>((done, reject) => { studentSocket.once('connect', done); studentSocket.once('connect_error', reject); });
    assert.equal((await request(one.id, `/activities/${a.id}/answers`, { no: '1', answers: ['答案'] })).status, 200);
    const hidden = await (await request(two.id, `/activities/${a.id}`)).json() as ActivityView; assert.equal(hidden.submissions.length, 0);
    const teacherView = await (await request(teacher.id, `/activities/${a.id}`)).json() as ActivityView;
    assert.equal(teacherView.joinedCount, 2); assert.equal(teacherView.submissions[0].rank, 1);
    assert.equal(changes, 0);
    assert.equal((await request(two.id, `/activities/${a.id}/end`, {})).status, 400);
    await request(two.id, `/activities/${a.id}/answers`, { no: '2', answers: ['a', 'b'] });
    await request(teacher.id, `/activities/${a.id}/end`, {});
    for (let i = 0; i < 30 && store.jobs(a.id).some(j => j.status === 'PENDING' || j.status === 'WRITING'); i++) await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(written, ['1']); assert.equal(store.jobs(a.id).find(j => j.no === '2')?.status, 'FAILED'); assert.equal(store.jobs(a.id).some(j => j.no === '3'), false);
    const results = await (await request(two.id, `/activities/${a.id}`)).json() as ActivityView; assert.equal(results.submissions.length, 2);
    fail = false; await request(teacher.id, `/activities/${a.id}/retry/2`, {});
    for (let i = 0; i < 30 && store.jobs(a.id).find(j => j.no === '2')?.status !== 'SUCCEEDED'; i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(store.jobs(a.id).find(j => j.no === '2')?.status, 'SUCCEEDED'); assert.equal(store.submissions(a.id).find(s => s.no === '2')?.rank, 1);
    assert.deepEqual(written, ['1', '2']);
  } finally { studentSocket.disconnect(); await app.close(); }
});

test('fixture HTTP 併發：重複送出只成功一次，各組順位唯一', async () => {
  const store = new QuizStore(':memory:'); const a = store.create('teacher', '併發測試', 2, snapshot());
  const one = store.session(); const two = store.session(); store.join(one.id, a.id, 1, '甲'); store.join(two.id, a.id, 2, '乙');
  const fake: GoogleAccess = { authenticated: () => false, read: async () => snapshot(), list: async () => [], write: async () => { throw new Error('fixture 未授權'); } };
  const app = createQuizApp(store, fake, 'http://localhost:5173');
  await new Promise<void>(done => app.http.listen(0, '127.0.0.1', done)); const address = app.http.address(); assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api`;
  try {
    const listing = await (await fetch(base + '/activities')).json() as { id: string }[]; assert.equal(listing[0].id, a.id);
    const rejected = await fetch(base + `/activities/${a.id}/answers`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `quiz_sid=${one.id}` }, body: JSON.stringify({ no: '1', answers: ['太早'] }) });
    assert.equal(rejected.status, 400); assert.equal(store.submissions(a.id).length, 0); store.start(a.id);
    const requests = [one, one, one, two, two, two].map(s => fetch(base + `/activities/${a.id}/answers`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `quiz_sid=${s.id}` }, body: JSON.stringify({ no: '1', answers: ['答'] }) }));
    const responses = await Promise.all(requests); assert.equal(responses.filter(r => r.ok).length, 2);
    assert.deepEqual(store.submissions(a.id).map(s => s.rank), [1, 2]);
    const forbiddenOrigin = await fetch(base + '/activities', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.invalid' }, body: '{}' }); assert.equal(forbiddenOrigin.status, 403);
  } finally { await app.close(); }
});
