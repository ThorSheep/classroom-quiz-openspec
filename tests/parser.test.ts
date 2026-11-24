import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSheet, relocate, cellRange } from '../server/parser.js';
import { fixture } from './fixtures.js';

test('AC-GNA-05/06：可變題數、表頭位置、合併單題及多子題，不需要占位符', () => {
  for (const shape of [[1], [1, 2, 1], [2, 3, 1, 4, 1, 2]]) {
    const original = parseSheet('fixture', fixture(shape));
    const moved = parseSheet('fixture', fixture(shape, 8, 4));
    assert.deepEqual(original.questions.map(q => q.parts.length), shape);
    assert.deepEqual(moved.questions.map(q => q.parts.length), shape);
    for (const q of original.questions) {
      const newQ = relocate(q, moved);
      newQ.parts.forEach((p, i) => { assert.equal(p.row, q.parts[i].row + 8); assert.equal(p.col, q.parts[i].col + 4); });
    }
  }
});
test('AC-GNA-07：缺少作答區、重複題號、子題標記與多表頭拒絕解析', () => {
  const missing = fixture([1]); missing.merges = missing.merges.filter(m => !(m.startRowIndex === 4 && m.startColumnIndex === 6));
  assert.throws(() => parseSheet('f', missing), /作答區/);
  const duplicate = fixture([1, 1]); duplicate.values[6][1] = '1'; assert.throws(() => parseSheet('f', duplicate), /題號重複/);
  const marker = fixture([2]); marker.values[5][6] = '（1）'; assert.throws(() => parseSheet('f', marker), /子題標記/);
  const headers = fixture(); headers.values[0] = [...headers.values[3]]; assert.throws(() => parseSheet('f', headers), /表頭/);
});
test('AC-GNW-09：題目內容衝突不得猜寫，A1 編碼可處理引號及跨 Z 欄', () => {
  const first = parseSheet('f', fixture([1])); const changed = fixture([1], 3, 2); changed.values[7][4] = '不同題目';
  assert.throws(() => relocate(first.questions[0], parseSheet('f', changed)), /無法唯一對應/);
  assert.equal(cellRange("A'B", 19, 26), "'A''B'!AA20");
});
