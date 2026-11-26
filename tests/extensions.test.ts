// 本機 fixture／transport 測試；不代表真實 Google 或人工畫面驗收。
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QuizStore } from '../server/store.js';
import { createQuizApp } from '../server/app.js';
import { exportCsv, exportFilename } from '../server/csv.js';
import { GoogleGateway, type GoogleAccess } from '../server/google.js';
import { io as connect } from 'socket.io-client';
import { snapshot } from './fixtures.js';

test('活動收件序號跨題遞增，每題順位獨立；拒絕不占號，學生不見編號', () => {
  const store = new QuizStore(':memory:');
  try {
    const a = store.create('t', '編號', 2, snapshot()); const one = store.session(), two = store.session();
    store.join(one.id, a.id, 1, '甲'); store.join(two.id, a.id, 2, '乙');
    assert.deepEqual(store.view(one.id, a.id, false).questions, []);
    assert.deepEqual(store.view(one.id, a.id, false).selected, []);
    store.start(a.id); store.submit(two.id, a.id, '2', ['a','b']);
    assert.throws(() => store.submit(one.id, a.id, '2', ['a','']), /必填/);
    store.submit(one.id, a.id, '1', ['c']); store.submit(one.id, a.id, '2', ['d','e']);
    assert.throws(() => store.submit(one.id, a.id, '1', ['x']), /已送出/);
    assert.deepEqual(store.submissions(a.id).sort((a,b) => a.receiptSequence! - b.receiptSequence!).map(s => [s.no,s.rank,s.receiptSequence]), [['2',1,1],['1',1,2],['2',2,3]]);
    const view = store.view(one.id, a.id, false);
    assert.equal(view.questions.length, 3); assert.equal(view.submissions.length, 2);
    assert.ok(view.submissions.every(s => !('rank' in s) && !('receiptSequence' in s)));
    store.end(a.id); store.job(a.id, '2', 'FAILED'); store.retry(a.id,'2');
    assert.deepEqual(store.submissions(a.id).map(s => s.receiptSequence).sort(), [1,2,3]);
  } finally { store.close(); }
});

test('SQLite 新版 RUNNING 重啟無期限、序號接續；舊版 ENDED 不補造序號或更改範圍', () => {
  const dir = mkdtempSync(join(tmpdir(), 'quiz-extension-')); const path = join(dir, 'test.sqlite');
  let store = new QuizStore(path);
  try {
    const a = store.create('t', '恢復', 1, snapshot()); const one = store.session(); store.join(one.id,a.id,1,'甲');
    store.start(a.id); store.submit(one.id,a.id,'1',['a']); store.close();
    store = new QuizStore(path, () => Number.MAX_SAFE_INTEGER);
    assert.equal(store.activity(a.id).phase,'RUNNING'); store.submit(one.id,a.id,'3',['b']);
    assert.deepEqual(store.submissions(a.id).map(s => s.receiptSequence),[1,2]);
    store.end(a.id); const persistedCsv=exportCsv(store.activity(a.id),store.groups(a.id),store.submissions(a.id)); store.close(); store=new QuizStore(path);
    assert.equal(exportCsv(store.activity(a.id),store.groups(a.id),store.submissions(a.id)),persistedCsv);
    const old = store.activity(a.id); delete old.rulesVersion; old.selected = ['1']; old.duration=1;old.deadline=1;store.save(old);
    store.db.prepare('UPDATE submissions SET receiptSequence=NULL WHERE activity=?').run(a.id); store.close();
    store = new QuizStore(path); assert.deepEqual(store.activity(a.id).selected,['1']);
    assert.ok(store.submissions(a.id).every(s => s.receiptSequence === null));
    assert.equal(store.view(one.id,a.id,false).legacy,true);
    const prep = store.create('t','舊準備',1,snapshot()); delete prep.rulesVersion; store.save(prep);
    assert.throws(() => store.start(prep.id), /舊版/); assert.throws(() => store.reload(prep.id,snapshot()), /舊版/);
    assert.throws(() => store.join(store.session().id,prep.id,1,'x'), /舊版/);
  } finally { store.close(); rmSync(dir,{ recursive:true }); }
});

