# 擴充驗證紀錄

日期：2026-11-27。來源 change：`simplify-quiz-flow-and-export-results`；分支：`feature/quiz-extensions`。

本文件只記錄本次擴充。原版本 53 AC 與使用者回報保留於 [verification.md](verification.md)，不把舊回報當成新功能驗收。程式已建立；完整自動測試 31/31 通過。實際瀏覽器及真實 Google 複驗正分段進行，尚未全數完成；對應 tasks 僅在完整驗證條件滿足後勾選。

## 已執行檢查

- Node.js 24.22.3；`npm test`：31 項通過（原回歸調整為新契約＋8 項擴充測試）。
- `npm run lint`、`npm run typecheck`：通過。最終 build、strict validate 與 Git 檢查結果見下方最終檢查。
- 沙箱內 HTTP／Socket.IO 曾因 EACCES 失敗，已在獲准沙箱外重跑並通過；非功能失敗。
- 本機舊資料升級前檢查：10 場均 ENDED，沒有舊 RUNNING；以 SQLite backup API 保存於忽略追蹤的 `data/backups/`，未清空資料庫、未提交備份。
- computer-use 已列出指定學生 Firefox 視窗；初次顯示 minimized，依流程 activate／重新取 window 後仍回傳 `GetCursorPos failed: 存取被拒。 (0x80070005)`。停止 UI 操作，未取得可用畫面，也未操作 Google 登入對話框。

## 自動測試索引

|代號|檔案與涵蓋範圍|
|---|---|
|E1|tests/extensions.test.ts「活動收件序號跨題遞增」：跨題／每題分開、無效不占號、學生無編號、重試不重編。|
|E2|同檔「SQLite 新版 RUNNING 重啟」：新活動不逾時、序號接續、重啟 CSV 相同、舊範圍／未記錄、舊準備禁止。|
|E3|同檔「舊 RUNNING」：升級前拒絕、不改階段／payload／schema／WRITING，舊 ENDED migration。|
|E4|同檔「CSV 固定欄數」：獨立解析器、單題／多子題、各題順位不同、未加入／無人作答、矩形欄位、BOM／CRLF／多行／逗號／引號、公式／空白／Tab／CR 前綴，原資料不變。|
|E5|同檔「CSV 固定檔名」：固定日期、Asia/Taipei 跨日、完整 ID、安全名稱。|
|E6|同檔「Drive 名稱搜尋」：空白不請求、反斜線／引號、MIME／trashed、分頁。此為 transport fixture，非 Google 實測。|
|E7|同檔「HTTP」：A/B 回應亂序與 previewId/session/source 綁定、全題、拒絕舊參數、連結資訊與階段、跨活動限制、並行編號、題庫投影、CSV 權限／單活動／回寫失敗仍匯出且不讀 Google。|
|E8|同檔「Socket 準備通知與重連」：準備通知僅 ID、重新讀取／重連無題庫、開始後全題、無定位座標。|
|S|tests/store.test.ts：必填、只送一次、占組、手動結束／零組／重載／凍結、歷史權限、SQLite 恢復／工作重試。|
|A|tests/api.test.ts：Socket 不通知他組送出、HTTP 併發去重／每題排名、結束自動回寫／重試、新活動通知／歷史結果。|
|G/P|tests/google.test.ts、parser.test.ts：動態範本／重新定位／RAW 覆寫／API 確認及失敗；皆 fixture，不代表線上已驗收。|

## 待執行人工步驟

M1：老師重新 Google 授權；初始不列私人表單，空白不搜尋。輸入有／無結果關鍵字；確認符合 Drive 名稱詞前綴搜尋及清空結果。

M2：選單題／題組混合來源，自動顯示所有題號、子題文字；快速 A→B 或重搜，確認無舊預覽殘留。失敗不能建立。建立／重載均全題、沒有倒數或部分選題。

M3：老師複製學生連結，在兩個獨立學生瀏覽器開啟；各自選組取名並按加入。驗證缺 ID、錯 ID、已開始、老師身分、同活動恢復、另一未結束活動與原活動結束後加入新活動。

M4：兩學生準備時重新整理／多分頁／重連，只有等待；開始後出現所有題目。題組缺一格拒絕、完整一次送出。學生 RUNNING 不見任何他組狀態／兩種編號。

M5：依序甲第1題、乙第2題、甲第2題，老師見收件1/2/3、各題順位1及1/2；矩陣每列一組每欄一題，格不開詳情。用鍵盤 Tab＋Enter／Space 收合展開獨立清單，多行答案完整顯示；切活動不殘留。舊記錄序號未記錄。

M6：手動結束後師生結果相同、無人作答標記；老師選單一活動下載 CSV。核對檔名台灣時間、完整 ID、中文／多行、每子題一列、按各題順位、未作答置後、無收件欄。學生／未結束沒有匯出入口；實際檔案能開啟。

