import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { QuizStore } from '../server/store.js';
import { snapshot } from './fixtures.js';

function setup(clock?: () => number) {
  const store = new QuizStore(':memory:', clock); const teacher = store.session(); store.teacher(teacher.id, 'teacher');
  const a = store.create('teacher', '測試活動', 3, snapshot());
  const one = store.session(); const two = store.session(); store.join(one.id, a.id, 1, '火箭隊'); store.join(two.id, a.id, 2, '海風隊');
  return { store, a, one, two };
}

test('AC-GP-11/12/13：結束後加入下一場，舊結果與組名保留', () => {
  const { store, a, one } = setup();
  try {
    const next = store.create('teacher', '下一場', 2, snapshot());
    assert.throws(() => store.join(one.id, next.id, 2, '新組'), /等待原活動結束/);
    store.start(a.id);
    store.submit(one.id, a.id, '1', ['原答案']);
    assert.throws(() => store.join(one.id, next.id, 2, '新組'), /等待原活動結束/);
    store.end(a.id);
    assert.throws(() => store.join(one.id, a.id, 3, '改組'), /不能改組/);
    assert.throws(() => store.join(one.id, next.id, 2, ' '), /必填/);
    assert.equal(store.session(one.id).activity, a.id);
    store.join(one.id, next.id, 2, '新組');
    assert.equal(store.session(one.id).activity, next.id);
    assert.equal(store.session(one.id).groupNo, 2);
    const old = store.view(one.id, a.id, false);
    assert.equal(old.mine?.name, '火箭隊');
    assert.equal(old.submissions[0].answers[0], '原答案');
    assert.equal(old.submissions[0].rank, 1);
    assert.equal(store.jobs(a.id).length, 1);
    assert.throws(() => store.submit(one.id, a.id, '3', ['重送']), /請先加入/);
  } finally { store.close(); }
});
test('AC-GP-03/04/05/06：組名必填、唯一占用、身分鎖定', () => {
  const { store, a, one } = setup(); const outsider = store.session();
  assert.throws(() => store.join(outsider.id, a.id, 3, '  '), /必填/);
  assert.throws(() => store.join(outsider.id, a.id, 1, '搶同組'), /占用/);
  assert.throws(() => store.join(one.id, a.id, 3, '改名'), /不能改組/);
  assert.equal(store.session(one.id).groupNo, 1); store.close();
});
test('AC-AS-01/02/04/05/06、QR-02：整題必填、只接受一次，順位及他組資料不外洩', () => {
  const { store, a, one, two } = setup(); store.start(a.id);
  assert.throws(() => store.submit(one.id, a.id, '2', ['a', '  ']), /皆必填/);
  assert.equal(store.submissions(a.id).length, 0);
  store.submit(one.id, a.id, '2', ['錯答案', 'b']); store.submit(two.id, a.id, '2', ['c', 'd']);
  assert.throws(() => store.submit(one.id, a.id, '2', ['再次', '再次']), /已送出/);
  const own = store.view(two.id, a.id, false); assert.equal(own.submissions.length, 1); assert.equal('rank' in own.submissions[0], false);
  assert.equal(own.groups.length, 1); assert.equal(own.joinedCount, undefined);
  assert.deepEqual(store.submissions(a.id).map(s => s.rank), [1, 2]);
  const teacher = store.session(); store.teacher(teacher.id, 'teacher'); assert.equal(store.view(teacher.id, a.id, true).submissions.length, 2);
  store.end(a.id); assert.equal(store.view(two.id, a.id, false).submissions.length, 2); assert.equal(store.jobs(a.id).length, 1); store.close();
});
test('全題、手動結束：時間經過不結束，零組可開始，多次結束不重建工作', () => {
  let now = 1000; const { store, a, one } = setup(() => now); store.start(a.id); now += 99999999;
  store.submit(one.id, a.id, '1', ['仍可回答']);
  assert.equal(store.activity(a.id).phase, 'RUNNING'); store.end(a.id); store.end(a.id);
  assert.equal(store.jobs(a.id).length, 1); assert.throws(() => store.start(a.id), /新活動/);
  const empty = store.create('teacher', '零組', 2, snapshot()); store.start(empty.id); store.end(empty.id);
  assert.equal(store.jobs(empty.id).length, 0); store.close();
});
test('AC-GP-02/07：開始後不能新加入，但既有身分可恢復並續答', () => {
  const { store, a, one } = setup(); store.start(a.id); const other = store.session();
  assert.throws(() => store.join(other.id, a.id, 3, '晚到'), /不能再加入/);
  store.submit(one.id, a.id, '1', ['a']); assert.equal(store.session(one.id).activity, a.id);
  store.submit(one.id, a.id, '3', ['b']); assert.equal(store.submissions(a.id).length, 2); store.close();
});