test('舊 RUNNING 在 migration 及 jobs 更新前阻止啟動，不更動舊資料', () => {
  const dir = mkdtempSync(join(tmpdir(), 'quiz-legacy-')); const path = join(dir,'test.sqlite');
  const db = new DatabaseSync(path);
  try {
    db.exec('CREATE TABLE activities(id TEXT PRIMARY KEY, owner TEXT, payload TEXT); CREATE TABLE submissions(activity TEXT,no TEXT,groupNo INTEGER,answers TEXT,rank INTEGER); CREATE TABLE jobs(activity TEXT,no TEXT,status TEXT,error TEXT,attempts INTEGER); INSERT INTO jobs VALUES(\'old\',\'1\',\'WRITING\',NULL,1)');
    const payload=JSON.stringify({ id:'old',owner:'t',phase:'RUNNING',snapshot:snapshot(),selected:['2'],duration:5,deadline:1 });
    db.prepare('INSERT INTO activities VALUES(?,?,?)').run('old','t',payload);
    assert.throws(() => new QuizStore(path), /舊版進行中/);
    assert.equal(db.prepare('SELECT payload FROM activities').get()!.payload,payload);
    assert.equal(db.prepare('SELECT status FROM jobs').get()!.status,'WRITING');
    assert.equal(db.prepare('PRAGMA table_info(submissions)').all().length,5);
    db.prepare('UPDATE activities SET payload=?').run(payload.replace('RUNNING','ENDED')); db.close();
    const migrated = new QuizStore(path); assert.equal(migrated.db.prepare('PRAGMA table_info(submissions)').all().length,6); migrated.close();
  } finally { if (db.isOpen) db.close(); rmSync(dir,{ recursive:true }); }
});

// 狀態機解析器獨立於 serializer，驗證引號內的逗號與換行。
function parseCsv(csv: string) {
  const rows: string[][] = []; let row: string[] = [], field='', quoted=false;
  const text=csv.replace(/^\uFEFF/u,'');
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='"') { if(quoted && text[i+1]==='"') { field+='"';i++; } else quoted=!quoted; }
    else if(c===',' && !quoted) { row.push(field);field=''; }
    else if(c==='\r' && text[i+1]==='\n' && !quoted) { row.push(field);rows.push(row);row=[];field='';i++; }
    else field+=c;
  }
  assert.equal(quoted,false); return rows;
}
test('CSV 固定欄數、逐子題、依每題順位，未作答置後；BOM／中文／跳脫及公式純文字', () => {
  const store=new QuizStore(':memory:');
  try {
    const a=store.create('t','CSV',3,snapshot());const one=store.session(),two=store.session();
    store.join(one.id,a.id,1,'甲');store.join(two.id,a.id,2,'乙');store.start(a.id);
    store.submit(two.id,a.id,'2',['=1+1','中文, "引號"\n第二行']);store.submit(one.id,a.id,'1',[' +SUM(A1)']);store.submit(one.id,a.id,'2',['\t危險','@test']);store.end(a.id);
    const before=store.submissions(a.id);const csv=exportCsv(store.activity(a.id),store.groups(a.id),before);const rows=parseCsv(csv);
    for (const unsafe of [' =1','+1','-1','@test','\ttext','\rtext',' \ttext']) {
      const fixture=before.map(s=>({...s,answers:s.answers.map(()=>unsafe)}));
      assert.equal(parseCsv(exportCsv(store.activity(a.id),store.groups(a.id),fixture))[1][4],"'"+unsafe);
    }
    assert.ok(csv.startsWith('\uFEFF'));assert.ok(csv.endsWith('\r\n'));assert.equal(rows.length,5);
    assert.ok(rows.every(row => row.length===rows[0].length));assert.equal(rows[0].length,13);
    assert.deepEqual(rows[1].slice(0,7),['1','','題目 1 子題 1','第1組-甲',"'+SUM(A1)",'','']);
    assert.deepEqual(rows[2].slice(0,7),['2','1','題目 2 子題 1','第2組-乙',"'=1+1",'第1組-甲',"危險"]);
    assert.equal(rows[3][4],'中文, "引號"\n第二行');assert.equal(rows[3][6],"'@test");
    assert.equal(rows[4][7],'第1組-甲');assert.equal(rows[4][8],'未作答');
    assert.deepEqual(store.submissions(a.id),before);assert.ok(!rows[0].some(x=>x.includes('收件')));
    const empty=store.create('t','零回答',1,snapshot());store.start(empty.id);store.end(empty.id);
    const zero=parseCsv(exportCsv(store.activity(empty.id),store.groups(empty.id),[]));assert.equal(zero[0].length,5);assert.ok(zero.slice(1).every(r=>r[4]==='未作答'));
  } finally {store.close();}
});