M7：使用可編輯範本副本，核對最快組回寫、無人作答原值不改；活動中移位、回寫失敗／重試，順位與成功組不變；CSV 與保存答案一致，下載不取代線上回寫。

M8：結束並重啟程序、老師重新授權；結果、兩種編號、回寫工作及 CSV 不變；學生可加入下一場並查看舊結果。另測新版 RUNNING 重啟仍可續答、無時間結束。

## 五份 delta 的全部情境證據索引

共 52 個情境；下列「自動」表示列出對應 fixture 證據，人工欄仍待實際操作回報，沒有以任務勾選代替驗收。

|來源能力／AC|情境|自動證據|人工複驗（依下方分段回報）|
|---|---|---|---|
|group-participation／AC-GP-01|選取活動與組別|E7、S、A|M3、M4|
|group-participation／AC-GP-02|已開始或已結束|E7、S、A|M3、M4|
|group-participation／AC-GP-14|老師取得連結與學生加入|E7、S、A|M3、M4|
|group-participation／AC-GP-15|無效連結|E7、S、A|M3、M4|
|group-participation／AC-GP-16|原身分恢復與其他活動限制|E7、S、A|M3、M4|
|group-participation／AC-GP-17|加入前活動被開始|E7、S、A|M3、M4|
|guided-notes-access／AC-GNA-01|選取雲端試算表|E6、E7、G/P|M1、M2、M7|
|guided-notes-access／AC-GNA-02|授權拒絕或清單失敗|E6、E7、G/P|M1、M2、M7|
|guided-notes-access／AC-GNA-10|未搜尋、空白或無符合結果|E6、E7、G/P|M1、M2、M7|
|guided-notes-access／AC-GNA-05|替換測試表|E6、E7、G/P|M1、M2、M7|
|guided-notes-access／AC-GNA-06|題組與單題並存|E6、E7、G/P|M1、M2、M7|
|guided-notes-access／AC-GNA-07|無法唯一對應|E6、E7、G/P|M1、M2、M7|
|guided-notes-access／AC-GNA-08|準備階段更新|E6、E7、G/P|M1、M2、M7|
|guided-notes-access／AC-GNA-09|搶答期間修改來源|E6、E7、G/P|M1、M2、M7|
|guided-notes-access／AC-GNA-11|選表後預覽單題與題組|E6、E7、G/P|M1、M2|
|guided-notes-access／AC-GNA-12|切換來源與延遲回應|E6、E7、G/P|M1、M2|
|guided-notes-access／AC-GNA-13|搜尋與預覽僅供老師|E6、E7、G/P|M1、M2|
|quiz-activity／AC-QA-01|單題與多題配置|E2、E3、E7、S、A|M2、M4、M6、M8|
|quiz-activity／AC-QA-02|無有效選題|E2、E3、E7、S、A|M2、M4、M6、M8|
|quiz-activity／AC-QA-10|建立及準備皆不可部分啟用|E2、E3、E7、S、A|M2、M4、M6、M8|
|quiz-activity／AC-QA-05|多題共用期限|E2、E3、E7、S、A|M2、M4、M6、M8|
|quiz-activity／AC-QA-06|無倒數與提早結束|E2、E3、E7、S、A|M2、M4、M6、M8|
|quiz-activity／AC-QA-11|重啟不觸發計時結束|E2、E3、E7、S、A|M2、M4、M6、M8|
|quiz-activity／AC-QA-07|結束後再開題|E2、E3、E7、S、A|M2、M4、M6、M8|
|quiz-activity／AC-QA-08|邊界與延遲畫面|E2、E3、E7、S、A|M2、M4、M6、M8|
|quiz-activity／AC-QA-09|多重結束觸發|E2、E3、E7、S、A|M2、M4、M6、M8|
|quiz-result-export／AC-CSV-01|結束後老師下載|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-02|尚未結束|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-03|未授權下載|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-04|混合單題與題組|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-05|題組順位一致|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-06|各題順位不同|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-07|未作答組別|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-08|無人作答及未加入組別|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-09|回寫失敗仍可匯出|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-10|特殊文字|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-11|重啟後匯出|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-12|檔名對應所選活動|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-13|禁用字元|E2、E4、E5、E7|M6、M7、M8|
|quiz-result-export／AC-CSV-14|匯出時間與時區|E2、E4、E5、E7|M6、M7、M8|
|quiz-results／AC-QR-01|答案送出後更新|E1、E2、E7、E8、S、A|M4、M5、M6、M8|
|quiz-results／AC-QR-06|題號與組別交叉呈現|E1、E2、E7、E8、S、A|M4、M5、M6、M8|
|quiz-results／AC-QR-07|收合展開完整答案清單|E1、E2、E7、E8、S、A|M4、M5、M6、M8|
|quiz-results／AC-QR-03|師生結果一致|E1、E2、E7、E8、S、A|M4、M5、M6、M8|
|quiz-results／AC-QR-04|無人作答|E1、E2、E7、E8、S、A|M4、M5、M6、M8|
|quiz-results／AC-QR-08|準備中的學生|E1、E2、E7、E8、S、A|M4、M5、M6、M8|
|quiz-results／AC-QR-09|老師預覽與開始發布|E1、E2、E7、E8、S、A|M4、M5、M6、M8|
|quiz-results／AC-QR-10|結束前學生不可查看全表|E1、E2、E7、E8、S、A|M4、M5、M6、M8|
|quiz-results／AC-QR-11|結束後與歷史矩陣|E1、E2、E7、E8、S、A|M4、M5、M6、M8|
|quiz-results／AC-QR-12|跨題收件與各題排名|E1、E2、E7、E8、S、A|M4、M5、M6、M8|
|quiz-results／AC-QR-13|拒絕提交與持久化|E1、E2、E7、E8、S、A|M4、M5、M6、M8|
|quiz-results／AC-QR-14|歷史活動沒有收件序號|E1、E2、E7、E8、S、A|M4、M5、M6、M8|

