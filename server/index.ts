import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { loadEnvFile } from 'node:process';
import { QuizStore } from './store.js';
import { GoogleGateway } from './google.js';
import { createQuizApp } from './app.js';
if (existsSync('.env')) loadEnvFile('.env');
const path = process.env.DATABASE_PATH ?? 'data/quiz.sqlite'; mkdirSync(dirname(path), { recursive: true });
const port = Number(process.env.PORT ?? 3001);
const google = new GoogleGateway({ clientId: process.env.GOOGLE_CLIENT_ID ?? '', clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '', redirectUri: process.env.GOOGLE_REDIRECT_URI ?? `http://localhost:${port}/api/auth/google/callback` });
const development = process.argv[1]?.endsWith('.ts');
const quiz = createQuizApp(new QuizStore(path), google, process.env.FRONTEND_ORIGIN ?? (development ? 'http://localhost:5173' : `http://localhost:${port}`));
quiz.http.listen(port, 'localhost', () => console.log(`課間後端：http://localhost:${port}；Google OAuth：${google.configured ? '已設定（仍需登入授權）' : '尚未設定，請參考 README'}`));
quiz.http.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? `本機 ${port} 埠已被占用，請依 README 更改 PORT／VITE_API_PORT 與 Redirect URI，不要停止不明程序。` : '本機伺服器無法啟動，請檢查埠號及執行環境。');
  process.exit(1);
});
process.on('SIGINT', () => { void quiz.close().then(() => process.exit(0)); });
process.on('SIGTERM', () => { void quiz.close().then(() => process.exit(0)); });
