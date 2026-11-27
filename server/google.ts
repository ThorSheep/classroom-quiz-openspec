import { OAuth2Client } from 'google-auth-library';
import { randomBytes } from 'node:crypto';
import { parseSheet, relocate, cellRange, type Merge } from './parser.js';
import type { Snapshot, Question } from '../shared/types.js';

export interface GoogleAccess {
  authenticated(owner: string): boolean;
  list(owner: string, keyword: string): Promise<{ id: string; name: string }[]>;
  read(owner: string, id: string): Promise<Snapshot>;
  write(owner: string, snapshot: Snapshot, question: Question, answers: string[]): Promise<void>;
}
const scopes = ['openid', 'email', 'https://www.googleapis.com/auth/drive.metadata.readonly', 'https://www.googleapis.com/auth/spreadsheets'];
interface RawSheet { properties: { sheetId: number; title: string; index: number }; merges?: Merge[]; data?: { startRow?: number; startColumn?: number; rowData?: { values?: { formattedValue?: string }[] }[] }[] }
export class GoogleGateway implements GoogleAccess {
  private clients = new Map<string, OAuth2Client>();
  private states = new Map<string, { sid: string; created: number }>();
  readonly configured: boolean;
  constructor(private config: { clientId: string; clientSecret: string; redirectUri: string }) { this.configured = !!config.clientId && !!config.clientSecret; }
  client() { return new OAuth2Client(this.config.clientId, this.config.clientSecret, this.config.redirectUri); }
  authenticated(owner: string) { return this.clients.has(owner); }
  begin(sid: string): string {
    if (!this.configured) throw new Error('尚未設定 Google OAuth，請依 README 設定本機 .env 並重新啟動後端。');
    for (const [key, state] of this.states) if (Date.now() - state.created > 600_000) this.states.delete(key);
    const state = randomBytes(32).toString('hex'); this.states.set(state, { sid, created: Date.now() });
    return this.client().generateAuthUrl({ access_type: 'offline', scope: scopes, state, prompt: 'select_account' });
  }
  async finish(sid: string, state: string, code: string): Promise<string> {
    const pending = this.states.get(state); this.states.delete(state);
    if (!pending || pending.sid !== sid || Date.now() - pending.created > 600_000) throw new Error('Google 登入驗證已失效，請重新開始登入。');
    const client = this.client();
    try {
      const { tokens } = await client.getToken(code);
      if (!tokens.id_token) throw new Error('Missing identity');
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: this.config.clientId });
      const identity = ticket.getPayload(); if (!identity?.sub || !identity.email_verified) throw new Error('Unverified identity');
      client.setCredentials(tokens); this.clients.set(identity.sub, client); return identity.sub;
    } catch { throw new Error('Google 登入或授權未完成，請檢查用戶端設定、測試帳號及 Redirect URI 後重試。'); }
  }
  private access(owner: string) {
    const client = this.clients.get(owner); if (!client) throw new Error('Google 授權尚未建立或已在程序重啟後失效，請老師重新登入後重試。'); return client;
  }
  private async request<T>(owner: string, url: string, method: 'GET' | 'POST' = 'GET', data?: unknown): Promise<T> {
    try {
      const response = await this.access(owner).request<T>({ url, method, data, signal: AbortSignal.timeout(20_000) }); return response.data;
    } catch (error) {
      if (!this.clients.has(owner)) throw error;
      const status = (error as { response?: { status?: number } }).response?.status;
      if (status === 401) { this.clients.delete(owner); throw new Error('Google 授權已失效，請重新登入後重試。'); }
      if (status === 403) throw new Error('Google 拒絕存取，請確認此帳號的讀取／編輯權限與 API 授權後重試。');
      if (status === 404) throw new Error('找不到線上試算表，請確認檔案仍存在且帳號具有權限。');
      throw new Error('Google API 或網路暫時無法完成操作；結果未確認，請檢查連線後重試。');
    }
  }
  async list(owner: string, keyword: string) {
    if (!keyword.trim()) return [];
    const escaped = keyword.trim().replaceAll("\\", "\\\\").replaceAll("'", "\\'");
    const files: { id: string; name: string }[] = []; let page = '';
    do {
      const params = new URLSearchParams({ q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and name contains '" + escaped + "'", fields: 'nextPageToken,files(id,name)', pageSize: '100', orderBy: 'modifiedTime desc' });
      if (page) params.set('pageToken', page);
      const result = await this.request<{ files?: { id: string; name: string }[]; nextPageToken?: string }>(owner, `https://www.googleapis.com/drive/v3/files?${params}`);
      files.push(...result.files ?? []); page = result.nextPageToken ?? '';
    } while (page);
    return files;
  }
  async read(owner: string, id: string): Promise<Snapshot> {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('試算表識別無效，請從清單重新選擇。');
    const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}`;
    const metadata = await this.request<{ properties: { title: string }; sheets?: RawSheet[] }>(owner, `${base}?fields=properties(title),sheets(properties)`);
    const first = metadata.sheets?.slice().sort((a, b) => (a.properties.index ?? 0) - (b.properties.index ?? 0))[0];
    if (!first) throw new Error('第一工作表不存在，請修正來源後重新載入。');
    const params = new URLSearchParams({ ranges: `'${first.properties.title.replaceAll("'", "''")}'`, fields: 'sheets(properties,merges,data(startRow,startColumn,rowData(values(formattedValue))))' });
    const response = await this.request<{ sheets?: RawSheet[] }>(owner, `${base}?${params}`);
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
  async write(owner: string, snapshot: Snapshot, question: Question, answers: string[]) {
    const current = await this.read(owner, snapshot.spreadsheetId);
    // 不允許第一工作表被換成另一張表後，恰巧同題號而誤寫。
    if (current.sheetId !== snapshot.sheetId) throw new Error('第一工作表已被替換，無法核對原作答區，請恢復來源後重試。');
    const target = relocate(question, current);
    const result = await this.request<{ totalUpdatedCells?: number; responses?: { updatedCells?: number }[] }>(owner,
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(snapshot.spreadsheetId)}/values:batchUpdate`, 'POST', {
        valueInputOption: 'RAW', includeValuesInResponse: true,
        data: target.parts.map((p, i) => ({ range: cellRange(current.sheetTitle, p.row, p.col), values: [[answers[i]]] })),
      });
    if (result.totalUpdatedCells !== answers.length || result.responses?.length !== answers.length || result.responses.some(r => r.updatedCells !== 1)) throw new Error('Google 未確認所有子題寫入成功，請檢查線上結果後重試。');
  }
}
