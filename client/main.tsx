import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import type { ActivityView } from '../shared/types';
import { activityLabel, visibleActivityId } from '../shared/presentation';
import { api } from './api';
import { MaterialPicker } from './MaterialPicker';
import { Results } from './Results';
import './style.css';

interface Me { role: 'guest' | 'teacher' | 'student'; authenticated: boolean; activity: string | null; googleConfigured: boolean; connection: string; account: string | null; hasRunning: boolean }
interface Listing { id: string; title: string; createdAt: number; phase: ActivityView['phase']; groups: {number: number; available: boolean}[] }
const phases = {PREPARING: '準備中', RUNNING: '搶答進行中', ENDED: '已結束'};
const params = new URLSearchParams(location.search);
const linked = params.get('activity');
const studentLink = params.get('view') === 'student';
function App() {
  const [me, setMe] = useState<Me>(); const [list, setList] = useState<Listing[]>([]);
  const [activity, setActivity] = useState<ActivityView>();
  const [mode, setMode] = useState<'teacher' | 'student'>(studentLink ? 'student' : 'teacher');
  const [choosingNext, setChoosingNext] = useState(false);
  const [error, setError] = useState(params.has('authError') ? 'Google 授權未完成。請確認使用原帳號，或先結束搶答再切換帳號。' : '');
  const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false); const [online, setOnline] = useState(false);
  const [joinActivity, setJoinActivity] = useState(''); const [group, setGroup] = useState(''); const [name, setName] = useState('');
  const [drafts, setDrafts] = useState<Record<string,string[]>>({});
  const active = useRef(sessionStorage.getItem('quiz.active') ?? '');
  const membership = useRef<string | null>(null); const connection = useRef(''); const loadVersion = useRef(0); const linkHandled = useRef(false);
  const load = useCallback(async () => {
    const generation = ++loadVersion.current;
    const who = await api<Me>('/me'); if (generation !== loadVersion.current) return;
    const key = `${who.connection}:${who.authenticated}:${who.role}`;
    if (connection.current !== key) { connection.current = key; setActivity(undefined); setList([]); }
    setMe(who); if (who.role === 'student') setMode('student');
    if (who.activity !== membership.current) { active.current = who.activity ?? ''; membership.current = who.activity; setChoosingNext(false); }
    const entries = await api<Listing[]>('/activities'); if (generation !== loadVersion.current) return; setList(entries);
    const id = visibleActivityId(who.authenticated, who.activity, active.current, entries);
    if (!id || (!who.authenticated && !who.activity)) { setActivity(undefined); return; }
    active.current = id;
    const view = await api<ActivityView>(`/activities/${id}`);
    if (generation === loadVersion.current && active.current === id) setActivity(view);
  }, []);
  const report = useCallback((e: unknown) => { setError(e instanceof Error ? e.message : '操作未完成，請重試。'); void load().catch(() => {}); }, [load]);
  useEffect(() => {
    let disposed = false; let socket: ReturnType<typeof io> | undefined;
    void load().then(() => {
      if (disposed) return;
      socket = io({withCredentials: true});
      socket.on('connect', () => {setOnline(true); void load().catch(report);});
      socket.on('disconnect', () => setOnline(false)); socket.on('connect_error', () => setOnline(false));
      socket.on('changed', () => {void load().catch(report);});
    }).catch(report);
    const refresh = () => { if (document.visibilityState === 'visible') void load().catch(report); };
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh);
    return () => {disposed = true; socket?.disconnect(); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh);};
  }, [load, report]);
  useEffect(() => {
    if (!me || linkHandled.current || !studentLink) return;
    linkHandled.current = true;
    if (!linked) {setError('活動連結缺少識別碼，請從可加入活動選擇。'); return;}
    void api<Listing & {restore?: boolean}>(`/activities/${encodeURIComponent(linked)}/join-info`).then(info => {
      if (info.restore) {active.current = linked; return load();}
      setList(old => [...old.filter(a => a.id !== info.id), info]); setChoosingNext(true); setJoinActivity(info.id);
    }).catch(report);
  }, [me, load, report]);
  useEffect(() => {setDrafts({});}, [activity?.id]);
  const run = async (action: () => Promise<unknown>, success = '') => {
    setBusy(true); setError(''); setNotice('');
    try {await action(); await load(); setNotice(success);} catch (e) {report(e);} finally {setBusy(false);}
  };
  const teacher = me?.role === 'teacher' || (me?.role === 'guest' && mode === 'teacher');
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('.quick-nav');
    if (!nav) { document.documentElement.style.setProperty('--nav-height','0px'); return; }
    const observer = new ResizeObserver(() => document.documentElement.style.setProperty('--nav-height',`${nav.getBoundingClientRect().height}px`));
    observer.observe(nav); return () => observer.disconnect();
  }, [teacher]);
  const ready = teacher && me?.authenticated;
  const chosenJoin = list.find(a => a.id === joinActivity);
  const result = activity?.phase === 'ENDED';
  const jump = (id: string) => {document.getElementById(id)?.scrollIntoView({block:'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'}); document.getElementById(id)?.focus({preventScroll:true});};
  const remember = () => sessionStorage.setItem('quiz.active', active.current);
  const download = async () => {
    if (!activity) return; setNotice('正在下載此活動 CSV…');
    const response = await fetch(`/api/activities/${activity.id}/export`, {credentials:'same-origin'});
    if (!response.ok) throw new Error((await response.json()).error ?? '下載失敗');
    const encoded = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get('Content-Disposition') ?? '')?.[1];
    const url = URL.createObjectURL(await response.blob()); const anchor = document.createElement('a');
    anchor.href = url; anchor.download = encoded ? decodeURIComponent(encoded) : 'quiz-results.csv'; document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url),1000);
  };
  return <div className="workspace">
    <header className="workspace-header"><a className="new-brand" href="/" aria-label="課堂搶答首頁"><span className="brand-mark">答</span><span><small>GUIDED NOTES</small><strong>課堂搶答</strong></span></a>
      <div className="role-controls"><button aria-pressed={teacher} disabled={me?.role === 'student'} onClick={() => setMode('teacher')}>老師入口</button><button aria-pressed={!teacher} disabled={me?.role === 'teacher'} onClick={() => setMode('student')}>學生入口</button></div>
      <span className="profile">{me?.role === 'student' ? '學生組別' : ready ? `${me?.account ?? 'Google'} · 已連線` : 'Google 尚未連線／需要重新授權'}</span>
    </header>
    {teacher && <nav className="quick-nav" aria-label="工作區快速跳轉">{[['current','目前活動'],['materials','選擇教材'],['history','歷史活動'],['settings','老師設定']].map(([id,label]) => <button key={id} onClick={() => jump(id)}>{label}</button>)}</nav>}
    <main className="content">
      <div className="page-heading"><div><div className="eyebrow">GUIDED NOTES LIVE</div><h1>{teacher ? '課堂工作區' : '一起加入課堂搶答'}</h1><p className="muted">{teacher ? '選擇教材、掌握收件，讓每一組的答案被看見。' : '選組取名，等待老師開始後一起作答。'}</p></div><span className="pill">{online ? '即時連線已建立' : '重新連線中'}</span></div>
      {error && <div role="alert" className="alert error">{error}<button aria-label="關閉錯誤" onClick={() => setError('')}>×</button></div>}
      {notice && <div role="status" className="alert success">{notice}</div>}
      {!teacher && (!activity || choosingNext) && <section className="card join-card"><h2>加入本機活動</h2>
        <label htmlFor="join">準備中的可加入活動</label><select id="join" value={joinActivity} onChange={e => {setJoinActivity(e.target.value);setGroup('');}}><option value="">請選擇活動</option>{list.filter(a => a.phase === 'PREPARING').map(a => <option key={a.id} value={a.id}>{a.title}</option>)}</select>
        <div className="two-columns"><div><label htmlFor="group">選擇未占用組別</label><select id="group" value={group} onChange={e => setGroup(e.target.value)}><option value="">選擇組別</option>{chosenJoin?.groups.map(g => <option key={g.number} value={g.number} disabled={!g.available}>第 {g.number} 組{!g.available ? '（已占用）' : ''}</option>)}</select></div>
          <div><label htmlFor="name">你們的組名</label><input id="name" value={name} onChange={e => setName(e.target.value)} placeholder="例如：火箭隊"/></div></div>
        <p className="muted small">顯示為「第 X 組-組名」。加入後不能改組或改名。</p><button className="primary" disabled={busy || !joinActivity || !group || !name.trim()} onClick={() => void run(async () => {await api(`/activities/${joinActivity}/join`,{number:Number(group),name}); active.current=joinActivity;setChoosingNext(false);setName('');},'已加入，等待老師開始。')}>確認組別並加入</button>
      </section>}
      {!teacher && me?.activity && list.find(a => a.id === me.activity)?.phase === 'ENDED' && <button disabled={busy} onClick={() => {setChoosingNext(true);setJoinActivity('');setGroup('');setName('');}}>加入其他活動</button>}
      <section id="current" tabIndex={-1} className="page-section" aria-labelledby="current-title"><h2 id="current-title">目前活動</h2>
      {!activity && <div className="card empty">{teacher ? ready ? '尚無活動。請選擇教材建立，或從歷史活動選取。' : '請前往老師設定連線 Google。' : '加入活動後將顯示目前狀態。'}</div>}
      {activity && !choosingNext && <>
        <div className="stats"><div className="stat"><span>ACTIVITY STATUS</span><strong>{phases[activity.phase]}</strong></div><div className="stat"><span>{activity.isTeacher ? 'GROUPS JOINED' : 'YOUR TEAM'}</span><strong>{activity.isTeacher ? `${activity.joinedCount} / ${activity.groups.length} 組` : `第 ${activity.mine?.number} 組-${activity.mine?.name}`}</strong></div><div className="stat"><span>QUESTIONS</span><strong>{activity.phase === 'PREPARING' && !activity.isTeacher ? '等待公布' : `${activity.selected.length} 題`}</strong></div></div>
        <div className="card"><div className="section-top"><h2>{activity.title}</h2><div className="actions">
          {activity.isTeacher && activity.phase === 'PREPARING' && <><button disabled={busy} onClick={() => void run(() => api(`/activities/${activity.id}/reload`,{}),'已重新載入全部題目。')}>重新載入題目</button><button className="primary" disabled={busy} onClick={() => void run(() => api(`/activities/${activity.id}/start`,{}),'搶答已開始。')}>開始搶答</button></>}
          {activity.isTeacher && activity.phase === 'RUNNING' && <button className="danger" disabled={busy} onClick={() => void run(() => api(`/activities/${activity.id}/end`,{}),'已結束，正在自動回寫最快組答案。')}>結束搶答</button>}
          {activity.isTeacher && result && <button className="primary" disabled={busy} onClick={() => void run(download,'此活動 CSV 已下載。')}>匯出此活動 CSV</button>}
        </div></div>
        {activity.phase === 'PREPARING' && <div className="waiting"><h3>{activity.isTeacher ? '等待學生選組加入' : '已就位，等待老師開始'}</h3><p>{activity.isTeacher ? '零組也可開始；開始後不再接受新組加入。' : '老師開始搶答後，才會顯示全部題目。'}</p></div>}
        {activity.isTeacher && activity.phase === 'PREPARING' && <div className="source-info"><label htmlFor="student-link">學生加入連結（限本機）</label><div className="inline"><input id="student-link" readOnly value={`${location.origin}/?view=student&activity=${activity.id}`}/><button onClick={() => void run(() => navigator.clipboard.writeText(`${location.origin}/?view=student&activity=${activity.id}`),'已複製學生連結。')}>複製連結</button></div></div>}
        {(activity.isTeacher || result) && <Results key={activity.id} activity={activity}/>}
        {activity.questions.map(q => {const own=activity.submissions.find(s => s.no===q.no && s.groupNo===activity.mine?.number);const job=activity.jobs.find(j=>j.no===q.no);
          return <article className="question" key={`${activity.id}-${q.no}`}><div className="question-head"><h3>第 {q.no} 題</h3><span className="pill">{q.parts.length>1 ? `${q.parts.length} 個子題・一起送出` : '單題'}</span></div>
            {q.parts.map((p,i)=><div className="part" key={i}><label htmlFor={`answer-${q.no}-${i}`}>{q.parts.length>1 && `（${p.label}）`}{p.prompt}</label>{!activity.isTeacher && !result && <textarea id={`answer-${q.no}-${i}`} rows={3} disabled={activity.phase!=='RUNNING'||!!own||busy} value={own?.answers[i]??drafts[q.no]?.[i]??''} onChange={e=>setDrafts(previous=>({...previous,[q.no]:q.parts.map((_,j)=>j===i?e.target.value:previous[q.no]?.[j]??'')}))}/>}</div>)}
            {!activity.isTeacher && activity.phase==='RUNNING' && <div className="submit-row"><span>{own?'已送出，答案已鎖定':'每組每題號僅能送出一次，所有子題皆必填。'}</span><button className="primary" disabled={busy||!!own||q.parts.some((_,i)=>!drafts[q.no]?.[i]?.trim())} onClick={()=>void run(()=>api(`/activities/${activity.id}/answers`,{no:q.no,answers:drafts[q.no]}),'答案已接受並保存。')}>{own?'已送出':'送出整題'}</button></div>}
            {result && !activity.submissions.some(s=>s.no===q.no) && <p className="empty">無人作答</p>}
            {activity.isTeacher && result && <div className={`writeback ${job?.status==='FAILED'?'failed':''}`}><span>{!job?'無人作答，保留 Google Sheets 原內容':({PENDING:'等待自動回寫',WRITING:'正在寫回 Google Sheets…',SUCCEEDED:'Google API 已確認整題回寫成功',FAILED:'回寫失敗／尚未確認成功'})[job.status]}{job?.error&&<small>{job.error}</small>}</span>{job?.status==='FAILED'&&<button disabled={busy} onClick={()=>void run(()=>api(`/activities/${activity.id}/retry/${q.no}`,{}),'已安排重試，原結果不變。')}>重試此題</button>}</div>}
          </article>;
        })}
        </div>
      </>}
      </section>
      {teacher && <>
        <section id="materials" tabIndex={-1} className="card page-section" aria-labelledby="materials-title"><h2 id="materials-title">選擇教材</h2>{ready ? <MaterialPicker key={connection.current} onError={report} onCreated={async id=>{active.current=id;setNotice('活動已建立。');await load();jump('current');}}/> : <p className="muted">連線 Google 後即可查看可存取的全部試算表。</p>}</section>
        <section id="history" tabIndex={-1} className="card page-section" aria-labelledby="history-title"><h2 id="history-title">歷史活動</h2><p className="muted small">包含目前帳號所有準備中、搶答中與已結束的活動。</p>{!list.length ? <p className="empty">目前沒有活動紀錄。</p> : <ul className="history-list">{list.map(a=><li key={a.id}><button aria-current={active.current===a.id?'true':undefined} disabled={busy} onClick={()=>{active.current=a.id;setActivity(undefined);void run(async()=>{await load();jump('current');});}}>{activityLabel(a.title,a.createdAt)}</button><span className="badge">{phases[a.phase]}</span></li>)}</ul>}</section>
        <section id="settings" tabIndex={-1} className="card page-section" aria-labelledby="settings-title"><h2 id="settings-title">老師設定</h2><p>{ready ? `${me?.account ?? 'Google 帳號'}・已連線` : 'Google 尚未連線或需要重新授權。活動資料仍保留。'}</p>
          <div className="actions">{me?.role==='teacher'?<><a className="button primary" href="/api/auth/google?intent=reconnect" onClick={remember}>重新授權 Google</a>{me.hasRunning?<><button disabled>切換 Google 帳號</button><button disabled>登出／中斷 Google 連線</button></>:<><a className="button" href="/api/auth/google?intent=switch" onClick={remember}>切換 Google 帳號</a><button disabled={busy} onClick={()=>void run(async()=>{await api('/auth/disconnect',{});active.current='';sessionStorage.removeItem('quiz.active');},'已中斷本機連線，Google 端授權保留。')}>登出／中斷 Google 連線</button></>}</>:<a className="button primary" href="/api/auth/google">使用 Google 帳號登入</a>}</div>
          {me?.hasRunning&&<p className="muted">請先結束所有搶答中的活動，再切換或中斷；同帳號重新授權仍可使用。</p>}
          {me&&!me.googleConfigured&&<p className="setup-note">此裝置尚未完成 OAuth 設定，請依 README 配置。</p>}
        </section>
      </>}
      <footer>課堂搶答 · GUIDED NOTES<span>以完整題號作答，保留每一筆收件。</span></footer>
    </main>
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
