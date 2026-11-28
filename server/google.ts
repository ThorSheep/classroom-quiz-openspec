import { OAuth2Client } from 'google-auth-library';
import { randomBytes } from 'node:crypto';
import { parseSheet, relocate, cellRange, type Merge } from './parser.js';
import type { Snapshot, Question } from '../shared/types.js';

export interface GoogleAccess {
  authenticated(owner: string, sid?: string): boolean;
  list(owner: string, keyword?: string, sid?: string): Promise<{ id: string; name: string }[]>;
  read(owner: string, id: string, sid?: string): Promise<Snapshot>;
  write(owner: string, snapshot: Snapshot, question: Question, answers: string[], sid?: string): Promise<void>;
}
export type AuthIntent = 'login' | 'reconnect' | 'switch';
const scopes = ['openid', 'email', 'https://www.googleapis.com/auth/drive.metadata.readonly', 'https://www.googleapis.com/auth/spreadsheets'];
interface RawSheet { properties: { sheetId: number; title: string; index: number }; merges?: Merge[]; data?: { startRow?: number; startColumn?: number; rowData?: { values?: { formattedValue?: string }[] }[] }[] }
export class GoogleGateway implements GoogleAccess {
  private clients = new Map<string, OAuth2Client>();
  private bindings = new Map<string, string>();
  private profiles = new Map<string, string>();
  private versions = new Map<string, number>();
  private attempts = new Map<string, number>();
  private states = new Map<string, { sid: string; created: number; intent: AuthIntent; owner: string | null; version: number; attempt: number }>();
  readonly configured: boolean;
  onConnectionChange?: (sid: string) => void;
  constructor(private config: { clientId: string; clientSecret: string; redirectUri: string }, private clock = () => Date.now()) { this.configured = !!config.clientId && !!config.clientSecret; }
  client() { return new OAuth2Client(this.config.clientId, this.config.clientSecret, this.config.redirectUri); }
  version(sid: string) { return this.versions.get(sid) ?? 0; }
  profile(sid: string) { return this.profiles.get(sid) ?? null; }
  private key(owner: string, sid?: string) {
    if (sid !== undefined) return this.bindings.get(sid) === owner && this.clients.has(sid) ? sid : undefined;
    return this.clients.has(owner) ? owner : [...this.bindings].find(([key, who]) => who === owner && this.clients.has(key))?.[0];
  }
  authenticated(owner: string, sid?: string) { return this.key(owner, sid) !== undefined; }
  disconnect(sid: string) {
    this.clients.delete(sid); this.bindings.delete(sid); this.profiles.delete(sid);
    this.versions.set(sid, this.version(sid) + 1);
    for (const [key,state] of this.states) if (state.sid === sid) this.states.delete(key);
    this.onConnectionChange?.(sid);
  }
  begin(sid: string, intent: AuthIntent = 'login', owner: string | null = null): string {
    if (!this.configured) throw new Error('尚未設定 Google OAuth，請依 README 設定本機 .env 並重新啟動後端。');
    for (const [key,state] of this.states) if (state.sid === sid || this.clock() - state.created > 600_000) this.states.delete(key);
    const attempt = (this.attempts.get(sid) ?? 0) + 1; this.attempts.set(sid, attempt);
    const state = randomBytes(32).toString('hex'); this.states.set(state, { sid, created: this.clock(), intent, owner, version: this.version(sid), attempt });
    return this.client().generateAuthUrl({ access_type: 'offline', scope: scopes, state, prompt: 'consent select_account', ...(intent === 'reconnect' && this.profile(sid) ? { login_hint: this.profile(sid)! } : {}) });
  }
  async finish(sid: string, state: string, code: string, accept?: (owner: string, intent: AuthIntent) => void): Promise<string> {
    const pending = this.states.get(state); this.states.delete(state);
    if (!pending || pending.sid !== sid || this.clock() - pending.created > 600_000 || (pending.version !== this.version(sid) || pending.attempt !== this.attempts.get(sid))) throw new Error('Google 登入驗證已失效，請重新開始登入。');
    const client = this.client();
    let result;
    try {
      const { tokens } = await client.getToken(code);
      if (!tokens.id_token) throw new Error('Missing identity');
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: this.config.clientId });
      const identity = ticket.getPayload(); if (!identity?.sub || !identity.email_verified) throw new Error('Unverified identity');
      result = { tokens, identity };
    } catch { throw new Error('Google 登入或授權未完成，請檢查用戶端設定、測試帳號及 Redirect URI 後重試。'); }
    const { tokens, identity } = result;
    if ((pending.version !== this.version(sid) || pending.attempt !== this.attempts.get(sid)) || this.clock() - pending.created > 600_000) throw new Error('Google 登入驗證已失效，請重新開始登入。');
    if (pending.intent !== 'switch' && pending.owner && identity.sub !== pending.owner) throw new Error('重新授權必須使用原 Google 帳號；如需更換請使用切換帳號。');
    const old = this.bindings.get(sid) === identity.sub ? this.clients.get(sid)?.credentials.refresh_token : undefined;
    client.setCredentials({ ...tokens, refresh_token: tokens.refresh_token ?? old });
    accept?.(identity.sub!, pending.intent);
    this.clients.set(sid, client); this.bindings.set(sid, identity.sub!); this.profiles.set(sid, identity.email ?? 'Google 帳號');
    this.versions.set(sid, this.version(sid) + 1);
    this.onConnectionChange?.(sid);
    return identity.sub!;
  }
  private async request<T>(owner: string, url: string, method: 'GET' | 'POST' = 'GET', data?: unknown, sid?: string): Promise<T> {
    const key = this.key(owner, sid); const client = key ? this.clients.get(key) : undefined;
    if (!client || !key) throw new Error('Google 授權尚未建立或已在程序重啟後失效，請老師重新登入後重試。');
    try {
      return (await client.request<T>({ url, method, data, signal: AbortSignal.timeout(20_000) })).data;
    } catch (error) {
      const response = (error as { response?: { status?: number; data?: { error?: string } } }).response;
      if (response?.status === 401 || response?.data?.error === 'invalid_grant' || response?.data?.error === 'invalid_token' || /No refresh token|No refresh token or refresh handler|No access, refresh token/i.test(error instanceof Error ? error.message : '')) {
        if (this.clients.get(key) === client) { this.clients.delete(key); this.versions.set(key, this.version(key) + 1); this.onConnectionChange?.(key); }
        throw new Error('Google 授權已失效，請重新登入後重試。');
      }
      if (response?.status === 403) throw new Error('Google 拒絕存取，請確認此帳號的讀取／編輯權限與 API 授權後重試。');
      if (response?.status === 404) throw new Error('找不到線上試算表，請確認檔案仍存在且帳號具有權限。');
      throw new Error('Google API 或網路暫時無法完成操作；結果未確認，請檢查連線後重試。');
    }
  }
  async list(owner: string, keyword = '', sid?: string) {
    const files: { id: string; name: string }[] = []; let page = '';
    do {
      const params = new URLSearchParams({ q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false", fields: 'nextPageToken,files(id,name)', pageSize: '100', orderBy: 'modifiedTime desc' });
      if (page) params.set('pageToken', page);
      const result = await this.request<{ files?: { id: string; name: string }[]; nextPageToken?: string }>(owner, `https://www.googleapis.com/drive/v3/files?${params}`, 'GET', undefined, sid);
      files.push(...result.files ?? []); page = result.nextPageToken ?? '';
    } while (page);
    return keyword.trim() ? files.filter(f => f.name.toLocaleLowerCase().includes(keyword.trim().toLocaleLowerCase())) : files;
  }
  async read(owner: string, id: string, sid?: string): Promise<Snapshot> {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('試算表識別無效，請從清單重新選擇。');
    const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}`;
    const metadata = await this.request<{ properties: { title: string }; sheets?: RawSheet[] }>(owner, `${base}?fields=properties(title),sheets(properties)`, 'GET', undefined, sid);
    const first = metadata.sheets?.slice().sort((a, b) => (a.properties.index ?? 0) - (b.properties.index ?? 0))[0];
    if (!first) throw new Error('第一工作表不存在，請修正來源後重新載入。');
    const params = new URLSearchParams({ ranges: `'${first.properties.title.replaceAll("'", "''")}'`, fields: 'sheets(properties,merges,data(startRow,startColumn,rowData(values(formattedValue))))' });
    const response = await this.request<{ sheets?: RawSheet[] }>(owner, `${base}?${params}`, 'GET', undefined, sid);
    const sheet = response.sheets?.find(s => (s.properties.sheetId ?? 0) === (first.properties.sheetId ?? 0));
    if (!sheet) throw new Error('無法讀取第一工作表，請確認權限後重試。');
    const values: string[][] = [];
    for (const block of sheet.data ?? []) (block.rowData ?? []).forEach((row, i) => {
      const r = (block.startRow ?? 0) + i; values[r] ??= [];
      (row.values ?? []).forEach((cell, j) => { values[r][(block.startColumn ?? 0) + j] = cell.formattedValue ?? ''; });
    });
    const merges = (sheet.merges ?? []).map(m => ({ ...m, startRowIndex: m.startRowIndex ?? 0, startColumnIndex: m.startColumnIndex ?? 0 }));
    return parseSheet(id, { sheetId: sheet.properties.sheetId ?? 0, title: sheet.properties.title, values, merges }, metadata.properties.title);
  }
  async write(owner: string, snapshot: Snapshot, question: Question, answers: string[], sid?: string) {
    const current = await this.read(owner, snapshot.spreadsheetId, sid);
    // 不允許第一工作表被換成另一張表後，恰巧同題號而誤寫。
    if (current.sheetId !== snapshot.sheetId) throw new Error('第一工作表已被替換，無法核對原作答區，請恢復來源後重試。');
    const target = relocate(question, current);
    const result = await this.request<{ totalUpdatedCells?: number; responses?: { updatedCells?: number }[] }>(owner,
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(snapshot.spreadsheetId)}/values:batchUpdate`, 'POST', {
        valueInputOption: 'RAW', includeValuesInResponse: true,
        data: target.parts.map((p, i) => ({ range: cellRange(current.sheetTitle, p.row, p.col), values: [[answers[i]]] })),
      }, sid);
    if (result.totalUpdatedCells !== answers.length || result.responses?.length !== answers.length || result.responses.some(r => r.updatedCells !== 1)) throw new Error('Google 未確認所有子題寫入成功，請檢查線上結果後重試。');
  }
}