## 原 AC 取代與主規格依賴

原 GNA-01 清單／GNA-04 重載依本次搜尋、預覽及全題契約；原 QA-01 選題及 QA-03 倒數由本次全題／手動結束取代，同 ID 情境以此 change 為新規則依據。原 QR-01／03 顯示依新矩陣與完整清單；開始前題庫隔離與收件序號為新增。其餘整題必填／一次送出／占組／角色隔離／Google 直接線上回寫與歷史權限持續回歸。

`openspec/specs/` 尚無原基線主規格；先按原生流程同步原 add-local-guided-notes-quiz，再同步本次 MODIFIED deltas。strict validate 的主規格缺少提示不是已解除依賴。原 Demo／交付及本次歸檔均未執行。

## 最終檢查

2026-11-27：`npm run lint`、`npm run typecheck`、`npm run build`、`npm test`（31/31）、`openspec validate simplify-quiz-flow-and-export-results --strict`、`git diff --check` 通過。strict validate 仍提示四份 MODIFIED delta 的目標主 spec 不存在，已記錄原基線同步依賴；未歸檔。

已 review 前後端、純 CSV 模組、fixture、文件與 task 差異；原驗證紀錄及未相關 change 無修改。僅提交明列的功能／文件，不包含 .env、資料庫、備份或使用者原有未追蹤作業文件。功能與文件已提交為 `8dada10`，`git push origin feature/quiz-extensions` 成功；沒有合併 main。依 CLI 完成條件勾選 13/21，剩餘 1.4、1.6、2.2、2.3、3.2、4.4、6.1、6.2 均包含本次尚未完成的 UI／實際下載／Google 驗收，程式已建立但不提前勾選。

## 使用者分段人工驗收（2026-11-27）

使用者回報：「搜尋試算表 → 自動預覽 → 建立活動 → 複製學生連結，這個流程沒有問題」。已確認 M1／M2 的主要操作及 M3 的老師複製連結部分，來源為使用者操作回報，不是代理取得畫面或 fixture 結果。

此回報支持搜尋至建立的正常流程及連結複製；尚未確認空白／無結果、快速切換來源與失敗、重載全題、學生實際開啟連結加入、準備／開始畫面及其他例外情境。1.4、1.6、2.3 及整合 6.1 保持未勾選，總進度仍為 13/21；不將主要流程通過擴張為完整 task 或線上回寫通過。

下一段：兩個獨立學生瀏覽器開啟連結、選組取名加入；確認準備階段及重新整理均無題目，老師開始後才顯示全部題目。

### 學生連結及開始前隔離

使用者依前一輪三項操作回報：「連結加入與開始前題目隔離正常」。確認兩個獨立學生身分從連結進入正確活動、選組取名加入，準備及重新整理看不到題目，老師開始後兩組取得全部題目。此為使用者人工回報，代理未擷取畫面。

結合 E7 的加入資訊／角色／活動階段／歷史身分限制、E8 的準備通知／重連／開始後題庫投影，以及既有 S／A 的身分恢復與 RUNNING 他組事件隔離證據，完成 tasks 2.2、2.3。其他例外行為仍以 fixture 證據為準，沒有宣稱使用者逐一人工執行。CLI 進度更新為 **15/21**；尚待 1.4、1.6、3.2、4.4、6.1、6.2。

下一段驗證：跨題依序提交，核對活動收件序號與每題順位、老師矩陣及可收合完整答案清單，並確認學生搶答中仍無他組答案或順位。

