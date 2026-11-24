import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Activity, Group, Job, Session, Snapshot, Submission, ActivityView } from '../shared/types.js';

export class QuizStore {
  readonly db: DatabaseSync;
  constructor(path: string, readonly clock = () => Date.now()) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS activities(id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS groups(activity TEXT NOT NULL, number INTEGER NOT NULL, name TEXT, sid TEXT, PRIMARY KEY(activity,number), UNIQUE(activity,sid));
      CREATE TABLE IF NOT EXISTS submissions(activity TEXT NOT NULL, no TEXT NOT NULL, groupNo INTEGER NOT NULL, answers TEXT NOT NULL, rank INTEGER NOT NULL, PRIMARY KEY(activity,no,groupNo), UNIQUE(activity,no,rank));
      CREATE TABLE IF NOT EXISTS jobs(activity TEXT NOT NULL, no TEXT NOT NULL, status TEXT NOT NULL, error TEXT, attempts INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(activity,no));
      CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, owner TEXT, activity TEXT, groupNo INTEGER);
      UPDATE jobs SET status='FAILED', error='程序曾中斷，線上寫入結果未確認，請重新授權後重試。' WHERE status='WRITING';`);
  }
  close() { this.db.close(); }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  session(id?: string): Session {
    if (id) { const old = this.db.prepare('SELECT * FROM sessions WHERE id=?').get(id); if (old) return old as unknown as Session; }
    const next = { id: randomBytes(32).toString('hex'), owner: null, activity: null, groupNo: null };
    this.db.prepare('INSERT INTO sessions(id) VALUES(?)').run(next.id); return next;
  }
  teacher(sid: string, owner: string) {
    const s = this.session(sid); if (s.activity) throw new Error('此瀏覽器已加入學生組別，請使用另一個瀏覽器登入老師。');
    if (s.owner && s.owner !== owner) throw new Error('此瀏覽器已使用另一位老師身分，請使用獨立瀏覽器。');
    this.db.prepare('UPDATE sessions SET owner=? WHERE id=?').run(owner, sid);
  }
  activity(id: string): Activity {
    const row = this.db.prepare('SELECT payload FROM activities WHERE id=?').get(id);
    if (!row) throw new Error('找不到活動，請重新選擇。');
    return JSON.parse(row.payload as string) as Activity;
  }
  activities(): Activity[] { return this.db.prepare('SELECT payload FROM activities ORDER BY rowid DESC').all().map(r => JSON.parse(r.payload as string) as Activity); }
  save(a: Activity) { this.db.prepare('UPDATE activities SET payload=? WHERE id=?').run(JSON.stringify(a), a.id); }
  groups(id: string): Group[] { return this.db.prepare('SELECT * FROM groups WHERE activity=? ORDER BY number').all(id) as unknown as Group[]; }
  submissions(id: string): Submission[] { return this.db.prepare('SELECT * FROM submissions WHERE activity=? ORDER BY rank').all(id).map(r => ({ ...r, answers: JSON.parse(r.answers as string) })) as unknown as Submission[]; }
  jobs(id: string): Job[] { return this.db.prepare('SELECT * FROM jobs WHERE activity=? ORDER BY rowid').all(id) as unknown as Job[]; }
  create(owner: string, title: string, count: number, selected: string[], duration: number | null, snapshot: Snapshot): Activity {
    if (!title.trim() || !Number.isInteger(count) || count < 1 || count > 100) throw new Error('請輸入活動名稱與 1～100 組。');
    if (duration !== null && (!Number.isFinite(duration) || !Number.isInteger(duration) || duration <= 0)) throw new Error('倒數秒數必須是正整數，或選擇不倒數。');
    if (!selected.length || new Set(selected).size !== selected.length || selected.some(no => !snapshot.questions.some(q => q.no === no))) throw new Error('請選擇至少一個有效的完整題號。');
    const a: Activity = { id: randomUUID(), owner, title: title.trim(), phase: 'PREPARING', snapshot, selected, duration, deadline: null };
    return this.transaction(() => {
      this.db.prepare('INSERT INTO activities VALUES(?,?,?)').run(a.id, owner, JSON.stringify(a));
      const insert = this.db.prepare('INSERT INTO groups(activity,number) VALUES(?,?)');
      for (let i = 1; i <= count; i++) insert.run(a.id, i);
      return a;
    });
  }
  join(sid: string, id: string, number: number, name: string) {
    return this.transaction(() => {
      const a = this.activity(id); const s = this.session(sid);
      if (s.owner || (s.activity && this.activity(s.activity).phase !== 'ENDED')) throw new Error('此瀏覽器已選擇身分，不能改組或改名；請等待原活動結束。');
      if (this.groups(id).some(g => g.sid === sid)) throw new Error('同一活動不能改組或改名。');
      if (a.phase !== 'PREPARING') throw new Error('搶答已開始或結束，不能再加入。');
      if (!name.trim()) throw new Error('組名必填，不能只有空白。');
      const result = this.db.prepare('UPDATE groups SET name=?,sid=? WHERE activity=? AND number=? AND sid IS NULL').run(name.trim(), sid, id, number);
      if (Number(result.changes) !== 1) throw new Error('此組已被占用或不存在，請選擇其他組別。');
      this.db.prepare('UPDATE sessions SET activity=?,groupNo=? WHERE id=?').run(id, number, sid);
    });
  }
  start(id: string) {
    return this.transaction(() => {
      const a = this.activity(id); if (a.phase !== 'PREPARING') throw new Error('此活動無法再次開始，請建立新活動。');
      if (!a.selected.length) throw new Error('重載後沒有有效選題，請先確認題號。');
      a.phase = 'RUNNING'; a.deadline = a.duration === null ? null : this.clock() + a.duration * 1000; this.save(a); return a;
    });
  }
  reload(id: string, snapshot: Snapshot) {
    return this.transaction(() => {
      const a = this.activity(id); if (a.phase !== 'PREPARING') throw new Error('搶答開始後題目已凍結，不能重新載入。');
      a.snapshot = snapshot; a.selected = a.selected.filter(no => snapshot.questions.some(q => q.no === no)); this.save(a); return a;
    });
  }
  select(id: string, selected: unknown) {
    return this.transaction(() => {
      const a = this.activity(id);
      if (a.phase !== 'PREPARING') throw new Error('開始後不能更改開放題號。');
      if (!Array.isArray(selected) || new Set(selected).size !== selected.length || selected.some(no => typeof no !== 'string' || !a.snapshot.questions.some(q => q.no === no))) throw new Error('請選擇有效的完整題號。');
      a.selected = selected; this.save(a);
    });
  }
  end(id: string) {
    return this.transaction(() => {
      const a = this.activity(id); if (a.phase === 'ENDED') return a;
      if (a.phase !== 'RUNNING') throw new Error('請先開始搶答。');
      a.phase = 'ENDED'; this.save(a);
      const answers = this.submissions(id);
      const insert = this.db.prepare("INSERT OR IGNORE INTO jobs(activity,no,status) VALUES(?,?,'PENDING')");
      a.selected.filter(no => answers.some(s => s.no === no && s.rank === 1)).forEach(no => insert.run(id, no)); return a;
    });
  }
  expire(): string[] {
    return this.activities().filter(a => a.phase === 'RUNNING' && a.deadline !== null && a.deadline <= this.clock()).map(a => { this.end(a.id); return a.id; });
  }
  submit(sid: string, id: string, no: string, answers: unknown) {
    // 先處理逾時，結束交易不得因拒絕這筆答案而被 rollback。
    const current = this.activity(id);
    if (current.phase === 'RUNNING' && current.deadline !== null && current.deadline <= this.clock()) this.end(id);
    return this.transaction(() => {
      const a = this.activity(id); const s = this.session(sid);
      if (s.activity !== id || s.groupNo === null) throw new Error('請先加入此活動。');
      if (a.phase !== 'RUNNING' || (a.deadline !== null && this.clock() >= a.deadline)) throw new Error('目前不是搶答階段，或倒數已結束。');
      const q = a.snapshot.questions.find(q => q.no === no && a.selected.includes(no));
      if (!q || !Array.isArray(answers) || answers.length !== q.parts.length || answers.some(x => typeof x !== 'string' || !x.trim())) throw new Error('同一題號所有子題皆必填，請完整填答後一起送出。');
      if (this.submissions(id).some(x => x.no === no && x.groupNo === s.groupNo)) throw new Error('此題已送出，不能修改或重送。');
      const rank = this.submissions(id).filter(x => x.no === no).length + 1;
      this.db.prepare('INSERT INTO submissions VALUES(?,?,?,?,?)').run(id, no, s.groupNo, JSON.stringify(answers.map(x => x.trim())), rank);
    });
  }
  job(id: string, no: string, status: Job['status'], error: string | null = null) {
    this.db.prepare('UPDATE jobs SET status=?,error=?,attempts=attempts+? WHERE activity=? AND no=?').run(status, error, status === 'WRITING' ? 1 : 0, id, no);
  }
  retry(id: string, no: string) {
    const job = this.jobs(id).find(j => j.no === no);
    if (!job || job.status !== 'FAILED') throw new Error('只能重試失敗題號。');
    this.job(id, no, 'PENDING');
  }
  view(sid: string, id: string, authenticated: boolean): ActivityView {
    const a = this.activity(id); const s = this.session(sid);
    const teacher = !!s.owner && s.owner === a.owner && authenticated;
    const mine = this.groups(id).find(g => g.sid === sid);
    if (!teacher && !mine) throw new Error('請以老師登入或加入該活動。');
    const publicResults = a.phase === 'ENDED';
    const submissions = this.submissions(id).filter(x => teacher || publicResults || x.groupNo === mine?.number).map(x => {
      if (teacher || publicResults) return x;
      return { activity: x.activity, no: x.no, groupNo: x.groupNo, answers: x.answers }; // 不洩漏自己的順位以推知他組狀態。
    });
    return { id, title: a.title, phase: a.phase, deadline: a.deadline, duration: a.duration,
      selected: a.selected, questions: a.snapshot.questions.filter(q => (teacher && a.phase === 'PREPARING') || a.selected.includes(q.no)), isTeacher: teacher,
      ...(teacher ? { joinedCount: this.groups(id).filter(g => g.sid).length } : {}),
      groups: this.groups(id).filter(g => teacher || publicResults || g.sid === sid).map(g => ({ number: g.number, name: g.name, available: !g.sid })),
      mine: mine ? { number: mine.number, name: mine.name } : null, submissions, jobs: teacher ? this.jobs(id) : [] };
  }
}
