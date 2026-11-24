# 課間｜課堂搶答系統（OpenSpec）

單機多瀏覽器模擬老師與學生組別，透過 Google OAuth 選取雲端 Guided Notes，搶答結束後自動將最快組別的答案寫回原線上作答區。

- 前端：React、TypeScript、Vite。
- 後端：Node.js、TypeScript、Express、Socket.IO。
- 儲存：Node.js `node:sqlite`，活動、組別、已送出答案及回寫紀錄跨程序重啟保存；未送出草稿不保存。
- Repository：[ThorSheep/classroom-quiz-openspec](https://github.com/ThorSheep/classroom-quiz-openspec)（私人）。
- 需求與進度：[OpenSpec change](openspec/changes/add-local-guided-notes-quiz/)、[驗證紀錄](docs/verification.md)。

## 執行環境

使用 **Node.js 24 或更新版本**與 npm；先執行 `node --version`。Node 18 無法執行本專案的 SQLite 與新版 Vite。新裝置從 [Node.js 官方網站](https://nodejs.org/en/download)安裝符合版本，不使用其他裝置的絕對路徑。

```powershell
npm ci
npm run dev
```

開發前端為 [localhost:5173](http://localhost:5173)，後端為 localhost:3001；僅綁定本機。先完成下方 Google 設定才能讀寫真實試算表。未設定時仍能開啟首頁與學生入口，不會提供假雲端題目或測試登入。

編譯後本機執行：

```powershell
npm run build
npm start
```

前端與 API 在 [localhost:3001](http://localhost:3001) 同源執行。若 `.env` 有 `FRONTEND_ORIGIN=http://localhost:5173`，改為 `http://localhost:3001` 再重啟；未設定時程式會依開發／編譯後入口選擇預設來源。

## 第一次設定 Google OAuth

這些設定在你們自己的 Google Cloud 與本機完成；**不要將 Client Secret、Token 或真實 `.env` 貼到對話或提交 GitHub**。

1. 開啟 [Google Cloud Console](https://console.cloud.google.com/)，建立或選取本專案的 Cloud project。
2. 在「API 和服務 → 程式庫」啟用 **Google Drive API** 與 **Google Sheets API**。
3. 在「Google Auth Platform」設定 Branding（應用程式名稱、支援及聯絡資訊）；Audience 若採 External，先保留 Testing，將會實測的老師 Google 帳號加入 Test users。介面名稱可能依帳號語言不同。
4. 在 Data Access 加入本程式需要的權限：`openid`、`email`、`https://www.googleapis.com/auth/drive.metadata.readonly`、`https://www.googleapis.com/auth/spreadsheets`。前者識別老師，Drive 權限列出試算表 metadata，Sheets 權限直接讀寫試算表。授權畫面以 Google 實際顯示為準。
5. 在 Clients 建立 OAuth client，類型選 **Web application**；Authorized redirect URIs 加入以下**完整相同**的 URI：

   ```text
   http://localhost:3001/api/auth/google/callback
   ```

6. 在本機專案根目錄複製設定範例：

   ```powershell
   Copy-Item .env.example .env
   ```

   用自己的編輯器填入 `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`；保留上述 `GOOGLE_REDIRECT_URI`。開發使用 `FRONTEND_ORIGIN=http://localhost:5173`。`.env`、資料庫及 Token 檔均已忽略；程式本身不會把 Google Token 寫入資料庫。

7. 重啟程式，使用一般瀏覽器進入老師控制台，按「使用 Google 帳號登入」，以 Test users 內的老師帳號登入並完成 Google 同意畫面。
8. 老師按「取得清單」、選取試算表並按「讀取第一工作表」。第一次測試請使用你們自行複製、確實可編輯的範本副本；不要以原範本作為破壞性測試資料。

OAuth state 由後端驗證，Token 僅保存在後端記憶體；重新啟動後需重新登入，但活動／已提交答案仍保留。未授權或寫入失敗會顯示失敗，需重新登入後重試，不會把本機保存誤報成 Google 寫入成功。

官方參考：[Web Server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)、[Drive 權限](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)、[Sheets 權限](https://developers.google.com/workspace/sheets/api/scopes)。這是本機課程專案設定說明，不代表已完成公開應用程式驗證。

## 範本與活動操作

系統直接讀寫 Google Sheets，不支援以 XLSX／CSV 檔案取代正式流程。固定用第一工作表；保留「題號／題目／作答」表頭。題號為正整數；題組以題號的垂直合併範圍及 `（1）`、`（2）` 等子題標記辨識，答案在標記右側；單題使用對應的合併作答區。不要求 `{{answer}}`。題數、題目與整體列欄位置可改，無法唯一辨識時拒絕開始。完整契約見 [design D-05](openspec/changes/add-local-guided-notes-quiz/design.md)。

1. 老師選取一個或多個完整題號，設定活動名稱、組數與可選共用倒數，建立活動。
2. 學生使用不同瀏覽器或獨立無痕工作階段，選擇本機準備中的活動、未占用組別，填寫必填組名；顯示「第 X 組-XXX」，加入後不可改名／改組。同一瀏覽器的一般分頁會共用身分。
3. 老師可在零組或部分組加入時開始；開始後不能新加入。全部開放題號共用一個倒數，無倒數時手動結束。開始後題目快照凍結。
4. 同題號全部子題必填並一起送出，每組每題號只成功一次，不判正誤。老師即時查看各組答案與順位；學生在結束前只能看自己的答案與已送出狀態，不能取得比較順位。
5. 倒數歸零或老師手動結束後，師生可查看同一份完整結果。各題順位 1 的答案自動回寫，已有作答值直接覆寫；無人作答不改原內容。來源移位會重新辨識並唯一核對原題，歧義不猜寫。
6. 老師逐題號查看回寫狀態，失敗可重試；重試不改答案或順位。只有 Google API 確認所有子題成功才顯示整題成功。結束後不能再開新一批題目，需新建活動。

重新整理或同瀏覽器重開會恢復已提交狀態；清除 cookie／瀏覽器資料或關閉所有無痕工作階段會失去身分識別。已占用組別不會因短暫斷線被其他人搶走。

## 驗證命令與界線

```powershell
npm run lint
npm run typecheck
npm test
npm run build
openspec validate add-local-guided-notes-quiz --strict
```

`tests/fixtures.ts` 與測試注入的 GoogleAccess 只用於明確標示的本機測試，正式程式沒有 mock 開關、假老師登入或固定題庫。測試可驗證動態定位、SQLite 恢復、截止、重送、角色隔離及重試；**不能證明 Google 線上讀寫已完成**。實際線上測試與人工驗收尚待 Cloud 設定後執行，詳見驗證紀錄。

本機資料在 `data/quiz.sqlite`（或 `DATABASE_PATH`）；不要在程序執行時搬移資料庫，不把包含身分資訊的資料庫提交 GitHub。換裝置接續開發只需 repository、Node 24、npm ci 及裝置自己的 `.env`，不複製 Google Token。

## 常見問題

- `redirect_uri_mismatch`：檢查 Google Cloud 登錄 URI、`.env` 與後端埠號，必須完全一致。
- 找不到試算表：確認老師使用正確帳號且能直接開啟該檔；清單與內容讀取是獨立 API 操作。
- 格式辨識失敗：確認第一工作表表頭、題號合併範圍、子題標記與答案區，不以固定儲存格手動對應。
- 403／權限不足：授權可讀不代表有編輯權限；以可編輯測試副本重試。
- 未完成雲端設定：首頁可預覽，但建立真實活動需要完成 Google OAuth；不會自動切換為離線假資料。
- 埠號已被占用：例如改 `PORT=3101`、`VITE_API_PORT=3101`，並同步修改 `.env` 及 Google Cloud 的 Redirect URI 為 `http://localhost:3101/api/auth/google/callback`。若用編譯後本機模式，也將 `FRONTEND_ORIGIN` 改為 `http://localhost:3101`；開發前端仍使用 5173。不要停止其他不明程式。

學生原活動結束後，可按「加入其他活動」選擇準備中的下一場並重新選組取名；未結束前不能切換。活動紀錄保留舊結果，同一活動內仍不能改組或改名。