test('CSV 固定檔名含完整 ID，台灣跨日時間及禁止字元清理', () => {
  const previous=process.env.TZ;
  try {
    process.env.TZ='America/New_York';
    assert.equal(exportFilename({title:'測試/:*?"<>|\\. ',id:'full-activity-id'},new Date('2026-01-01T16:02:03Z')), '搶答結果_測試__________full-activity-id_20260102-000203.csv');
  } finally { if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous; }
});

test('Drive 名稱搜尋：空白不查詢，引號反斜線跳脫，保留 MIME／trashed／分頁', async () => {
  const google=new GoogleGateway({clientId:'',clientSecret:'',redirectUri:''});const urls:string[]=[];
  Object.defineProperty(google,'request',{value:async (_owner:string,url:string) => {urls.push(url);return urls.length===1 ? {files:[{id:'a',name:'A'}],nextPageToken:'next'} : {files:[{id:'b',name:'B'}]};}});
  assert.deepEqual(await google.list('t','  '),[]);assert.equal(urls.length,0);
  assert.equal((await google.list('t',"a'\\b")).length,2);
  const params=new URL(urls[0]).searchParams;assert.equal(params.get('q'),"mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and name contains 'a\\'\\\\b'");
  assert.equal(new URL(urls[1]).searchParams.get('pageToken'),'next');
});