### 兩種編號、矩陣及完整答案清單

使用者回報：「兩種編號、矩陣與完整答案清單正常」。依前一輪操作，確認跨題三筆提交的活動收件序號 1／2／3 與各題順位 1、1／2、老師矩陣橫列組別／直欄題號及順位／未作答、獨立清單收合展開與完整內容、矩陣格無答案點擊入口；搶答中學生仍看不到他組答案或比較順位。證據為使用者分段人工回報，支持 AC-QR-01／06／07／10／12 的對應正常操作；不宣稱另有代理畫面證據。

task 3.2 的鍵盤展開／收合、切換活動不殘留及多行答案顯示尚未明確回報，仍保留未勾選；原歷史缺序號資料由 E2 證明不補造，畫面「未記錄」尚待實際確認。整體進度維持 15/21。接著補完清單操作，再驗證手動結束、師生結果一致、Google 回寫及單活動 CSV。

### 答案清單補驗完成

使用者依前一輪操作回報：「答案清單補驗正常」。確認鍵盤 Tab 聚焦後以 Enter／空白鍵展開收合、多行答案完整顯示、切換活動不殘留前場答案，以及舊活動缺收件序號顯示「未記錄」。此為使用者人工回報，不是代理畫面擷取。

結合上一段即時提交／兩種編號／矩陣及清單驗收，與 E1／E2 的持久化、歷史序號不補造證據，完成 task 3.2。OpenSpec 進度 **16/21**；尚待 1.4、1.6、4.4、6.1、6.2。下一步：手動結束後核對師生結果、各題最快組線上回寫與無人作答保留，老師下載所選單一活動 CSV 並核對內容及固定檔名。

### 手動結束、線上回寫與 CSV 正常流程

使用者依前一輪三項操作回報：「手動結束、線上回寫與 CSV 正常」。確認手動結束後師生結果一致；依先前跨題提交順序，第 1 題回寫甲組、第 2 題回寫乙組答案，無人作答題保留原內容；老師選定單一活動下載 CSV 可開啟，中文與多行正常，按各題順位排列且無收件序號欄，檔名符合既定格式，學生無匯出入口。這是使用者實際操作與線上核對回報，不以 fixture 冒充 Google 成功。

本段完成 M6 及 M7 的最快組／無人作答正常路徑。4.4 的失敗／重試／重啟後 CSV、6.2 的活動中移位／失敗重試／重啟仍待本次複驗；6.1 尚需明確補驗題組全部必填及一次送出。1.4／1.6 尚需重載全題、A/B 切換與失敗預覽畫面。總進度維持 **16/21**，沒有將正常路徑回報擴張為這些例外項目已完成。

下一段先補建立與預覽：建立及準備重載固定顯示全部題目、無倒數或部分選題入口；快速切換兩個來源最終只顯示最後選取者，讀取失敗清掉舊預覽且不能建立。之後補題組及移位／重試／重啟 CSV。

### 全題重載與預覽切換／失敗處理完成

使用者依前一輪三項操作回報：「全題重載與預覽切換／失敗處理正常」。確認新建活動與準備期間重載均顯示全部題目，沒有倒數或部分選題入口；快速切換來源 A→B 最後只顯示 B；選取不符合範本結構的測試表會提示錯誤、清除舊預覽且禁止建立。此為使用者人工操作回報，未宣稱代理取得畫面。

結合先前搜尋、自動完整預覽與建立活動回報、E7 的預覽亂序／來源及 session 核對與拒絕舊參數、S 的全題增刪／凍結測試及既有 lint／typecheck／build，完成 tasks 1.4、1.6。OpenSpec 進度 **18/21**；尚待 4.4、6.1、6.2。下一段先確認題組全部子題必填且一次送出，再補移位、失敗重試與重啟後 CSV 的真實複驗。

### 題組必填與一次送出完成

使用者依前一輪三項操作回報：「題組必填與一次送出正常」。確認在含題組的活動中，任一子題留空或只有空白不能送出；全部填妥後一次提交全部子題，老師清單完整呈現；送出後重新整理或同瀏覽器新分頁仍保留答案且不能修改／重送。證據為使用者人工操作回報，與 S／A 的整題驗證及重複提交拒絕證據分開記錄。

結合本次已記錄的搜尋預覽／建立、兩組連結加入、準備題庫隔離、全題開始、跨題編號／矩陣／完整清單、手動結束、師生結果與老師限定單活動 CSV，完成 task 6.1 的分段師生整合驗收。OpenSpec 進度 **19/21**；尚待 4.4、6.2，需完成本次真實來源移位／失敗重試，以及程序重啟重新登入後結果與 CSV 的複驗。沒有沿用原版本回報作為本次這些剩餘情境的成功證據。
