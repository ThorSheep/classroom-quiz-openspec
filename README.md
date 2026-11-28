# 課堂搶答｜Guided Notes（OpenSpec）

單機多瀏覽器模擬老師與學生組別，透過 Google OAuth 選取雲端 Guided Notes，搶答結束後自動將最快組別的答案寫回原線上作答區。

- 前端：React、TypeScript、Vite。
- 後端：Node.js、TypeScript、Express、Socket.IO。
- 儲存：Node.js `node:sqlite`，活動、組別、已送出答案及回寫紀錄跨程序重啟保存；未送出草稿不保存。
- Repository：[ThorSheep/classroom-quiz-openspec](https://github.com/ThorSheep/classroom-quiz-openspec)（私人）。
- 本次來源：[refresh-teacher-workspace-and-google-auth](openspec/changes/archive/2026-11-28-refresh-teacher-workspace-and-google-auth/)、[驗收紀錄](docs/workspace-verification.md)。分支 `feature/teacher-workspace-and-google-auth`。

本次 43 項自動測試及 lint／typecheck／build 通過；使用者逐項回報主要流程後總體確認驗證完成，20/20 tasks、主規格已 Sync，已完成 Archive，正依使用者指示透過 PR 合併 main（合併狀態以 Git／PR 為準）。逐項與總體回報的證據限制見本次驗收紀錄，不補造閒置時長或操作細節。上一輪已驗證歸檔版本與 31 項測試見 [歷史驗收](docs/extension-verification.md)。原基線 Demo／交付仍未完成。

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
8. 老師連線後會載入全部有權存取的試算表（含分享檔），可用名稱包含關鍵字篩選；按每列右側「預覽題目」後顯示完整題號及子題，再填活動名稱／組數並按「確認題目並建立活動」。第一次測試請使用你們自行複製、確實可編輯的範本副本；不要以原範本作為破壞性測試資料。

OAuth state 由後端驗證，Token 僅保存在後端記憶體；重新啟動後需重新登入，但活動／已提交答案仍保留。未授權或寫入失敗會顯示失敗，需重新登入後重試，不會把本機保存誤報成 Google 寫入成功。

官方參考：[Web Server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)、[Drive 權限](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)、[Sheets 權限](https://developers.google.com/workspace/sheets/api/scopes)。這是本機課程專案設定說明，不代表已完成公開應用程式驗證。

## 範本與活動操作

系統直接讀寫 Google Sheets，不支援以 XLSX／CSV 檔案取代正式流程。固定用第一工作表；保留「題號／題目／作答」表頭。題號為正整數；題組以題號的垂直合併範圍及 `（1）`、`（2）` 等子題標記辨識，答案在標記右側；單題使用對應的合併作答區。不要求 `{{answer}}`。題數、題目與整體列欄位置可改，無法唯一辨識時拒絕開始。完整契約見 [design D-05](openspec/changes/add-local-guided-notes-quiz/design.md)。

1. 老師連線後載入全部可存取 Sheets，含自己擁有與他人分享檔。以可捲動列表顯示（桌面約四筆），搜尋採名稱包含、不分大小寫，不限字首；清空回全部清單。按每筆「預覽題目」才讀取第一工作表；讀取失敗不能確認建立。前後端以 session、連線版本及 previewId 避免延遲回應或切換帳號建立錯表。
2. 確認全部題目後設定活動名稱與組數建立。固定啟用所有完整題號，沒有部分選題或倒數。準備期間重新載入亦使用全部題目，開始後快照凍結。
3. 老師可複製活動專屬學生連結，學生用不同瀏覽器／獨立無痕身分開啟，直接選組並填寫必填組名，再按加入；也可由學生端活動清單加入。連結限同一台電腦，不包含憑證，也不會自動加入或覆蓋既有身分。顯示「第 X 組-XXX」，加入後不可改名／改組。
4. 學生在準備階段只看到等待狀態，後端不傳送題目。老師即使零組加入也能開始，開始後不可新加入；原學生才取得全部作答表單。同題號所有子題必填且一起送出，每組每題號只能成功一次，不判正誤。
5. 老師查看「組別、參與狀態、提交總數、各題」矩陣，題組有效整題算一次；每格標「搶答成功／已受理」及全場收件序號，未答顯示「尚未作答」，格子不點開答案。可收合完整答案表有「全部收件／依題目」分類，以及全場收件序號、題號、本題搶答順位、組別、子題與答案五欄；篩選不重編，完整多行文字可讀。成功組仍依每題順位 1，CSV 仍按每題順位。
6. 只有老師手動結束搶答，不因時間經過或重啟而自動結束。結束後原參與學生與老師可看相同完整矩陣與答案清單，整題無答案標「無人作答」。學生在結束前不能取得他組資料、本人順位或收件序號。
7. 結束自動回寫各題最快組全部答案至原線上作答區，已有值亦覆寫；無人作答不改原內容。來源移位重新辨識並唯一核對，歧義不猜寫。老師逐題查看成功／失敗並重試失敗題；重試不更動答案、成功組別或兩種編號。只有 Google API 確認全部子題成功才宣告整題成功。
8. 結束後老師可在活動紀錄選擇**單一活動**，按「匯出此活動 CSV」。下載中／錯誤會提示；學生、非擁有老師、未授權老師、未結束活動均不可下載。結束後不能再開新一批題目，需建立新活動。

### 結果 CSV

CSV 是額外的結果報表，**不取代 Guided Notes 直接線上讀寫**。下載使用已保存的快照／結果，不查詢 Google Sheets，因此回寫失敗仍可匯出。UTF-8 BOM、CRLF，每子題一列，單題子題欄空白；固定前三欄 `題號,子題,題目`，接著 `第1順位組別,第1順位答案,...`，最後 `未作答組別1,未作答狀態1,...`。各題依自己的順位排列，不依活動收件序號，沒有收件序號欄。

同一檔案以全活動最多有效作答組數與最多未作答組數配置成對欄位；不足欄補空字串，未作答（包含未加入的組別）放在後段且不配順位。組別使用「第X組-組名」，未命名僅顯示「第X組」。逗號、引號與換行以標準 CSV 引號跳脫；公式起始 `= + - @`、Tab、CR（含前置空白）在 CSV 加單引號作純文字，SQLite 與 Google 原答案不受此處理影響。

固定檔名：`搶答結果_活動名稱_活動ID_YYYYMMDD-HHmmss.csv`；使用完整活動 ID 與 **Asia/Taipei 匯出時間**。名稱中的 `\ / : * ? " < > |` 及控制字元換成底線，去除尾端空白／句點。每次下載只包含所選活動。

### 本次一次性升級清理與回退

使用者已確認本次可刪除舊活動不保留。本次升級僅在首次啟動新版時，以 SQLite 單一交易清除舊活動、組別、已提交答案、回寫 jobs，解除學生的活動／組別綁定；保留 Cookie 識別、老師 owner 與 `.env`／OAuth 設定，不修改 Google Sheets、不刪 data 目錄或先前備份，也不另外產生舊活動備份。先完成 fixture，再停止本專案舊程序、部署新版；不要讓兩個版本同時操作同一資料庫。

`schema_migrations` 的 `teacher-workspace-v1` 與清理同交易提交；故障會回滾，成功後重啟不再清理。新活動保存後端建立時間及既有全部紀錄，舊學生需重新加入。不能手動刪遷移標記或整個資料庫來排錯，否則會再次觸發清理。舊活動連結會顯示找不到。

本次刪除不可承諾復原。回退前先停止新版並另行保留升級後的新資料，再評估相容性；舊版不得直接操作新版資料，不以復原程式宣稱能還原已刪活動。

### 單頁工作區與 Google 連線

兩端都沒有側欄；學生不顯示活動紀錄或老師導覽，只保留加入活動、目前活動與結束結果。原參與者舊結果授權不因移除入口被取消。老師頂部四個按鈕固定在視窗頂端，分別同頁跳到目前活動、選擇教材、歷史活動、老師設定，不清除表單／草稿。歷史列出原帳號全部階段活動，名稱後顯示建立時的台灣時間，例如 `計算機概論（2026/11/27 下午3:57:30）`；建立時間不改活動原名，也不取代 CSV 的匯出時間。

老師設定提供「重新授權 Google」、「切換 Google 帳號」、「登出／中斷 Google 連線」。一般 Token 到期且有有效 refresh token 時由 Google library 更新；更新不可用或失效才提示重新授權。重新授權必須原帳號，搶答中亦可操作；切換或中斷前須先結束該帳號所有 RUNNING 活動，後端會再次檢查 OAuth callback 時的階段。取消或失敗保留原活動與仍可用連線。

中斷只清除這個瀏覽器的本機登入／記憶體憑證，不撤銷 Google 端授權、不登出 Google 網站、不刪活動。其他帳號無權查看／控制／匯出原帳號資料；切回原帳號恢復其全部新資料。Token 不存 SQLite，程序重啟後老師需重新授權。已送出的 Google 寫入按真實結果記錄，未確認者保留失敗／可重試，不因換帳號假裝回滾或成功。

目前可確認舊實作在重新登入不回傳 refresh token 時會以新憑證覆蓋記憶體狀態，且沒有專屬恢復入口；本次保留同帳號可用 refresh token、明確重授權並處理 invalid_grant。真實閒置失效的確切原因尚待實測，不能僅憑 fixture 宣稱已重現使用者的閒置問題。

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