test('AC-AS-03、QA-06：活動範圍與手動結束階段檢查', () => {
  let now = 1000; const { store, a, one } = setup(() => now);
  try {
    const stranger = store.session(); store.start(a.id);
    assert.throws(() => store.submit(stranger.id, a.id, '1', ['a']), /請先加入/);
    assert.throws(() => store.submit(one.id, a.id, '99', ['a']), /完整填答/);
    now = 2000; store.end(a.id);
    assert.throws(() => store.submit(one.id, a.id, '1', ['a']), /搶答階段/);
    assert.throws(() => store.join(stranger.id, a.id, 3, '晚到'), /不能再加入/);
    assert.equal(store.submissions(a.id).length, 0);
    const untimed = store.create('teacher', '不倒數', 1, snapshot()); store.start(untimed.id);
    now += 1_000_000; assert.equal(store.activity(untimed.id).phase, 'RUNNING');
  } finally { store.close(); }
});
test('全題建立及重載，增刪題目並在開始後凍結', () => {
  const { store, a } = setup(); const changed = snapshot(); changed.questions = changed.questions.slice(0, 1);
  store.reload(a.id, changed); assert.deepEqual(store.activity(a.id).selected, ['1']);
  store.reload(a.id, snapshot()); assert.deepEqual(store.activity(a.id).selected, ['1','2','3']);
  assert.throws(() => store.reload(a.id, { ...changed, questions: [] }), /有效題目/);
  store.start(a.id); assert.throws(() => store.reload(a.id, snapshot()), /不能重新載入/);
  assert.throws(() => store.create('t', '空來源', 1, { ...changed, questions: [] }), /有效的完整題號/); store.close();
});
test('AC-GP-09/10、GNW-05：SQLite 跨重啟保留結果、工作與占用；不儲存草稿或 Token', () => {
  const dir = mkdtempSync(join(tmpdir(), 'classroom-quiz-test-')); const path = join(dir, 'quiz.sqlite');
  let store = new QuizStore(path); const s = store.session(); const a = store.create('t', '持久活動', 1, snapshot());
  store.join(s.id, a.id, 1, '持久組'); store.start(a.id); store.submit(s.id, a.id, '1', ['答案']); store.end(a.id); store.job(a.id, '1', 'WRITING'); store.close();
  store = new QuizStore(path); assert.equal(store.session(s.id).activity, a.id); assert.equal(store.submissions(a.id)[0].answers[0], '答案');
  assert.equal(store.jobs(a.id)[0].status, 'FAILED'); assert.equal(store.jobs(a.id)[0].attempts, 1); store.retry(a.id, '1');
  assert.equal(store.submissions(a.id)[0].rank, 1); assert.equal(store.jobs(a.id)[0].status, 'PENDING');
  assert.equal(store.db.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%draft%' OR name LIKE '%token%'").all().length, 0); store.close();
  assert.ok(resolve(dir).startsWith(resolve(tmpdir()) + '\\') || resolve(dir).startsWith(resolve(tmpdir()) + '/')); rmSync(dir, { recursive: true });
});
