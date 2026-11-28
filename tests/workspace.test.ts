// 隔離 SQLite／OAuth transport fixture；不是 Google 線上驗收。
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OAuth2Client } from 'google-auth-library';
import { QuizStore } from '../server/store.js';
import { GoogleGateway } from '../server/google.js';
import { createQuizApp } from '../server/app.js';
import { activityLabel, visibleActivityId } from '../shared/presentation.js';
import { snapshot } from './fixtures.js';

test('一次性清理舊活動／學生綁定，保留老師及 Cookie；新活動重啟不再清理', () => {
  const dir=mkdtempSync(join(tmpdir(),'quiz-reset-'));const path=join(dir,'quiz.sqlite');let store=new QuizStore(path);
  try {
    const teacher=store.session(),student=store.session();store.teacher(teacher.id,'A');const old=store.create('A','舊活動',1,snapshot());
    store.join(student.id,old.id,1,'舊組');store.start(old.id);store.submit(student.id,old.id,'1',['舊答案']);store.end(old.id);
    store.db.exec('DELETE FROM schema_migrations');store.close();store=new QuizStore(path);
    assert.deepEqual(store.activities(),[]);assert.equal(store.session(teacher.id).owner,'A');assert.equal(store.session(student.id).activity,null);
    for(const table of ['groups','submissions','jobs'])assert.equal(store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n,0);
    const next=store.create('A','新活動',1,snapshot());store.join(student.id,next.id,1,'新組');store.start(next.id);store.submit(student.id,next.id,'1',['保留']);
    store.close();store=new QuizStore(path);assert.equal(store.activity(next.id).phase,'RUNNING');assert.equal(store.submissions(next.id)[0].receiptSequence,1);
    store.end(next.id);store.disconnect(teacher.id);store.teacher(teacher.id,'B',true);assert.equal(store.activities().length,1);
  } finally {store.close();rmSync(dir,{recursive:true});}
});

test('清理失敗整筆回滾，完成標記不提前寫入，重新執行可成功', () => {
  const dir=mkdtempSync(join(tmpdir(),'quiz-reset-rollback-'));const path=join(dir,'quiz.sqlite');const store=new QuizStore(path);
  const a=store.create('A','舊活動',2,snapshot());store.db.exec("DELETE FROM schema_migrations; CREATE TRIGGER fail_cleanup BEFORE DELETE ON activities BEGIN SELECT RAISE(ABORT,'fixture interrupted'); END");store.close();
  try {
    assert.throws(()=>new QuizStore(path),/fixture interrupted/);const db=new DatabaseSync(path);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM groups').get()!.n,2);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get()!.n,0);
    assert.equal(db.prepare('SELECT id FROM activities').get()!.id,a.id);db.exec('DROP TRIGGER fail_cleanup');db.close();
    const recovered=new QuizStore(path);assert.equal(recovered.activities().length,0);recovered.close();
  } finally {rmSync(dir,{recursive:true});}
});

test('createdAt 固定保存，台灣上午／下午／跨日且不改活動名稱', () => {
  const prior=process.env.TZ;process.env.TZ='America/Los_Angeles';
  let now=Date.parse('2026-11-27T07:57:30Z');const store=new QuizStore(':memory:',()=>now);
  try {
    const a=store.create('A','計算機概論',1,snapshot());assert.equal(activityLabel(a.title,a.createdAt),'計算機概論（2026/11/27 下午3:57:30）');
    now+=12345;store.reload(a.id,snapshot());store.start(a.id);store.end(a.id);assert.equal(store.activity(a.id).createdAt,a.createdAt);assert.equal(store.activity(a.id).title,'計算機概論');
    assert.match(activityLabel('午夜',Date.parse('2026-11-27T16:00:00Z')),/2026\/11\/28 上午12:00:00/);
    assert.match(activityLabel('中午',Date.parse('2026-11-27T04:00:00Z')),/下午12:00:00/);
  } finally {store.close();if(prior===undefined)delete process.env.TZ;else process.env.TZ=prior;}
});

test('沒有學生歷史清單仍可恢復原參與舊結果，公開準備活動不能取代目前組別', () => {
  const entries=[{id:'old',phase:'ENDED'},{id:'current',phase:'RUNNING'},{id:'public',phase:'PREPARING'}];
  assert.equal(visibleActivityId(false,'current','old',entries),'old');
  assert.equal(visibleActivityId(false,'current','public',entries),'current');
  assert.equal(visibleActivityId(false,'current','foreign',entries),'current');
  assert.equal(visibleActivityId(true,null,'foreign',[{id:'owned',phase:'ENDED'}]),'owned');
  assert.equal(visibleActivityId(true,null,'old',[]),undefined);
});

test('同名同秒活動保留不同 ID、三種階段及各自建立時間', () => {
  const store=new QuizStore(':memory:',()=>Date.parse('2026-11-27T07:57:30Z'));
  try {
    const a=store.create('A','同名',1,snapshot());const b=store.create('A','同名',1,snapshot());const c=store.create('A','同名',1,snapshot());
    store.start(b.id);store.start(c.id);store.end(c.id);
    assert.equal(new Set(store.activities().map(v=>v.id)).size,3);
    assert.deepEqual(store.activities().map(v=>v.phase).sort(),['ENDED','PREPARING','RUNNING']);
    assert.equal(a.createdAt,b.createdAt);assert.equal(b.createdAt,c.createdAt);
    assert.equal(new Set(store.activities().map(v=>activityLabel(v.title,v.createdAt))).size,1);
  } finally {store.close();}
});

