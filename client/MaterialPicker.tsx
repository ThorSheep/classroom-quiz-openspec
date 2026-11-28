import { useEffect, useRef, useState } from 'react';
import type { Snapshot } from '../shared/types';
import { api } from './api';

export function MaterialPicker({ onCreated, onError }: { onCreated: (id: string) => Promise<void>; onError: (error: unknown) => void }) {
  const [sheets, setSheets] = useState<{id: string; name: string}[]>([]);
  const [loading, setLoading] = useState(true); const [failed, setFailed] = useState(false);
  const [keyword, setKeyword] = useState(''); const [source, setSource] = useState<Snapshot & {previewId: string}>();
  const [title, setTitle] = useState(''); const [count, setCount] = useState(6);
  const [reading, setReading] = useState(''); const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0); const generation = useRef(0); const alive = useRef(true);
  const report = useRef(onError); report.current = onError;
  useEffect(() => {
    alive.current = true; let disposed = false; setLoading(true); setFailed(false); setSource(undefined); ++generation.current;
    void api<{id: string; name: string}[]>('/spreadsheets').then(files => { if (!disposed) setSheets(files); })
      .catch(e => { if (!disposed) { setFailed(true); setSheets([]); report.current(e); } })
      .finally(() => { if (!disposed) setLoading(false); });
    return () => { disposed = true; alive.current = false; ++generation.current; };
  }, [retry]);
  const preview = async (id: string) => {
    const request = ++generation.current; setReading(id); setSource(undefined);
    try {
      const next = await api<Snapshot & {previewId: string}>('/source', {spreadsheetId: id});
      if (alive.current && generation.current === request) { setSource(next); setTitle(next.title); }
    } catch (e) { if (alive.current && generation.current === request) report.current(e); }
    finally { if (alive.current && generation.current === request) setReading(''); }
  };
  const files = sheets.filter(s => s.name.toLocaleLowerCase().includes(keyword.trim().toLocaleLowerCase()));
  return <div className="form-grid">
    <div><label htmlFor="keyword">搜尋試算表名稱</label><input id="keyword" value={keyword} onChange={e => setKeyword(e.target.value)} placeholder="輸入名稱中的關鍵字"/>
      <p className="muted small">包含你擁有及他人分享、有權存取的試算表。</p>
      {loading ? <p role="status">載入全部試算表…</p> : failed ? <div><p>清單載入失敗，請重試。</p><button onClick={() => setRetry(n => n+1)}>重試載入</button></div> : <>
        <ul className="sheet-list" aria-label="可存取的試算表">{files.map(s => <li key={s.id} className={source?.spreadsheetId === s.id ? 'selected-sheet' : ''}>
          <span>{s.name}</span><button disabled={busy} onClick={() => void preview(s.id)}>{reading === s.id ? '讀取中…' : '預覽題目'}</button>
        </li>)}</ul>
        {!files.length && <p role="status">{sheets.length ? '沒有符合名稱的試算表。' : '此帳號沒有可存取的試算表。'}</p>}
      </>}
    </div>
    <div><h3>題目預覽</h3>{reading && <p role="status">正在讀取第一工作表…</p>}
      {!source && !reading && <p className="muted">先按試算表右側的「預覽題目」。</p>}
      {source && <div className="source-info"><strong>{source.title}</strong><span>{source.sheetTitle} · 全部 {source.questions.length} 題</span>
        {source.questions.map(q => <div key={q.no}><h4>第 {q.no} 題</h4>{q.parts.map((p,i) => <p key={i}>{q.parts.length > 1 && `（${p.label}）`}{p.prompt}</p>)}</div>)}
      </div>}
      <form onSubmit={e => { e.preventDefault(); if (!source || busy || reading) return; setBusy(true);
        void api<{id: string}>('/activities', {title, groups: count, spreadsheetId: source.spreadsheetId, previewId: source.previewId})
          .then(async a => { if (alive.current) await onCreated(a.id); }).catch(e => { if (alive.current) report.current(e); }).finally(() => { if (alive.current) setBusy(false); });
      }}><label htmlFor="title">活動名稱</label><input id="title" required value={title} onChange={e => setTitle(e.target.value)}/>
        <label htmlFor="count">組數</label><input id="count" type="number" min="1" max="100" required value={count} onChange={e => setCount(Number(e.target.value))}/>
        <p className="muted small">全部題目一起啟用，由老師手動結束搶答。</p>
        <button className="primary full" disabled={busy || !!reading || !source || !title.trim() || !Number.isInteger(count) || count < 1 || count > 100}>確認題目並建立活動</button>
      </form>
    </div>
  </div>;
}