test('HTTP：預覽亂序綁定、全題政策、連結隔離與階段重查、CSV 單活動／擁有權', async () => {
  const store=new QuizStore(':memory:');const teacher=store.session(),otherTeacher=store.session(),guest=store.session();store.teacher(teacher.id,'t');store.teacher(otherTeacher.id,'other');
  let listCalls=0,reads=0;let allowed=true;let release!:()=>void;const delayed=new Promise<void>(done=>{release=done;});
  const google:GoogleAccess={authenticated:()=>allowed,list:async()=>{listCalls++;return[];},read:async (_o,id)=>{reads++;if(id==='A')await delayed;return {...snapshot(),spreadsheetId:id,title:id};},write:async()=>{throw new Error('fixture失敗');}};
  const app=createQuizApp(store,google,'http://localhost:5173');await new Promise<void>(done=>app.http.listen(0,'127.0.0.1',done));
  const address=app.http.address();assert.ok(address && typeof address!=='string');const base=`http://127.0.0.1:${address.port}/api`;
  const req=(sid:string,path:string,body?:unknown)=>fetch(base+path,{headers:{Cookie:`quiz_sid=${sid}`,'Content-Type':'application/json'},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
  try {
    for(const sid of [guest.id]) {
      assert.equal((await req(sid,'/spreadsheets?keyword=test')).status,400);
      assert.equal((await req(sid,'/source',{spreadsheetId:'private'})).status,400);
    }
    assert.equal((await req(teacher.id,'/spreadsheets?keyword=%20')).status,200);assert.equal(listCalls,0);
    await req(teacher.id,'/spreadsheets?keyword=test');assert.equal(listCalls,1);
    const pending=req(teacher.id,'/source',{spreadsheetId:'A'});await new Promise<void>(done=>setTimeout(done,20));
    const b=await (await req(teacher.id,'/source',{spreadsheetId:'B'})).json();release();const a=await (await pending).json();
    const body={title:'B活動',groups:2,spreadsheetId:'B',previewId:b.previewId};
    assert.equal((await req(teacher.id,'/activities',{...body,previewId:a.previewId})).status,400);
    assert.equal((await req(otherTeacher.id,'/activities',body)).status,400);
    assert.equal((await req(teacher.id,'/activities',{...body,selected:['1']})).status,400);
    assert.equal((await req(teacher.id,'/activities',{...body,duration:1})).status,400);
    const created=await req(teacher.id,'/activities',body);assert.equal(created.status,201);const {id}=await created.json();
    const path=`/activities/${id}`;assert.deepEqual(store.activity(id).selected,['1','2','3']);
    assert.equal((await req(teacher.id,path+'/selection',{selected:['1']})).status,404);
    const info=await (await req(guest.id,path+'/join-info')).json();assert.deepEqual(Object.keys(info).sort(),['groups','id','phase','title']);
    assert.equal((await req(teacher.id,path+'/join-info')).status,400);
    assert.equal((await req(guest.id,'/activities/does-not-exist/join-info')).status,400);
    assert.equal((await req(guest.id,path)).status,400);
    await req(guest.id,path+'/join',{number:1,name:'甲'});
    const prep=await (await req(guest.id,path)).json();assert.deepEqual(prep.questions,[]);assert.deepEqual(prep.selected,[]);assert.ok(!JSON.stringify(prep).includes('題目 1'));
    assert.equal((await (await req(guest.id,path+'/join-info')).json()).restore,true);
    for(const sid of [guest.id,otherTeacher.id,teacher.id])assert.equal((await req(sid,path+'/export')).status,400);
    await req(teacher.id,path+'/start',{});
    const rival=store.session();assert.equal((await req(rival.id,path+'/join-info')).status,400);assert.equal((await req(rival.id,path+'/join',{number:2,name:'晚到'})).status,400);
    assert.equal((await req(teacher.id,path+'/export')).status,400);
    const next=store.create('t','其他活動',2,snapshot());assert.equal((await req(guest.id,`/activities/${next.id}/join-info`)).status,400);
    const running=await (await req(guest.id,path)).json();assert.equal(running.questions.length,3);
    const requests=await Promise.all([req(guest.id,path+'/answers',{no:'1',answers:['B專屬答案']}),req(guest.id,path+'/answers',{no:'2',answers:['x','y']}),req(guest.id,path+'/answers',{no:'1',answers:['重複']})]);assert.equal(requests.filter(r=>r.ok).length,2);
    assert.deepEqual(store.submissions(id).map(s=>s.receiptSequence).sort(),[1,2]);
    const own=await (await req(guest.id,path)).json();assert.ok(own.submissions.every((s:object)=>!('rank'in s)&&!('receiptSequence'in s)));
    await req(teacher.id,path+'/end',{});await app.jobs();
    assert.equal((await req(rival.id,path)).status,400);
    for(const sid of [guest.id,rival.id,otherTeacher.id])assert.equal((await req(sid,path+'/export')).status,400);
    allowed=false;assert.equal((await req(teacher.id,path+'/export')).status,400);allowed=true;
    const before=reads;const csv=await req(teacher.id,path+'/export');assert.equal(csv.status,200);assert.match(csv.headers.get('Content-Disposition')!,/filename\*=UTF-8''/);assert.ok(decodeURIComponent(csv.headers.get('Content-Disposition')!).includes(id));assert.ok((await csv.text()).includes('B專屬答案'));assert.equal(reads,before);
    store.start(next.id);store.end(next.id);const other=await req(teacher.id,`/activities/${next.id}/export`);assert.ok(!(await other.text()).includes('B專屬答案'));
    assert.deepEqual(store.view(guest.id,id,false).submissions,store.view(teacher.id,id,true).submissions);
  } finally {release();await app.close();}
});

test('Socket 準備通知與重連讀取沒有題庫；開始通知後才提供全部題目', async () => {
  const store=new QuizStore(':memory:'); const teacher=store.session(),student=store.session();store.teacher(teacher.id,'t');
  const a=store.create('t','隔離',2,snapshot());store.join(student.id,a.id,1,'甲');
  const google:GoogleAccess={authenticated:()=>true,list:async()=>[],read:async()=>snapshot(),write:async()=>{}};
  const app=createQuizApp(store,google,'http://localhost:5173');await new Promise<void>(done=>app.http.listen(0,'127.0.0.1',done));
  const address=app.http.address();assert.ok(address && typeof address!=='string');const base=`http://127.0.0.1:${address.port}`;
  const request=(sid:string,path:string,body?:unknown)=>fetch(base+'/api'+path,{headers:{Cookie:`quiz_sid=${sid}`,'Content-Type':'application/json'},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
  const socket=connect(base,{extraHeaders:{Cookie:`quiz_sid=${student.id}`},transports:['websocket'],forceNew:true});
  const connected=()=>new Promise<void>((done,reject)=>{socket.once('connect',done);socket.once('connect_error',reject);});
  const changed=()=>new Promise<unknown>((done,reject)=>{const timer=setTimeout(()=>reject(new Error('沒有通知')),2000);socket.once('changed',data=>{clearTimeout(timer);done(data);});});
  try {
    await connected();const notified=changed();await request(teacher.id,`/activities/${a.id}/reload`,{});assert.deepEqual(await notified,{id:a.id});
    for(let i=0;i<2;i++) {
      const prep=await(await request(student.id,`/activities/${a.id}`)).json();assert.deepEqual(prep.questions,[]);assert.ok(!('snapshot'in prep));
      socket.disconnect();const ready=connected();socket.connect();await ready;
    }
    const started=changed();await request(teacher.id,`/activities/${a.id}/start`,{});await started;
    const running=await(await request(student.id,`/activities/${a.id}`)).json();assert.equal(running.questions.length,3);assert.ok(!('row'in running.questions[0].parts[0]));
  } finally {socket.disconnect();await app.close();}
});