function oauth(clock=()=>Date.now()) {
  const google=new GoogleGateway({clientId:'fixture-client',clientSecret:'fixture-secret',redirectUri:'http://localhost/callback'},clock);
  let delayed:Promise<void>|undefined;
  google.client=()=>{
    const client=new OAuth2Client('fixture-client');
    Object.defineProperty(client,'getToken',{value:async(code:string)=>{if(delayed)await delayed;return {tokens:{id_token:code,access_token:'fixture-access',...(code==='no-refresh'?{}:{refresh_token:'fixture-refresh'})}};}});
    Object.defineProperty(client,'verifyIdToken',{value:async({idToken}:{idToken:string})=>({getPayload:()=>({sub:idToken==='B'?'B':'A',email:'fixture@example.invalid',email_verified:true})})});
    return client;
  };
  return {google,delay:(promise:Promise<void>)=>{delayed=promise;},state:(sid:string,intent:'login'|'reconnect'|'switch'='login',owner:string|null=null)=>new URL(google.begin(sid,intent,owner)).searchParams.get('state')!};
}

test('OAuth 同帳號重連／換帳號／取消／錯帳號；session 獨立且不撤銷 Google', async () => {
  const {google,state}=oauth();await google.finish('s1',state('s1'),'A');await google.finish('s2',state('s2'),'A');
  assert.ok(google.authenticated('A','s1'));assert.ok(!google.authenticated('A','stranger'));
  await assert.rejects(google.finish('s1',state('s1','reconnect','A'),'B'),/原 Google 帳號/);assert.ok(google.authenticated('A','s1'));
  await google.finish('s1',state('s1','reconnect','A'),'no-refresh');
  const clients=Reflect.get(google,'clients') as Map<string,OAuth2Client>;assert.equal(clients.get('s1')!.credentials.refresh_token,'fixture-refresh');
  const cancelled=state('s1','switch','A');await assert.rejects(google.finish('wrong-session',cancelled,'B'),/失效/);assert.ok(google.authenticated('A','s1'));
  await google.finish('s1',state('s1','switch','A'),'B');assert.ok(google.authenticated('B','s1'));assert.ok(!google.authenticated('A','s1'));
  google.disconnect('s1');assert.ok(!google.authenticated('B','s1'));assert.ok(google.authenticated('A','s2'));
});

test('OAuth state 過期／重放／新流程超越在途 callback 均拒絕', async () => {
  let now=100;const flow=oauth(()=>now);const old=flow.state('s');now+=600001;
  await assert.rejects(flow.google.finish('s',old,'A'),/失效/);
  const used=flow.state('s');await flow.google.finish('s',used,'A');await assert.rejects(flow.google.finish('s',used,'A'),/失效/);
  let release!:()=>void;flow.delay(new Promise<void>(done=>{release=done;}));const inFlight=flow.google.finish('s',flow.state('s','switch','A'),'B');
  flow.state('s','reconnect','A');release();await assert.rejects(inFlight,/失效/);assert.ok(flow.google.authenticated('A','s'));
});

test('OAuth2Client 正常到期使用 refresh；invalid_grant 使本 session 需重新授權', async () => {
  const google=new GoogleGateway({clientId:'',clientSecret:'',redirectUri:''});const client=new OAuth2Client();let refreshed=0;
  client.setCredentials({access_token:'fixture-expired',refresh_token:'fixture-refresh',expiry_date:Date.now()-10000});
  Object.defineProperty(client,'refreshToken',{value:async()=>{refreshed++;return {tokens:{access_token:'fixture-new',expiry_date:Date.now()+3600000}};}});
  Object.defineProperty(client.transporter,'request',{value:async()=>({data:{files:[]}})});
  Object.defineProperty(google,'clients',{value:new Map([['A',client]])});
  assert.deepEqual(await google.list('A'),[]);assert.equal(refreshed,1);assert.ok(google.authenticated('A'));
  Object.defineProperty(client,'request',{value:async()=>{throw {response:{status:400,data:{error:'invalid_grant'}}};}});
  await assert.rejects(google.list('A'),/授權已失效/);assert.ok(!google.authenticated('A'));
});

test('OAuth2Client 缺少 refresh token 時提示重新授權；有效 token 不需刷新', async () => {
  for(const expired of [false,true]) {
    const google=new GoogleGateway({clientId:'',clientSecret:'',redirectUri:''});const client=new OAuth2Client();let requested=0;
    client.setCredentials({access_token:'fixture-access',expiry_date:Date.now()+(expired?-10000:3600000)});
    Object.defineProperty(client.transporter,'request',{value:async()=>{requested++;return {data:{files:[]}};}});
    Object.defineProperty(google,'clients',{value:new Map([['A',client]])});
    if(expired) {await assert.rejects(google.list('A'),/授權已失效/);assert.equal(requested,0);}
    else {assert.deepEqual(await google.list('A'),[]);assert.equal(requested,1);assert.ok(google.authenticated('A'));}
  }
});

