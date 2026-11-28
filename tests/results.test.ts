import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { Results } from '../client/Results';
import { QuizStore } from '../server/store';
import { snapshot } from './fixtures';

test('結果表呈現完整組名、參與狀態、整題總數及兩種編號；沒有矩陣詳情入口', () => {
  const store=new QuizStore(':memory:');
  try {
    const a=store.create('A','結果',3,snapshot());const teacher=store.session(),one=store.session(),two=store.session();store.teacher(teacher.id,'A');
    const longName='火箭隊'.repeat(20);
    store.join(one.id,a.id,1,longName);store.join(two.id,a.id,2,'小虎隊');store.start(a.id);
    store.submit(one.id,a.id,'1',['甲']);store.submit(two.id,a.id,'2',['第一行\n第二行','乙']);store.submit(one.id,a.id,'2',['丙','丁']);
    const markup=renderToStaticMarkup(createElement(Results,{activity:store.view(teacher.id,a.id,true)}));
    for(const value of ['參與狀態','提交總數','已提交 2 題','已提交 1 題','未加入','搶答成功','尚未作答','收件序號 3','全場 2','本題第 2 名','全部收件','依題目','第一行\n第二行'])assert.ok(markup.includes(value),value);
    assert.equal((markup.match(/<summary>/g)??[]).length,1);assert.equal((markup.match(/<table/g)??[]).length,2);
    assert.ok(!/<td[^>]*onclick/i.test(markup));assert.ok(markup.includes(`第1組-${longName}`));
  } finally {store.close();}
});
