# AGENTS.md — 跨裝置接續與跨組協調指南

更新日期：2026-11-28

定位：由目前 OpenSpec 產物衍生的**低優先級輔助指南**。本文件幫助代理定位工作、接續進度及整理跨組差異，不是額外需求基線或核准門檻。

## 1. 優先順序與使用邊界

本專案的需求與工作範圍依序參照：

1. 使用者最新明確指示及當前工作脈絡中已確認的對話。
2. 對應指示的有效 OpenSpec 產物：proposal、specs、design、tasks；規劃建議、未決事項與已核准內容須分開辨識。
3. 使用者提供的作業說明及範本，作為補充依據。
4. 本文件、共同需求基線及其他接續／協調摘要。

本文件與共同需求基線不能覆蓋對話或有效 OpenSpec 產物，不能以摘要中的舊內容阻止已明確授權的工作，也不能替未決設計作主。遇到落差先依可確認的上游內容修正摘要；若上游本身有影響需求的歧義，提出具體問題，不用本文件自行裁決。

本指南不改變工具本身的操作限制，也不宣稱另一小組已核准或採用目前需求。不額外要求重複許可、固定回覆模板、Issue 建立或特定人員核准；依使用者授權及當前原生工作流程執行。

功能迭代分支統一使用 `feature/<小寫英文用途，以連字號分隔>`，沿用既有命名方式，不混用 `codex/` 前綴。本次來源分支為 `feature/teacher-workspace-and-google-auth`；正式文件已歸檔至 `openspec/changes/archive/2026-11-28-refresh-teacher-workspace-and-google-auth/`。20/20 tasks、Sync 與 Archive 已完成，不重建同名 change 或要求再次 Apply。最新狀態以 Git／PR 及 [本次驗證紀錄](docs/workspace-verification.md) 為準。

## 2. 目前工作入口

目前工作狀態：`refresh-teacher-workspace-and-google-auth` 已完成實作與 Verify，使用者總體回報「目前驗證已完成」後已 **Sync**。20/20 tasks、all_done；43/43 測試與 lint／typecheck／build 通過，主規格及 change 嚴格驗證通過。實作包含老師單頁工作區、師生無側欄、學生無歷史介面、固定頂部快速跳轉、全試算表清單與明確預覽確認、Google 重連／切換／本機中斷、建立時間、新矩陣及分類答案表。V1～V11 為逐項人工回報，最後剩餘情境為使用者總體確認；不補造閒置時長或逐案例操作紀錄，證據限制見本次驗證索引。

已依授權執行一次性舊資料清理，遷移標記已寫入，後續新活動重啟保留經人工確認；不得刪除標記或再次清資料。來源 deltas 已同步主規格，現有 8 個能力／44 項需求／117 個情境；本次已歸檔；使用者已要求透過 PR 合併 main，實際合併狀態以 Git／PR 為準。該 PR 合併後回到 Explore，下一需求提出前不建立新分支；不要重做 Apply／Verify／Sync／Archive。歷史段落中的舊 Explore、倒數、搜尋前綴及升級保留舊活動等摘要不適用本次改版。