test('背景寫入已送出後中斷，依真實回應確認 job，不改結果或其他瀏覽器', async () => {
  const store=new QuizStore(':memory:');const {google,state}=oauth();const teacher=store.session(),other=store.session(),student=store.session();
  store.teacher(teacher.id,'A');store.teacher(other.id,'A');await google.finish(teacher.id,state(teacher.id),'A');await google.finish(other.id,state(other.id),'A');
  const a=store.create('A','回寫競爭',1,snapshot());store.join(student.id,a.id,1,'甲');store.start(a.id);store.submit(student.id,a.id,'1',['答案']);store.end(a.id);
  let release!:()=>void;const done=new Promise<void>(resolve=>{release=resolve;});let started!:()=>void;const began=new Promise<void>(resolve=>{started=resolve;});
  google.write=async()=>{started();await done;};const app=createQuizApp(store,google,'http://localhost:5173');
  try {
    const before=store.submissions(a.id);const writing=app.jobs();await began;
    store.disconnect(teacher.id);google.disconnect(teacher.id);assert.ok(google.authenticated('A',other.id));release();await writing;
    assert.equal(store.jobs(a.id)[0].status,'SUCCEEDED');assert.deepEqual(store.submissions(a.id),before);assert.equal(store.view(student.id,a.id,false).mine?.name,'甲');
  } finally {release();await app.close();}
});

test('真實 OAuth route fixture：搶答中禁止切換／中斷，重連允許；帳號隔離與舊預覽拒絕', async () => {
  const store=new QuizStore(':memory:');const flow=oauth();const {google}=flow;const teacher=store.session();
  await google.finish(teacher.id,flow.state(teacher.id),'A');store.teacher(teacher.id,'A');
  google.list=async()=>[{id:'fixture',name:'分享的計算機概論'}];google.read=async()=>snapshot();google.write=async()=>{};
  const app=createQuizApp(store,google,'http://localhost:5173');await new Promise<void>(done=>app.http.listen(0,'127.0.0.1',done));
  const address=app.http.address();assert.ok(address && typeof address!=='string');const base=`http://127.0.0.1:${address.port}/api`;
  const request=(sid:string,path:string,body?:unknown)=>fetch(base+path,{redirect:'manual',headers:{Cookie:`quiz_sid=${sid}`,'Content-Type':'application/json'},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
  const startAuth=async(intent:string)=>{const res=await request(teacher.id,`/auth/google?intent=${intent}`);assert.equal(res.status,302);return new URL(res.headers.get('location')!).searchParams.get('state')!;};
  try {
    const sheets=await request(teacher.id,'/spreadsheets');assert.equal(sheets.status,200);
    const source=await(await request(teacher.id,'/source',{spreadsheetId:'fixture'})).json();const body={title:'活動',groups:2,spreadsheetId:source.spreadsheetId,previewId:source.previewId};
    assert.equal((await request(teacher.id,'/activities',{...body,createdAt:1})).status,400);
    const a=store.create('A','同名活動',2,snapshot());const b=store.create('A','另一活動',2,snapshot());
    const waiting=await startAuth('switch');store.start(a.id);
    assert.equal((await request(teacher.id,'/auth/google?intent=switch')).status,400);assert.equal((await request(teacher.id,'/auth/disconnect',{})).status,400);
    const late=await request(teacher.id,`/auth/google/callback?state=${waiting}&code=B`);assert.match(late.headers.get('location')!,/authError/);assert.equal(store.session(teacher.id).owner,'A');
    const reconnect=await startAuth('reconnect');await request(teacher.id,`/auth/google/callback?state=${reconnect}&code=A`);assert.equal(store.activity(a.id).phase,'RUNNING');
    assert.equal((await request(teacher.id,'/activities',body)).status,400);store.end(a.id);
    const state=await startAuth('switch');await request(teacher.id,`/auth/google/callback?state=${state}&code=B`);
    for(const path of [`/activities/${a.id}`,`/activities/${a.id}/export`])assert.equal((await request(teacher.id,path)).status,400);
    assert.deepEqual(await(await request(teacher.id,'/activities')).json(),[]);
    const back=await startAuth('switch');await request(teacher.id,`/auth/google/callback?state=${back}&code=A`);
    assert.equal((await(await request(teacher.id,'/activities')).json()).length,2);
    let release!:()=>void;google.read=async()=>{await new Promise<void>(done=>{release=done;});return snapshot();};
    const pending=request(teacher.id,'/source',{spreadsheetId:'fixture'});await new Promise<void>(done=>setTimeout(done,20));
    assert.equal((await request(teacher.id,'/auth/disconnect',{})).status,200);release();assert.equal((await pending).status,400);
    assert.equal(store.activities().length,2);assert.equal(store.activity(b.id).phase,'PREPARING');
    assert.equal((await request(teacher.id,`/activities/${a.id}/start`,{})).status,400);
  } finally {await app.close();}
});
