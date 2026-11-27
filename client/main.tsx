import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import type { ActivityView, Snapshot } from '../shared/types';
import './style.css';

interface Me { role: 'guest' | 'teacher' | 'student'; authenticated: boolean; activity: string | null; googleConfigured: boolean }
interface Listing { id: string; title: string; phase: ActivityView['phase']; groups: { number: number; available: boolean }[] }
const linked = new URLSearchParams(location.search).get('activity');
const studentLink = new URLSearchParams(location.search).get('view') === 'student';
const phases = { PREPARING: '準備中', RUNNING: '搶答進行中', ENDED: '已結束' };
async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, { credentials: 'same-origin', ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const data = await response.json(); if (!response.ok) throw new Error(data.error ?? '操作未完成，請重新嘗試。'); return data;
}
function App() {
  const [me, setMe] = useState<Me>(); const [list, setList] = useState<Listing[]>([]); const [activity, setActivity] = useState<ActivityView>();
  const active = useRef(''); const [mode, setMode] = useState<'teacher' | 'student'>(studentLink ? 'student' : 'teacher');
  const [choosingNext, setChoosingNext] = useState(false);
  const membership = useRef<string | null>(null);
  const [error, setError] = useState(location.search.includes('authError') ? 'Google 授權未完成，請確認設定及帳號後重新登入。' : '');
  const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false); const [online, setOnline] = useState(false);
  const [sheets, setSheets] = useState<{ id: string; name: string }[]>([]); const [sheetId, setSheetId] = useState(''); const [source, setSource] = useState<Snapshot & { previewId: string }>();
  const [keyword, setKeyword] = useState(''); const [searched, setSearched] = useState(false); const [previewing, setPreviewing] = useState(false); const requestId = useRef(0); const linkHandled = useRef(false);
  const [title, setTitle] = useState(''); const [count, setCount] = useState(6);
  const [joinActivity, setJoinActivity] = useState(''); const [group, setGroup] = useState(''); const [name, setName] = useState(''); const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const load = useCallback(async () => {
    const who = await api<Me>('/me'); setMe(who); if (who.role === 'student') setMode('student');
    if (who.activity !== membership.current) { active.current = who.activity ?? ''; membership.current = who.activity; setChoosingNext(false); }
    const entries = await api<Listing[]>('/activities'); setList(entries);
    const id = entries.some(a => a.id === active.current && a.phase === 'ENDED') || who.authenticated ? (entries.some(a => a.id === active.current) ? active.current : who.activity ?? entries[0]?.id) : who.activity;
    if (id && (who.activity || who.authenticated)) { active.current = id; const next = await api<ActivityView>(`/activities/${id}`); if (active.current === id) setActivity(next); }
    else setActivity(undefined);
  }, []);
  useEffect(() => {
    let disposed = false; let socket: ReturnType<typeof io> | undefined;
    void load().then(() => {
      if (disposed) return; socket = io({ withCredentials: true });
      socket.on('connect', () => { setOnline(true); void load().catch(e => setError(e.message)); });
      socket.on('disconnect', () => setOnline(false)); socket.on('connect_error', () => setOnline(false));
      socket.on('changed', () => { void load().catch(e => setError(e.message)); });
    }).catch(e => setError(e.message));

    return () => { disposed = true; socket?.disconnect(); };
  }, [load]);
  useEffect(() => {
    if (!me || linkHandled.current || !studentLink) return;
    linkHandled.current = true;
    if (!linked) { setError('活動連結缺少識別碼，請從活動清單選擇。'); return; }
    void api<Listing & { restore?: boolean }>(`/activities/${encodeURIComponent(linked)}/join-info`).then(info => {
      if (info.restore) { active.current = linked; return load(); }
      setList(old => [...old.filter(a => a.id !== info.id), info]); setChoosingNext(true); setJoinActivity(info.id);
    }).catch(e => setError(e.message));
  }, [me, load]);
  const preview = async (id: string) => {
    const request = ++requestId.current; setSheetId(id); setSource(undefined); setPreviewing(!!id); setError('');
    if (!id) return;
    try { const next = await api<Snapshot & { previewId: string }>('/source', { spreadsheetId: id }); if (request === requestId.current) { setSource(next); setTitle(next.title); } }
    catch (e) { if (request === requestId.current) setError(e instanceof Error ? e.message : '預覽失敗'); }
    finally { if (request === requestId.current) setPreviewing(false); }
  };
  useEffect(() => { setDrafts({}); }, [activity?.id]);
  const run = async (action: () => Promise<unknown>, success = '') => {
    setBusy(true); setError(''); setNotice('');
    try { await action(); await load(); setNotice(success); } catch (e) { setError(e instanceof Error ? e.message : '操作失敗，請重試。'); }
    finally { setBusy(false); }
  };
  const download = async () => {
    if (!activity) return;
    setNotice('正在下載此活動 CSV…');
    const response = await fetch(`/api/activities/${activity.id}/export`, { credentials: 'same-origin' });
    if (!response.ok) throw new Error((await response.json()).error ?? '下載失敗');
    const encoded = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get('Content-Disposition') ?? '')?.[1];
    const url = URL.createObjectURL(await response.blob()); const anchor = document.createElement('a');
    anchor.href = url; anchor.download = encoded ? decodeURIComponent(encoded) : 'quiz-results.csv';
    document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const isTeacher = me?.role === 'teacher' || (me?.role === 'guest' && mode === 'teacher');
  const chosenJoin = list.find(a => a.id === joinActivity);
  const ready = me?.authenticated && isTeacher;
  const result = activity?.phase === 'ENDED';
  return <div className="shell">
    <aside>
      <a className="brand" href="/" aria-label="課間首頁"><span className="logo">課</span><span>課間<small>GUIDED NOTES LIVE</small></span></a>
      <div className="side-caption">課堂工作區</div>
      <button className={isTeacher ? 'nav active' : 'nav'} disabled={me?.role === 'student'} onClick={() => setMode('teacher')}><span>▦</span> 老師控制台</button>
      <button className={!isTeacher ? 'nav active' : 'nav'} disabled={me?.role === 'teacher'} onClick={() => setMode('student')}><span>◉</span> 學生搶答區</button>
      <div className="side-caption">活動紀錄 <span>{list.length}</span></div>
      <div className="activity-nav">{list.map(a => <button key={a.id} className={active.current === a.id ? 'activity-link current' : 'activity-link'} onClick={() => {
        if (me?.authenticated || (me?.activity && (a.id === me.activity || a.phase === 'ENDED'))) { setChoosingNext(false); active.current = a.id; setActivity(undefined); void run(load); }
        else { setChoosingNext(true); setJoinActivity(a.id); setGroup(''); }
      }}><span className={`dot ${a.phase.toLowerCase()}`}/><span>{a.title}<small>{phases[a.phase]}</small></span></button>)}
      {!list.length && <p className="muted small">目前沒有可用活動</p>}</div>
      <div className="side-foot"><span className={`dot ${online ? 'running' : ''}`}/>{online ? '即時連線已建立' : '連線建立中／重新連線'}<p>一題一答，每一次參與都算數。</p></div>
    </aside>
    <main>
      <header><span>課堂活動 <b>／</b> {isTeacher ? '老師控制台' : '學生搶答區'}</span><div className="profile">{me?.role === 'student' ? '● 學生組別' : ready ? '● Google 已授權' : '○ 尚未登入'}</div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow">MAKE EVERY ANSWER COUNT</div><h1>{isTeacher ? '把課堂的靈感，接起來。' : activity ? '準備好，換你們出手。' : '找到活動，一起加入。'}</h1><p className="muted">{isTeacher ? '從 Guided Notes 開始，讓每一組的答案都被看見。' : '選擇組別、完整填答，一起把答案送上課堂。'}</p></div><span className="pill">{isTeacher ? '教師工作區' : '學生工作區'}</span></div>
        {error && <div role="alert" className="alert error">{error}<button onClick={() => setError('')} aria-label="關閉錯誤訊息">×</button></div>}
        {notice && <div role="status" className="alert success">{notice}</div>}
        {isTeacher && !ready && <section className="card welcome"><div className="icon-box">↗</div><h2>連結你的 Google Sheets</h2><p>登入老師的 Google 帳號，選取雲端學習單，直接開始一場搶答活動。</p><a className="button primary" href="/api/auth/google">使用 Google 帳號登入</a>{me && !me.googleConfigured && <p className="setup-note">此裝置尚未完成 Google 連線設定，請依專案 README 完成老師端設定後再登入。</p>}{me?.role === 'teacher' && <p className="setup-note">程序重新啟動後需重新授權，原有活動與作答紀錄仍保留。</p>}</section>}
        {ready && <details className="card new-activity" open={!activity}><summary><span className="icon-box small-icon">＋</span><strong>建立新的搶答活動</strong><span className="muted">搜尋 → 預覽 → 建立</span></summary><div className="form-grid">
          <div><label htmlFor="keyword">01 搜尋雲端 Guided Notes 名稱</label><form className="inline" onSubmit={e => { e.preventDefault(); const id = ++requestId.current; setSource(undefined); setSheetId(''); setSheets([]); setSearched(false); setPreviewing(false); if (keyword.trim()) void run(async () => { const results = await api<{ id: string; name: string }[]>(`/spreadsheets?keyword=${encodeURIComponent(keyword.trim())}`); if (requestId.current === id) { setSheets(results); setSearched(true); } }); }}><input id="keyword" value={keyword} onChange={e => { setKeyword(e.target.value); setSearched(false); ++requestId.current; setSheets([]); setSource(undefined); setSheetId(''); setPreviewing(false); }}/><button disabled={busy || !keyword.trim()}>搜尋</button></form>
          <select aria-label="Google 試算表" value={sheetId} onChange={e => void preview(e.target.value)}><option value="">選擇搜尋結果</option>{sheets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          {searched && !sheets.length && <p role="status">沒有符合名稱的試算表，請更換關鍵字。</p>}
          {previewing && <p role="status">正在讀取題目預覽…</p>}
          {source && <div className="source-info"><strong>{source.title} · {source.questions.length} 題</strong>{source.questions.map(q => <div key={q.no}><h3>第 {q.no} 題</h3>{q.parts.map((p, i) => <p key={i}>{q.parts.length > 1 ? `（${p.label}）` : ''}{p.prompt}</p>)}</div>)}</div>}</div>
          <div><label htmlFor="title">02 活動名稱</label><input id="title" value={title} onChange={e => setTitle(e.target.value)}/><label htmlFor="count">建立組數</label><input id="count" type="number" min="1" max="100" value={count} onChange={e => setCount(Number(e.target.value))}/><p className="muted">固定啟用全部題目，由老師手動結束搶答。</p><button className="primary full" disabled={busy || previewing || !source || !title.trim()} onClick={() => void run(async () => { const a = await api<{ id: string }>('/activities', { title, groups: count, spreadsheetId: sheetId, previewId: source?.previewId }); active.current = a.id; }, '活動已建立，可複製下方學生連結。')}>建立活動 →</button></div>
        </div></details>}
        {!isTeacher && (!activity || choosingNext) && <section className="card join-card"><div className="section-top"><h2>加入本機活動</h2><span className="pill">免登入</span></div><label htmlFor="join">選擇準備中的活動</label><select id="join" value={joinActivity} onChange={e => { setJoinActivity(e.target.value); setGroup(''); }}><option value="">請選擇活動</option>{list.filter(a => a.phase === 'PREPARING').map(a => <option key={a.id} value={a.id}>{a.title}</option>)}</select><div className="two-columns"><div><label htmlFor="group">選擇未占用組別</label><select id="group" value={group} onChange={e => setGroup(e.target.value)}><option value="">選擇組別</option>{chosenJoin?.groups.map(g => <option key={g.number} value={g.number} disabled={!g.available}>第 {g.number} 組{!g.available ? '（已占用）' : ''}</option>)}</select></div><div><label htmlFor="name">你們的組名</label><input id="name" value={name} onChange={e => setName(e.target.value)} placeholder="例如：火箭隊"/></div></div><p className="muted small">顯示為「第 X 組-組名」。加入後不能改組或改名。</p><button className="primary full" disabled={busy || !joinActivity || !group || !name.trim()} onClick={() => void run(async () => { await api(`/activities/${joinActivity}/join`, { number: Number(group), name }); active.current = joinActivity; setChoosingNext(false); setName(''); }, '已加入活動，等老師開始就能作答。')}>確認組別並加入 →</button></section>}
        {!isTeacher && me?.activity && list.find(a => a.id === me.activity)?.phase === 'ENDED' && <button disabled={busy} onClick={() => { setChoosingNext(true); setJoinActivity(''); setGroup(''); setName(''); }}>加入其他活動 →</button>}
        {activity && !choosingNext && <>
          <div className="stats"><div className="stat"><span>ACTIVITY STATUS</span><strong><i className={`dot ${activity.phase.toLowerCase()}`}/>{phases[activity.phase]}</strong></div><div className="stat"><span>{activity.isTeacher ? 'GROUPS JOINED' : 'YOUR TEAM'}</span><strong>{activity.isTeacher ? `${activity.joinedCount} / ${activity.groups.length} 組` : `第 ${activity.mine?.number} 組-${activity.mine?.name}`}</strong></div><div className="stat"><span>OPEN QUESTIONS</span><strong>{activity.selected.length}<small> 個完整題號</small></strong></div></div>
          <section className="card activity-main"><div className="section-top"><div><div className="eyebrow">{result ? 'ACTIVITY RESULTS' : 'LIVE SESSION'}</div><h2>{activity.title}</h2></div><div className="actions">{activity.isTeacher && !activity.legacy && activity.phase === 'PREPARING' && <><button disabled={busy} onClick={() => void run(() => api(`/activities/${activity.id}/reload`, {}), '題目已重新載入並全部啟用。')}>重新載入題目</button><button className="primary" disabled={busy} onClick={() => void run(() => api(`/activities/${activity.id}/start`, {}), '搶答已開始。')}>開始搶答 →</button></>}{activity.isTeacher && activity.phase === 'RUNNING' && <button className="danger" disabled={busy} onClick={() => void run(() => api(`/activities/${activity.id}/end`, {}), '活動已結束，正在自動回寫成功答案。')}>結束搶答</button>}</div></div>
          {activity.phase === 'PREPARING' && <div className="waiting"><div className="waiting-symbol">◌</div><h3>{activity.isTeacher ? '等每一組，找到自己的位置。' : '已就位，等待老師開始。'}</h3><p>{activity.isTeacher ? '即使沒有組別加入，也能開始。開始後不再接受新組加入。' : '老師開始搶答後，才會顯示題目。'}</p></div>}
          {activity.legacy && <p className="alert">舊版活動僅供查看原有紀錄；準備中的活動請重新建立。</p>}
          {activity.isTeacher && !activity.legacy && activity.phase === 'PREPARING' && <div className="source-info"><label htmlFor="student-link">學生加入連結（限本機）</label><input id="student-link" readOnly value={`${location.origin}/?view=student&activity=${activity.id}`}/><button onClick={() => void run(() => navigator.clipboard.writeText(`${location.origin}/?view=student&activity=${activity.id}`), '已複製學生連結。')}>複製連結</button></div>}
          {activity.isTeacher && result && <button className="primary" disabled={busy} onClick={() => void run(download, '此活動 CSV 已下載。')}>匯出此活動 CSV</button>}
          {(activity.isTeacher || result) && <><h3>各組作答狀況</h3><p className="muted small">每題順位 1 為該題搶答成功組別。</p><div className="matrix-scroll"><table className="matrix"><thead><tr><th scope="col">組別／題號</th>{activity.questions.map(q => <th scope="col" key={q.no}>第 {q.no} 題</th>)}</tr></thead><tbody>{activity.groups.map(g => <tr key={g.number}><th scope="row">第 {g.number} 組{g.name ? `-${g.name}` : ''}</th>{activity.questions.map(q => { const answer = activity.submissions.find(s => s.no === q.no && s.groupNo === g.number); return <td key={q.no}>{answer ? `第 ${answer.rank} 順位` : '未作答'}</td>; })}</tr>)}</tbody></table></div>
          <details className="answers-list" key={activity.id}><summary>完整答案清單（{activity.submissions.length} 筆，依活動收件序號）</summary>{[...activity.submissions].sort((a,b) => (a.receiptSequence ?? Number.MAX_SAFE_INTEGER) - (b.receiptSequence ?? Number.MAX_SAFE_INTEGER)).map(s => <article className="question" key={`${s.no}-${s.groupNo}`}><h3>第 {s.groupNo} 組-{activity.groups.find(g => g.number === s.groupNo)?.name ?? '未命名'} · 第 {s.no} 題</h3><p>活動收件序號：{s.receiptSequence ?? '未記錄'} · 每題順位：{s.rank}</p>{activity.questions.find(q => q.no === s.no)?.parts.map((p,i) => <div key={i}><strong>{p.label && `（${p.label}）`}{p.prompt}</strong><p className="full-answer">{s.answers[i]}</p></div>)}</article>)}</details></>}
          {activity.questions.filter(q => activity.selected.includes(q.no)).map(q => {
            const own = activity.submissions.find(s => s.no === q.no && s.groupNo === activity.mine?.number);
            const job = activity.jobs.find(j => j.no === q.no);
            return <article className="question" key={`${activity.id}-${q.no}`}><div className="question-head"><h3><span className="number">{q.no.padStart(2, '0')}</span>第 {q.no} 題</h3><span className="pill">{q.parts.length > 1 ? `${q.parts.length} 個子題・一起送出` : '單題'}</span></div>
              {q.parts.map((p, i) => <div className="part" key={p.label}><label htmlFor={`answer-${q.no}-${i}`}>{q.parts.length > 1 && <b>（{p.label}）</b>}{p.prompt}</label>{!activity.isTeacher && !result && <textarea id={`answer-${q.no}-${i}`} rows={2} placeholder={activity.phase === 'PREPARING' ? '等待開始搶答' : '輸入答案，所有子題皆必填'} disabled={activity.phase !== 'RUNNING' || !!own || busy} value={own?.answers[i] ?? drafts[q.no]?.[i] ?? ''} onChange={e => setDrafts(previous => ({ ...previous, [q.no]: q.parts.map((_, j) => j === i ? e.target.value : previous[q.no]?.[j] ?? '') }))}/>}</div>)}
              {!activity.isTeacher && activity.phase === 'RUNNING' && <div className="submit-row"><span className="muted small">{own ? '✓ 已送出，答案已鎖定' : '下好離手：每組每題號只能送出一次'}</span><button className="primary" disabled={busy || !!own || q.parts.some((_, i) => !drafts[q.no]?.[i]?.trim())} onClick={() => void run(() => api(`/activities/${activity.id}/answers`, { no: q.no, answers: drafts[q.no] }), '答案已成功送出並保存。')}>{own ? '已送出' : '送出整題 →'}</button></div>}
              {result && !activity.submissions.some(s => s.no === q.no) && <p className="empty">無人作答</p>}
              {activity.isTeacher && result && <div className={`writeback ${job?.status === 'FAILED' ? 'failed' : ''}`}><span>{!job ? '無人作答，保留 Google Sheets 原內容' : ({ PENDING: '等待自動回寫', WRITING: '正在寫回 Google Sheets…', SUCCEEDED: '✓ Google API 已確認整題回寫成功', FAILED: '回寫失敗／尚未確認成功' })[job.status]}{job?.error && <small>{job.error}</small>}</span>{job?.status === 'FAILED' && <button disabled={busy} onClick={() => void run(() => api(`/activities/${activity.id}/retry/${q.no}`, {}), '已安排重試，搶答順位保持不變。')}>重試此題</button>}</div>}
            </article>;
          })}</section>
        </>}
        {!activity && <div className="principles"><div><span>01</span><h3>以整題為單位</h3><p>題組一起送出，保留每個子題的答案。</p></div><div><span>02</span><h3>讓速度說話</h3><p>按有效送出順序決定成功組別。</p></div><div><span>03</span><h3>回到原來的講義</h3><p>結束後自動寫回線上作答區。</p></div></div>}
        <footer>課間 · Guided Notes 搶答系統 <span>專注參與，讓想法發生。</span></footer>
      </div>
    </main>
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
