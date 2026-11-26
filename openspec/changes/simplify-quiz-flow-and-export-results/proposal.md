# Proposal

## Why

目前系統在準備階段就把題目提供給學生，且倒數與部分選題增加老師操作負擔。使用者希望改為統一手動結束、全部題目啟用，並以順位矩陣與可下載的 CSV 整理課堂結果。

## What Changes

- **BREAKING**：開始前學生不能取得題目與子題內容；老師可於準備階段預覽，開始後學生才能作答。限制包含後端 API 與即時同步資料。
- **BREAKING**：取消倒數設定、顯示及自動截止，搶答階段一律由老師手動結束，仍只允許一個不可逆搶答階段。
- **BREAKING**：建立及準備階段移除部分選題，成功讀取的全部完整題號一律啟用；重新載入亦啟用全部題目。
- 顯示「每列一組、每欄一題號」的作答矩陣；格內只顯示每題作答順位或「未作答」，不提供點擊格子查看答案。另以可收合的完整答案清單呈現各筆提交的組別、題號、活動收件序號、每題順位及全部子題答案；老師搶答中可查，學生結束後才能查完整結果。
- 活動收件序號與每題順位並存：前者記錄同一活動跨題的權威接受順序，後者於每題獨立從 1 開始，仍決定成功組別、Google 回寫及 CSV 排列；兩者持久保存，不以瀏覽器時間排序。CSV 欄位維持原約定，不因新增收件序號而擴充。
- 新增活動結果 CSV：僅活動擁有老師可在結束後選擇單一活動匯出，不強制匯出全部活動；每個子題一列；欄位包含題號、子題、題目、依整題順位排列的組別與答案。單題子題欄留空；未作答組別置後，不配置順位。
- CSV 檔名固定為 `搶答結果_活動名稱_活動ID_YYYYMMDD-HHmmss.csv`，時間使用 Asia/Taipei 的匯出時間，活動名稱中的檔名禁用字元改為 `_`。
- Google Sheets 正式來源與回寫仍直接連網；結果 CSV 不作為 Guided Notes 匯入或回寫的替代。

## Capabilities

### New Capabilities

- `quiz-result-export`: 結束後老師專用的 CSV 結果匯出，逐子題展開、順位排序與未作答標示。

### Modified Capabilities

- `quiz-activity`: 全題啟用、移除倒數及部分選題、只由老師結束。
- `guided-notes-access`: 重載後全題啟用、完整來源快照不再依部分選題篩選。
- `quiz-results`: 開始前題目資訊隔離、組別與題號矩陣、可收合完整答案清單、活動收件序號與每題順位並存及結束後共用結果。

這三個既有能力沿用 `add-local-guided-notes-quiz/specs/` 的原路徑與需求名稱。CLI 目前主規格 `openspec/specs/` 尚空，因原 change 的 Demo／歸檔仍延後；它們是相對已合併基線的 MODIFIED deltas，不宣稱已存在主規格。後續同步／歸檔須先處理原 change 的主規格同步依賴，不能直接對空主規格套用 MODIFIED；本次只規劃，不同步或歸檔舊 change。

## Impact

- 基線為 PR #1 合併提交 `f3d05e3`；規劃及後續實作位於 `feature/quiz-extensions`，不直接修改 `main`。
- 影響 `client/main.tsx`、`client/style.css`、`shared/types.ts`、`server/store.ts` 與 `server/app.ts`；新增純 CSV 序列化模組及對應測試，沿用 React／Express／Socket.IO／SQLite。
- 移除前後端對部分選題與倒數的依賴，新增有身分及階段檢查的下載端點。保留整題原子送出、一次作答、權威順位、組別恢復與 Google 回寫／重試。
- 歷史 SQLite 資料、舊活動的快照、答案及順位不能清除或重排；相容策略見 design，升級前由老師結束舊版仍進行中的活動。
- CSV 格式已經使用者選擇方式二並確認老師權限與未作答排序；固定命名已確認；編碼、跳脫及未加入組別顯示為可審閱的工程方案，不新增 Google 授權範圍。
- 本次只產生 proposal、specs、design 與 tasks；確認後再進入 Apply。Demo、交付與歸檔仍延後；不修改另一個 `classroom-quiz-guided-notes` change。
