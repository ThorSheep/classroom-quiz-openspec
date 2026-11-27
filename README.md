# 課間｜課堂搶答系統（OpenSpec）

單機多瀏覽器模擬老師與學生組別，透過 Google OAuth 選取雲端 Guided Notes，搶答結束後自動將最快組別的答案寫回原線上作答區。

- 前端：React、TypeScript、Vite。
- 後端：Node.js、TypeScript、Express、Socket.IO。
- 儲存：Node.js `node:sqlite`，活動、組別、已送出答案及回寫紀錄跨程序重啟保存；未送出草稿不保存。
- Repository：[ThorSheep/classroom-quiz-openspec](https://github.com/ThorSheep/classroom-quiz-openspec)（私人）。
- 需求與進度：[本次擴充 change](openspec/changes/archive/2026-11-28-simplify-quiz-flow-and-export-results/)、[擴充驗證紀錄](docs/extension-verification.md)。原版本與歷史驗收保留於 [原 change](openspec/changes/add-local-guided-notes-quiz/) 及 [原驗證紀錄](docs/verification.md)。

本次擴充已完成 OpenSpec 21/21 tasks；31 項自動測試與使用者分段瀏覽器／真實 Google 驗收均有紀錄。功能已透過 PR #2 合併 `main`，本次 change 已歸檔，現行需求見 [主規格](openspec/specs/)。原基線 Demo／交付仍未完成，下一次迭代回到 Explore。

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
8. 老師輸入試算表名稱關鍵字並按「搜尋」，選取結果後自動讀取第一工作表並預覽全部題號、題目與子題。第一次測試請使用你們自行複製、確實可編輯的範本副本；不要以原範本作為破壞性測試資料。

OAuth state 由後端驗證，Token 僅保存在後端記憶體；重新啟動後需重新登入，但活動／已提交答案仍保留。未授權或寫入失敗會顯示失敗，需重新登入後重試，不會把本機保存誤報成 Google 寫入成功。

官方參考：[Web Server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)、[Drive 權限](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)、[Sheets 權限](https://developers.google.com/workspace/sheets/api/scopes)。這是本機課程專案設定說明，不代表已完成公開應用程式驗證。

## 範本與活動操作

系統直接讀寫 Google Sheets，不支援以 XLSX／CSV 檔案取代正式流程。固定用第一工作表；保留「題號／題目／作答」表頭。題號為正整數；題組以題號的垂直合併範圍及 `（1）`、`（2）` 等子題標記辨識，答案在標記右側；單題使用對應的合併作答區。不要求 `{{answer}}`。題數、題目與整體列欄位置可改，無法唯一辨識時拒絕開始。完整契約見 [design D-05](openspec/changes/add-local-guided-notes-quiz/design.md)。

1. 老師輸入非空試算表名稱關鍵字搜尋，再選表自動預覽。搜尋採 Google Drive `name contains` 的名稱詞前綴語意，不是任意子字串全文搜尋；未搜尋、空白或清空時不查詢 Drive、不列出全部私人表單。新搜尋清空舊預覽，讀取失敗不能建立；前後端以請求版本及 previewId 防止 A／B 回應亂序建立錯表。
2. 確認全部題目後設定活動名稱與組數建立。固定啟用所有完整題號，沒有部分選題或倒數。準備期間重新載入亦使用全部題目，開始後快照凍結。
3. 老師可複製活動專屬學生連結，學生用不同瀏覽器／獨立無痕身分開啟，直接選組並填寫必填組名，再按加入；也可由學生端活動清單加入。連結限同一台電腦，不包含憑證，也不會自動加入或覆蓋既有身分。顯示「第 X 組-XXX」，加入後不可改名／改組。
4. 學生在準備階段只看到等待狀態，後端不傳送題目。老師即使零組加入也能開始，開始後不可新加入；原學生才取得全部作答表單。同題號所有子題必填且一起送出，每組每題號只能成功一次，不判正誤。
5. 老師即時查看「每列一組、每欄一題號」矩陣；格內只有每題順位或「未作答」，不提供點擊答案入口。獨立的「完整答案清單」可用滑鼠或鍵盤展開／收合，依活動收件序號列出每筆組別、題號、兩種編號與完整子題及答案，保留多行文字。收件序號跨題遞增，每題順位獨立從 1 開始，成功組別仍取每題順位 1。
6. 只有老師手動結束搶答，不因時間經過或重啟而自動結束。結束後原參與學生與老師可看相同完整矩陣與答案清單，整題無答案標「無人作答」。學生在結束前不能取得他組資料、本人順位或收件序號。
7. 結束自動回寫各題最快組全部答案至原線上作答區，已有值亦覆寫；無人作答不改原內容。來源移位重新辨識並唯一核對，歧義不猜寫。老師逐題查看成功／失敗並重試失敗題；重試不更動答案、成功組別或兩種編號。只有 Google API 確認全部子題成功才宣告整題成功。
8. 結束後老師可在活動紀錄選擇**單一活動**，按「匯出此活動 CSV」。下載中／錯誤會提示；學生、非擁有老師、未授權老師、未結束活動均不可下載。結束後不能再開新一批題目，需建立新活動。

### 結果 CSV

CSV 是額外的結果報表，**不取代 Guided Notes 直接線上讀寫**。下載使用已保存的快照／結果，不查詢 Google Sheets，因此回寫失敗仍可匯出。UTF-8 BOM、CRLF，每子題一列，單題子題欄空白；固定前三欄 `題號,子題,題目`，接著 `第1順位組別,第1順位答案,...`，最後 `未作答組別1,未作答狀態1,...`。各題依自己的順位排列，不依活動收件序號，沒有收件序號欄。

同一檔案以全活動最多有效作答組數與最多未作答組數配置成對欄位；不足欄補空字串，未作答（包含未加入的組別）放在後段且不配順位。組別使用「第X組-組名」，未命名僅顯示「第X組」。逗號、引號與換行以標準 CSV 引號跳脫；公式起始 `= + - @`、Tab、CR（含前置空白）在 CSV 加單引號作純文字，SQLite 與 Google 原答案不受此處理影響。

固定檔名：`搶答結果_活動名稱_活動ID_YYYYMMDD-HHmmss.csv`；使用完整活動 ID 與 **Asia/Taipei 匯出時間**。名稱中的 `\ / : * ? " < > |` 及控制字元換成底線，去除尾端空白／句點。每次下載只包含所選活動。

### 舊資料升級與回退

升級前以舊版本由老師手動結束所有進行中活動，再停止程序並備份 SQLite；若備份時仍有程序使用資料庫，使用 SQLite backup API，不可只複製主檔而漏掉 WAL。備份存放於忽略追蹤的 `data/backups/`，不要提交。啟動新版會先檢查舊 RUNNING，存在時在任何 schema／jobs 更新前中止並提示回到舊版結束，不清空資料庫或自動改階段。

新活動使用 rulesVersion 2。舊 ENDED 保留原題目範圍、快照、答案、順位與回寫紀錄；舊 PREPARING 可查看但不可開始／重載／加入，需建立新活動。舊答案沒有跨題收件序號時顯示「未記錄」，不以題號或順位補造。新版 RUNNING 重啟仍等待老師手動結束，老師需重新 Google 授權。

回退前停止新版並另外保存新版資料庫，再還原升級前備份與對應舊版程式；不要讓舊版直接操作新規則未結束活動。還原備份會回到備份時點，新版之後的紀錄應留在另一份備份，不能假設會自動合併。

重新整理或同瀏覽器重開會恢復已提交狀態；清除 cookie／瀏覽器資料或關閉所有無痕工作階段會失去身分識別。已占用組別不會因短暫斷線被其他人搶走。

## 驗證命令與界線

```powershell
npm run lint
npm run typecheck
npm test
npm run build
openspec validate --specs --strict
```

`tests/fixtures.ts` 與測試注入的 GoogleAccess 只用於明確標示的本機測試，正式程式沒有 mock 開關、假老師登入或固定題庫。測試可驗證動態定位、SQLite 恢復、手動結束、重送、角色隔離及重試；**不能證明 Google 線上讀寫已完成**。原版本真實線上驗收已由使用者回報；本次擴充的實際瀏覽器與 Google 複驗另列於擴充驗證紀錄，不沿用舊回報宣稱新功能已驗收。

本機資料在 `data/quiz.sqlite`（或 `DATABASE_PATH`）；不要在程序執行時搬移資料庫，不把包含身分資訊的資料庫提交 GitHub。換裝置接續開發只需 repository、Node 24、npm ci 及裝置自己的 `.env`，不複製 Google Token。

## 常見問題

- `redirect_uri_mismatch`：檢查 Google Cloud 登錄 URI、`.env` 與後端埠號，必須完全一致。
- 找不到試算表：確認老師使用正確帳號且能直接開啟該檔；清單與內容讀取是獨立 API 操作。
- 格式辨識失敗：確認第一工作表表頭、題號合併範圍、子題標記與答案區，不以固定儲存格手動對應。
- 403／權限不足：授權可讀不代表有編輯權限；以可編輯測試副本重試。
- 未完成雲端設定：首頁可預覽，但建立真實活動需要完成 Google OAuth；不會自動切換為離線假資料。
- 埠號已被占用：例如改 `PORT=3101`、`VITE_API_PORT=3101`，並同步修改 `.env` 及 Google Cloud 的 Redirect URI 為 `http://localhost:3101/api/auth/google/callback`。若用編譯後本機模式，也將 `FRONTEND_ORIGIN` 改為 `http://localhost:3101`；開發前端仍使用 5173。不要停止其他不明程式。

學生原活動結束後，可按「加入其他活動」選擇準備中的下一場並重新選組取名；未結束前不能切換。活動紀錄保留舊結果，同一活動內仍不能改組或改名。
