import express from 'express';
import { randomUUID } from 'node:crypto';
import { exportCsv, exportFilename } from './csv.js';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { QuizStore } from './store.js';
import { GoogleGateway, type GoogleAccess } from './google.js';
import type { Session, Snapshot } from '../shared/types.js';

function cookie(header = '') { return /(?:^|;\s*)quiz_sid=([a-f0-9]{64})(?:;|$)/.exec(header)?.[1]; }
export function createQuizApp(store: QuizStore, google: GoogleAccess, frontendOrigin: string) {
  const app = express(); app.disable('x-powered-by');
  const http = createServer(app); const io = new Server(http, {
    cors: { origin: frontendOrigin, credentials: true },
    allowRequest: (req, accept) => {
      let local = false;
      try { local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(`http://${req.headers.host}`).hostname); } catch { /* 拒絕無效 Host。 */ }
      const origin = req.headers.origin;
      accept(null, local && (!origin || origin === frontendOrigin || origin === `http://${req.headers.host}`));
    },
  });
  const sources = new Map<string, { sid: string; snapshot: Snapshot }>(); let working = false;
  app.use((req, res, next) => {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)) return res.status(403).json({ error: '僅允許本機存取。' });
    if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin && req.headers.origin !== frontendOrigin && req.headers.origin !== `http://${req.headers.host}`) return res.status(403).json({ error: '請從本機應用程式操作。' });
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', (req, res, next) => {
    const supplied = cookie(req.headers.cookie); const session = store.session(supplied);
    res.locals.session = session;
    if (supplied !== session.id) res.setHeader('Set-Cookie', `quiz_sid=${session.id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`);
    next();
  });
  const session = (res: express.Response): Session => res.locals.session;
  const owner = (res: express.Response): string => {
    const s = session(res); if (!s.owner || !google.authenticated(s.owner)) throw new Error('請老師先使用 Google 帳號登入授權。'); return s.owner;
  };
  const owns = (res: express.Response, id: string) => { const who = owner(res); if (store.activity(id).owner !== who) throw new Error('無權操作其他老師的活動。'); return who; };
  io.use((socket, next) => {
    const id = cookie(socket.handshake.headers.cookie); const known = id ? store.db.prepare('SELECT id FROM sessions WHERE id=?').get(id) : undefined;
    if (!known) return next(new Error('請先重新載入頁面。'));
    socket.data.sid = id; next();
  });
  const notify = (id: string, submitter?: string) => {
    const a = store.activity(id);
    for (const socket of io.sockets.sockets.values()) {
      const s = store.session(socket.data.sid as string);
      const teacher = s.owner === a.owner && !!s.owner && google.authenticated(s.owner);
      // 搶答中別組送出不通知學生，避免藉事件時間推知作答狀況。
      const browsing = !s.owner && (!s.activity || store.activity(s.activity).phase === 'ENDED');
      if (teacher || (s.activity === id && (!submitter || s.id === submitter || a.phase === 'ENDED')) || (browsing && a.phase !== 'RUNNING' && !submitter)) socket.emit('changed', { id });
    }
  };
  async function jobs() {
    if (working) return; working = true;
    try {
      for (const a of store.activities().filter(a => a.phase === 'ENDED')) {
        for (const job of store.jobs(a.id).filter(j => j.status === 'PENDING')) {
          store.job(a.id, job.no, 'WRITING'); notify(a.id);
          try {
            const winner = store.submissions(a.id).find(s => s.no === job.no && s.rank === 1);
            const q = a.snapshot.questions.find(q => q.no === job.no);
            if (!winner || !q) throw new Error('找不到固定的成功答案，請檢查活動紀錄。');
            await google.write(a.owner, a.snapshot, q, winner.answers);
            store.job(a.id, job.no, 'SUCCEEDED');
          } catch (error) { store.job(a.id, job.no, 'FAILED', error instanceof Error ? error.message : '線上寫入未確認，請重試。'); }
          notify(a.id);
        }
      }
    } finally { working = false; }
  }
  app.get('/api/me', (_req, res) => {
    const s = session(res); res.json({ role: s.activity ? 'student' : s.owner ? 'teacher' : 'guest', activity: s.activity,
      authenticated: !!s.owner && google.authenticated(s.owner), googleConfigured: google instanceof GoogleGateway ? google.configured : false });
  });
  app.get('/api/auth/google', (_req, res) => {
    if (!(google instanceof GoogleGateway)) throw new Error('此執行環境不提供 Google 登入。');
    if (session(res).activity) throw new Error('此瀏覽器已加入學生組別，請用另一個瀏覽器登入老師。');
    res.redirect(google.begin(session(res).id));
  });
  app.get('/api/auth/google/callback', async (req, res) => {
    try {
      if (!(google instanceof GoogleGateway) || typeof req.query.code !== 'string' || typeof req.query.state !== 'string') throw new Error('Google 授權已取消，請重新登入。');
      const who = await google.finish(session(res).id, req.query.state, req.query.code); store.teacher(session(res).id, who);
      res.redirect(frontendOrigin);
    } catch { res.redirect(`${frontendOrigin}/?authError=1`); }
  });
  app.get('/api/spreadsheets', async (req, res) => { const who = owner(res); const keyword = typeof req.query.keyword === 'string' ? req.query.keyword.trim() : ''; res.json(keyword ? await google.list(who, keyword) : []); });
  app.post('/api/source', async (req, res) => {
    const s = await google.read(owner(res), String(req.body.spreadsheetId ?? '')); const previewId = randomUUID(); sources.set(previewId, { sid: session(res).id, snapshot: s });
    const ownPreviews = [...sources].filter(([,v]) => v.sid === session(res).id);
    ownPreviews.slice(0, Math.max(0, ownPreviews.length - 10)).forEach(([key]) => sources.delete(key)); res.json({ ...s, previewId });
  });
  app.get('/api/activities', (_req, res) => {
    const s = session(res);
    const canJoin = !s.activity || store.activity(s.activity).phase === 'ENDED';
    res.json(store.activities().filter(a => s.owner ? a.owner === s.owner : store.groups(a.id).some(g => g.sid === s.id) || (canJoin && a.phase === 'PREPARING' && a.rulesVersion === 2))
      .map(a => ({ id: a.id, title: a.title, phase: a.phase, groups: a.phase === 'PREPARING' ? store.groups(a.id).map(g => ({ number: g.number, available: !g.sid })) : [] })));
  });
  app.post('/api/activities', (req, res) => {
    const who = owner(res); const source = sources.get(String(req.body.previewId));
    if (!source || source.sid !== session(res).id || source.snapshot.spreadsheetId !== req.body.spreadsheetId) throw new Error('預覽已失效或與所選試算表不符，請重新選擇並預覽。');
    if ('selected' in req.body || 'duration' in req.body || 'deadline' in req.body) throw new Error('新活動固定啟用全部題目，僅由老師手動結束。');
    const a = store.create(who, String(req.body.title ?? ''), Number(req.body.groups), source.snapshot);
    notify(a.id); res.status(201).json({ id: a.id });
  });
  app.get('/api/activities/:id/join-info', (req, res) => {
    const a = store.activity(req.params.id); const s = session(res);
    if (s.owner) throw new Error('老師身分不能加入學生組別，請使用另一個瀏覽器。');
    if (s.activity && s.activity !== a.id && store.activity(s.activity).phase !== 'ENDED') throw new Error('請等待原活動結束後再加入其他活動。');
    if (store.groups(a.id).some(g => g.sid === s.id)) return res.json({ id: a.id, restore: true });
    if (a.phase !== 'PREPARING' || a.rulesVersion !== 2) throw new Error('此活動已開始、已結束或為舊版，不能加入。');
    res.json({ id: a.id, title: a.title, phase: a.phase, groups: store.groups(a.id).map(g => ({ number: g.number, available: !g.sid })) });
  });
  app.get('/api/activities/:id/export', (req, res) => {
    owns(res, req.params.id); const a = store.activity(req.params.id);
    if (a.phase !== 'ENDED') throw new Error('活動結束後才能匯出。');
    const name = exportFilename(a);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="quiz-results.csv"; filename*=UTF-8''${encodeURIComponent(name).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`);
    res.send(exportCsv(a, store.groups(a.id), store.submissions(a.id)));
  });
  app.get('/api/activities/:id', (req, res) => {
    res.json(store.view(session(res).id, req.params.id, !!session(res).owner && google.authenticated(session(res).owner!)));
  });
  app.post('/api/activities/:id/join', (req, res) => {
    store.join(session(res).id, req.params.id, Number(req.body.number), String(req.body.name ?? '')); notify(req.params.id); res.json({ ok: true });
  });
  app.post('/api/activities/:id/reload', async (req, res) => {
    const who = owns(res, req.params.id); const a = store.activity(req.params.id);
    if (a.phase !== 'PREPARING') throw new Error('開始後不能重新載入。');
    const next = await google.read(who, a.snapshot.spreadsheetId); store.reload(a.id, next); notify(a.id); res.json({ ok: true });
  });
  app.post('/api/activities/:id/start', (req, res) => { owns(res, req.params.id); store.start(req.params.id); notify(req.params.id); res.json({ ok: true }); });

  app.post('/api/activities/:id/end', (req, res) => { owns(res, req.params.id); store.end(req.params.id); notify(req.params.id); void jobs(); res.json({ ok: true }); });
  app.post('/api/activities/:id/answers', (req, res) => {
    try { store.submit(session(res).id, req.params.id, String(req.body.no ?? ''), req.body.answers); }
    finally { if (store.activity(req.params.id).phase === 'ENDED') { notify(req.params.id); void jobs(); } }
    notify(req.params.id, session(res).id); res.json({ ok: true });
  });
  app.post('/api/activities/:id/retry/:no', (req, res) => { owns(res, req.params.id); store.retry(req.params.id, req.params.no); void jobs(); res.json({ ok: true }); });
  app.use('/api', (_req, res) => res.status(404).json({ error: '找不到此操作。' }));
  if (existsSync(resolve('dist/client/index.html'))) { app.use(express.static(resolve('dist/client'))); app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/client/index.html'))); }
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    void _next; // Express 以四個參數辨識錯誤處理器。
    const message = error instanceof Error ? error.message : '操作未完成，請重試。';
    // SQLite／JSON 原始錯誤不回傳給使用者。
    res.status(400).json({ error: /SQLITE|UNIQUE constraint|Unexpected token|JSON at position/i.test(message) ? '操作未完成或資料已更新，請重新載入後重試。' : message });
  });
  const timer = setInterval(() => { void jobs(); }, 500); timer.unref();
  return { app, http, io, jobs, close: async () => { clearInterval(timer); await new Promise<void>(done => io.close(() => done())); store.close(); } };
}