本次擴充 `simplify-quiz-flow-and-export-results` 已完成 21/21、經 [PR #2](https://github.com/ThorSheep/classroom-quiz-openspec/pull/2) 合併 main，並於 2026-11-28 歸檔至 [openspec/changes/archive/2026-11-28-simplify-quiz-flow-and-export-results](openspec/changes/archive/2026-11-28-simplify-quiz-flow-and-export-results/)。現行行為以 [主規格](openspec/specs/) 的 7 個能力／34 項需求／86 個情境為準；[驗收證據](docs/extension-verification.md) 保留本次人工與自動化來源。

原基線先同步主規格但未歸檔，仍為 32/33，僅 Demo／交付未完成；不要因新擴充已歸檔就將原基線標成完成。後段各次進度為歷史紀錄，以本段及最末接續狀態為準。

原基線 change 為 `add-local-guided-notes-quiz`，保留歷史來源：

- [proposal](openspec/changes/add-local-guided-notes-quiz/proposal.md)
- [specs](openspec/changes/add-local-guided-notes-quiz/specs/)
- [design](openspec/changes/add-local-guided-notes-quiz/design.md)
- [tasks](openspec/changes/add-local-guided-notes-quiz/tasks.md)
- [共同需求基線](共同需求基線.md)：方便另一組閱讀的衍生摘要。

原基線驗證時：6 個能力、24 項需求、53 個情境；程式與自動化測試已建立，設計 OQ 全數解決。前端 React／TypeScript／Vite，後端 Node.js／TypeScript／Express、Socket.IO、SQLite。23 項完整本機回歸測試及 lint／typecheck／build 通過，詳細證據見 docs/verification.md。Google Cloud、真實讀寫、移位、失敗重試及重啟恢復已由使用者人工回報成功；53 個 AC 已建立證據索引，尚缺 Demo／交付，不得宣稱全部驗收完成；最新進度以 CLI 與 tasks 為準。

Repository：[ThorSheep/classroom-quiz-openspec](https://github.com/ThorSheep/classroom-quiz-openspec)（私人）；前兩輪功能已合併 main，本輪使用 `feature/teacher-workspace-and-google-auth`，實際狀態以 Git／PR 為準。Node.js 需 24 或更新版本。啟動、Cloud 設定及命令見 README.md；不要沿用別台裝置的 bundled runtime 絕對路徑。

另一個 change `classroom-quiz-guided-notes` 不在這次工作依據內，不自動讀取、合併、修改或刪除它。若後續使用者另行指定，才切換工作目標。

## 3. 在不同裝置接續

1. 確認目前路徑是所需專案根目錄，檢查檔案與未提交修改；有 Git 時查看分支、工作樹及未合併工作，不覆蓋其他人的修改。Git 初始化、remote、分支及實際啟動命令以該裝置狀態為準。
2. 確認 CLI：`openspec --version`。原裝置使用 2.1.1 獨立版；新裝置不假設同一絕對安裝路徑或相同 Node 版本，依實際 CLI 的 `--help` 操作。
3. 執行 `openspec list --json`，再查指定 change 的狀態。若 change 已歸檔，從實際 archive 路徑與同步後 `openspec/specs/` 找到來源，不重建同名產物。
4. 讀取當前任務相關的 proposal、能力 spec、design 及 tasks；原生 skills 在 `.agents/skills/`。如果新裝置缺少 skills，使用當時版本的 `openspec init --help`／更新流程配置，不手刻原生技能或覆蓋現有產物。
5. 查明最後完成項目、實際驗證紀錄及設計確認內容；沒有紀錄就回報未確認，不把 task 勾選或 CLI 的「規劃完成」當作功能驗收成功。
6. 已獲得 Apply 且 OQ 全數解決，直接依未完成 tasks 接續，不要求重複輸入 Apply。使用者已完成 Google Cloud 與本機 OAuth 設定，後端重啟後仍需老師重新登入；不要讀出秘密或以 mock 代替線上驗收。

可用的唯讀／驗證命令：

```text
openspec --version
openspec list --json
openspec list --specs
openspec validate --specs --strict
```

若 CLI 版本或參數不同，查 `--help`，不要僅為符合本文件而降版或重新初始化。OpenSpec 驗證只檢查規劃產物，不代替 build、測試或線上 Google 整合。

## 4. 原生流程與變更同步

依需求使用目前安裝的原生 skills：

- `openspec-explore`：探索目標、範圍與歧義。
- `openspec-propose`：建立新 change 與 schema 產物。
- `openspec-update-change`：更新既有規劃並同步一致性。
- `openspec-apply-change`：依獲確認的設計與 tasks 實作。
- `openspec-archive-change`：完成驗證後歸檔。

讀取對應 SKILL.md 後操作；命令與產物路徑以實際 `status`／`instructions` 為準。不要手動把未確認事項填成已決議，也不要僅因四類文件存在就執行 Apply 或 Archive。

共同基線與本文件由正式產物衍生。更改功能時先處理上游產物，再同步受影響的協調摘要；只更新摘要不等於已變更 spec。更新這兩份輔助文件不應新增行為需求或改寫未相關的 change。

## 5. 接續時容易誤解的核心行為

以下僅為導覽，完整契約以能力 specs 與 AC 為準：

- `GNA`：老師 Google OAuth、非空名稱關鍵字搜尋後才列相符試算表、選表自動完整預覽；直接連網讀寫第一工作表，無檔案下載／重傳替代流程。動態解析，不寫死題數、表名或答案座標；不要求 `{{answer}}`。
- `QA`：新建／重載固定全題啟用、只由老師手動結束、零組也能開始；每場只一個搶答階段，結束再開題須新活動。
- `GP`：老師建組別編號，學生免登入選活動／未占用組別並取必填不可改組名，顯示「第 X 組-XXX」；一組一瀏覽器工作階段，開始後不能新加入；原瀏覽器可恢復既有身分與已提交狀態。
- `AS`：同題號全部子題必填並一次送出，每組每題號僅一次；空／缺題答案整筆拒絕，不占次數或順位。按權威接受順序，不判答案正確性。
- `QR`：老師即時看組別列／題號欄順位矩陣與獨立可收合完整答案清單；活動收件序號及每題順位並存，矩陣不提供點擊答案；學生開始前不取得題目，結束前不能取得他組作答狀況、本人順位或收件序號，結束後師生看相同完整結果；無有效答案標「無人作答」。
- `GNW`：結束自動回寫最快組全部答案到原區；無人作答不改表；逐題號確認成功、失敗可重試，順位及成功組別不變。

OQ-01～OQ-05 均已解決。格式契約為保留範本表頭、題號／子題與作答結構，Token 僅在後端記憶體，重啟後老師重新登入。來源移位唯一核對後重新定位，有成功答案時覆寫既有值，無人作答不寫入；不得引用先前待決版本。

## 6. 跨組協調方式

以共同需求基線及其來源需求 ID 傳達外部行為，對方仍由自己的正式工具流程產生產物。可不同的內部選型不列為功能衝突；影響選表、題組、倒數、可見性、順位、回寫或錯誤結果的差異要明列。

協調紀錄可附在當次交接說明中：來源 change／需求 ID、已確認行為、另一組差異、待對方確認事項及正式文件位置。沒有回覆不得寫成雙方共識，不補造代表或理由；協調摘要本身不授權代理傳送訊息。

## 7. 機敏資料與驗證紀錄

- 不將真實 `.env`、OAuth 秘密、Access／Refresh Token、密碼或私鑰放入文件、程式提交、截圖與對話；使用不含秘密的範例及設定位置說明。
- 新裝置自行配置授權及本機秘密，不把原裝置 Token／瀏覽器身分當成應隨 repository 搬移的檔案。
- 正式 Google 讀寫只能在 API 明確成功後回報成功。測試 fixture、mock 或本機保存不代表線上整合已完成。
- 每個 task 的驗證方式已寫在 tasks；記錄實際命令／人工操作、結果與未執行原因。未定義的測試命令如實說明，不虛構成功。
- 完成工作時簡短交接：修改範圍、來源需求／task、驗證結果、未決事項與下一步；只勾選已實際完成的 tasks。
- 歸檔後更新本文件第 2 節的來源路徑與狀態，保留可攜的相對連結，不固化某台裝置的絕對路徑。

補充（2026-11-24，GP-05／AC-GP-11～13）：原活動結束後，學生可選「加入其他活動」，在準備中的新活動重新選組取名；未結束前禁止切換，同一活動禁止改組改名。歷史答案、順位及回寫紀錄保留，原參與者仍可查看舊結果。新增人工驗收仍以 tasks 4.5 為準。

目前 CLI 已找到本機安裝，可依實際安裝位置執行 OpenSpec 2.1.1，不需重新初始化；主要 change 嚴格驗證已重跑通過，32/33 tasks 完成。以最新 CLI 與 docs/verification.md 為準。

最新驗收彙整：docs/verification.md 已逐一索引 53 個 AC 的測試／使用者人工回報與限制；23 項完整測試通過，主要 change 嚴格驗證通過。32/33 tasks 完成，目前僅 8.4 Demo 與作業交付檢核未完成；未歸檔、未宣稱已完成繳交。Demo 與歸檔依使用者指示暫緩，先保存已驗證版本，再於獨立分支探索擴充。

本次擴充補充：老師建立後可複製只含活動 ID 的學生本機連結；學生選組、必填取名後按加入，URL 不覆蓋 session。結束後僅擁有且已授權老師可匯出所選單一活動 CSV，逐子題一列、每題順位排序、未作答置後，無收件序號欄；檔名 `搶答結果_活動名稱_活動ID_YYYYMMDD-HHmmss.csv` 使用 Asia/Taipei 匯出時間。規則版本 2，舊 ENDED 範圍保持、舊序號標「未記錄」，舊 PREPARING 改建新活動，舊 RUNNING 須先以舊版結束。

上列 23 項／53 AC／32/33 為原基線歷史記錄，不代表擴充驗收。新的證據以 docs/extension-verification.md 與 CLI 為準。原基線主 specs 尚未同步，未來先處理原基線 sync，再處理本次 deltas；Demo、交付與歸檔仍暫緩。

本次 Apply 接續狀態（2026-11-27）：功能提交 `8dada10` 已推送擴充分支；31 項自動測試、lint／typecheck／build／本 change strict validate 通過。13/21 tasks 完成；其餘 UI／實際下載／Google 複驗待執行。Windows computer-use 受存取權限阻擋，未取得畫面。先按 docs/extension-verification.md 的 M1～M8 驗收，不需重做 Cloud 設定或重問 Apply。

最新人工回報（2026-11-27）：搜尋試算表 → 自動預覽 → 建立活動 → 複製學生連結正常；尚非學生加入／題目隔離或完整 1.6 驗收。進度維持 13/21，下一段驗證兩獨立學生連結加入、準備重整無題目、開始後全題可見。

最新接續：使用者確認「連結加入與開始前題目隔離正常」；搭配既有 API／同步／恢復測試完成 2.2、2.3，進度 **15/21**。下一段人工驗證跨題提交的收件序號／每題順位、矩陣、完整答案清單與搶答中學生隔離；以本段取代前段 13/21 的接續進度。

最新人工回報：兩種編號、矩陣及完整答案清單正常。進度仍 15/21；3.2 的鍵盤、切換活動、多行與舊資料「未記錄」畫面尚待補驗。下一步補清單操作後驗證手動結束、Google 回寫與單活動 CSV。

最新接續：使用者確認答案清單補驗正常，3.2 已完成，進度 **16/21**，取代前段 15/21。剩餘 1.4、1.6、4.4、6.1、6.2；下一步人工驗證手動結束、師生結果一致、最快組線上回寫／無人作答保留及單一活動 CSV。

最新人工回報：手動結束、師生結果、最快組線上回寫／無人作答保留及單活動 CSV 正常。進度維持 16/21；剩餘補驗為建立／重載全題無倒數、來源切換／失敗預覽、題組必填且一次送出，以及本次移位／失敗重試／重啟 CSV。不要把原版本歷史回報擴張成上述本次複驗完成。

最新接續：使用者確認全題重載、預覽來源切換及失敗處理正常，1.4、1.6 已完成，進度 **18/21**，取代前段 16/21。剩餘 4.4、6.1、6.2；下一段題組全部必填且一次送出，之後真實移位／失敗重試／重啟後 CSV。

最新接續：使用者確認題組必填、完整一次送出及重整／同瀏覽器新分頁鎖定正常；本次分段師生流程已完成 6.1，進度 **19/21**，取代前段 18/21。僅剩 4.4、6.2；下一步本次真實來源移位／失敗重試與重啟後重新登入、CSV 一致性。Demo／歸檔仍暫緩。

最新人工回報：活動中來源移位後線上回寫與 CSV 正常。仍為 **19/21**，只剩 4.4／6.2 的回寫失敗時匯出、修復重試與重啟重新登入後結果／CSV。下一段先驗證失敗與重試；不必重做已完成的移位正常路徑。

最新接續：使用者確認回寫失敗、修復重試與 CSV 正常；19/21 不變，4.4／6.2 僅剩本次程序重啟重新授權後資料與 CSV 一致性。重啟時僅處理本專案擁有的程序，不停止不明埠號程序；保留資料庫及學生瀏覽器身分。

最新最終接續狀態：使用者確認「重啟恢復與 CSV 正常」，4.4、6.2 完成，本次擴充 **21/21 tasks、all_done**，取代前段所有未完成進度。程式自動檢查與分段真實人工驗收均有 docs/extension-verification.md 證據；本次實作及驗收完成，功能／文件同步擴充分支。Demo／交付、main 合併及歸檔尚未執行；依原指示暫緩 Demo／歸檔，未來先解決原主規格同步依賴，不重問或重做已完成驗收。

最新歸檔接續（2026-11-28）：本次擴充已歸檔、主規格已完成依序同步，先前缺少主規格的阻擋已解除。現在從 main 回到 Explore，下一需求確定後才建立新分支與 change；原基線 Demo／交付仍未完成，classroom-quiz-guided-notes 未動。
