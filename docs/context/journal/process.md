# 流水帳（倒序，最新在最上方）

> 放「特定 commit／當下」的變更紀錄（變更 + 為什麼 + 下一步）。永久結論進 reference/，不進這裡。超 300 筆提醒搬 process-archive.md。
>
> **process-archive.md 的讀法**：預設不讀。要回溯時先 Grep 關鍵字（日期、功能名、表名）定位，再用 offset/limit 只讀那一筆，不得整份讀進來。

## 2026-12-07 — 發佈 v0.7.28（新版 ConPTY、輸出流量控制、Rust edition 2024）

**變更**
- `perf-conpty-rust2024` 分支 fast-forward 進 main；版本號改到 0.7.28（同慣例九個檔）。CI 兩平台成功（macOS 也編過 edition 2024），release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.28。CI 建的 Windows 安裝檔已確認內含 `conpty.dll`、`OpenConsole.exe`、`LICENSE-conpty.txt`。
- 修正：本機 `tauri build` 把 `Cargo.toml` 的 `macos-private-api` feature 改成空的，被一起 commit 進 `f939f21`；0.7.28 已補回。上一筆說的「Windows 跑 Rust 測試改成不帶 `TAURI_CONFIG`」是誤判（真因就是 feature 被拿掉），`operations.md` 那句已撤回，原指令照舊可用。
- 流量控制測試放寬 100 ms：Windows 的 condvar 計時等待偶爾提早一個 timer tick 結束，造成偶發失敗。

**為什麼**
- 使用者要求發新版。這台 Windows 沒有更新簽章金鑰，updater 端到端測試沒跑；使用者知情後決定先發。

**下一步**
- 下一版發佈前，在 Mac 跑 `modules/updates.md` 的端到端更新測試，確認 0.7.28 能再更新上去（updater 外掛 2.14.1、tauri 2.13）。
- 確認 0.7.27 使用者經 App 內更新升上來後，安裝目錄裡有 conpty 兩檔。
- README／網站 Performance 段的安裝檔大小（寫 2.3 MB）早已過時，0.7.28 的 Windows 安裝檔是 4.37 MB。

## 2026-12-07 — 輸出吞吐量優化（新版 ConPTY、bytes 過濾器、流量控制）＋ Rust edition 2024 與依賴大版本升級（未 commit）

**變更**
- Windows 改用微軟新版 ConPTY：`scripts/fetch-conpty.mjs`（`beforeBuildCommand` 先跑）下載固定版本、驗 SHA-256 的 `Microsoft.Windows.Console.ConPTY` 1.25.261109001，取 `conpty.dll`＋`OpenConsole.exe` 放 `src-tauri/vendor/conpty/`（gitignore）；`tauri.windows.conf.json` 把兩檔＋MIT 授權文字放進安裝目錄 panex.exe 旁；`build.rs` 也複製到 `target/<profile>/`。portable-pty 本來就會優先載入 exe 旁的 `conpty.dll`，程式不用改。
- 前端 dim 過濾器改在 raw bytes 上掃描（`sanitize.ts::createDimFilterBytes`），不需改寫的 chunk 原樣交給 `term.write(Uint8Array)`、不再先 TextDecoder；字串版 `createDimFilter` 改成包裝它（還原快照仍用）。
- 流量控制：前端在 xterm 解析完後累積 256 KB 呼叫 `pty_ack`；`output.rs` 記未回報的 bytes，超過 8 MB 讓該分頁 reader 停讀，2 秒沒有任何回報就放行並維持放行到下一次回報（webview 卡住或被節流時不凍住 shell）；換 channel（reload）歸零。
- Rust：edition 2021→2024（`job.rs`、`perms.rs` 的 extern 改 `unsafe extern`；macOS 的 `perms.rs` 是手改的）；`cargo update`（tauri 2.12→2.13、wry 0.58）；base64 0.23、notify 9、fontdb 0.24、windows-sys 0.60→0.101。`@tauri-apps/api` ^2.13.0、CI 的 tauri-cli 2.12.3→2.13.0。Tauri 3 只有 alpha，沒升。
- 測試：`tests/sanitize.test.ts` 加「任意切 chunk 輸出相同」「無改寫不複製」；`output.rs` 加流量控制測試。`operations.md` 改 Rust 測試指令（Windows 不再帶 `TAURI_CONFIG`）並補 ConPTY 說明。

**為什麼**
- 使用者要求優化效能（大量輸出吞吐量、啟動、記憶體）並升級 Rust。實測瓶頸是 Windows 內建 ConPTY；舊前端過濾器在彩色輸出時比 xterm 解析本身還慢；xterm 待處理超過 50 MB 會直接丟輸出。
- 啟動與記憶體沒動：highlight.js／markdown-it／search addon 已是 lazy-load，閒置資源早已接近底線。

**驗證與下一步**
- 前端 56、Rust 59 全過；舊版過濾器對 20 萬組隨機輸入逐位元組一致。測試實例實機：cwd 回報、中文、emoji、PowerShell 色彩正常；大量輸出中 Ctrl+C 不卡；強制結束 panex 時 OpenConsole 與 cmd 一起收掉；NSIS 安裝檔內三檔位於 panex.exe 旁。
- **沒驗**：macOS（交叉編譯被 objc2 的 C 依賴擋，edition 2024 在 mac 端只人工審過，要靠 CI 或 Mac）；updater（tauri-plugin-updater 2.14.1）本機端到端更新測試與 single-instance 實測——發版前必跑（見 `modules/updates.md`）；從舊版更新上來後 conpty 兩檔是否被正確裝上；真 Claude Code 在新 ConPTY 下的長時間使用。
- 建議拆兩批進版：效能批與 Rust 升級批。

## 2026-11-30 — panex-cli open 的說明提醒 agent 別加延遲與 Git Bash 斜線參數，發佈 v0.7.27

**變更**
- `panex-cli help`（`src-tauri/src/bin/panex-cli.rs`）與 `skills/panex/SKILL.md`：COMMAND 前不要加 `timeout`／`sleep`；從 Git Bash 呼叫時 `/` 開頭的參數會被改寫成路徑（help 另寫 `MSYS_NO_PATHCONV=1`）。只改文字，沒改行為。
- 版本號改到 0.7.27（同慣例九個檔）。前端 54、Rust 58 全過；CI 成功，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.27。

**為什麼**
- 另一個分頁的 agent 下了 `panex-cli open … -- timeout /T 25 /nobreak >nul && claude …`，MSYS 把 `/T`、`/nobreak` 改寫成路徑，cmd 的 `timeout` 報語法錯誤，claude 沒啟動。panex 本來就等分頁與 setup 好了才打指令，延遲沒有必要。

**下一步**
- 使用者更新到 0.7.27 後 skill 才會換新；若仍有 agent 加延遲或被改寫參數，再考慮在程式端處理。

## 2026-11-30 — worktree 改開成目前工作區的 (w) 分頁，合併進 main 後自動刪除，發佈 v0.7.26

**變更**
- 三個建立入口（右鍵／快捷鍵對話框、`panex-cli open --worktree`、Claude Code 的 `WorktreeCreate` hook）都不再開側欄工作區，改在目前（或呼叫者）的工作區插入一個分頁，標題是分支名，分頁列在名稱後畫 `(w)`（`render.ts::wtMark`，不寫進 `tabTitle`，`list`／`send` 比對不受影響）。共用 `worktree-dialog.ts::openWorktreeTab`；群組標題列的「在這個 repo 開新 worktree…」放進群組的主工作區。新建的 worktree 不再進 repo 群組（群組功能本身保留給舊工作區）。
- 合併後自動刪除：`git_worktree_add` 在 worktree 的管理資料夾（`.git/worktrees/<名>/panex-base`）記下起點 commit；`git.rs::worktrees_merged` 只回報「有起點記錄、起點後有新 commit、HEAD 是 main／master（本機或 origin，不 fetch）的祖先、沒有未 commit 變更、分支不是主線」的 worktree。前端 `control.ts::sweepMergedWorktrees` 在焦點回來、任一提示字元、啟動、Stop hook、離開 (w) 分頁時檢查，資料夾裡有 agent 在工作、狀態沒看過、或正顯示中就等下一次；先關分頁再 `git_worktree_remove_merged`（後端重判一次、分支要一致才 `branch -D`），失敗跳系統通知。
- 刪除對話框改以分頁為單位（分頁右鍵「關閉分頁並刪除 worktree…」只關開在該資料夾的分頁）；工作區右鍵的刪除項目只剩「整個工作區都在 worktree 裡」的舊工作區才出現。
- 版本號改到 0.7.26（同慣例九個檔）。CI 成功，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.26。
- 文字：設定說明、快捷鍵名稱、`panex-cli help`、worktree-guard 理由、`skills/panex/SKILL.md`（清理改成「merge 進 main 就好，panex 會刪」，不合併的才用右鍵或 `worktree-remove`）。

**為什麼**
- 使用者不要 worktree 佔側欄一列，要在同一個工作區開一個 session 分頁、用 (w) 一眼看出是 worktree；合併到 main 之後要自動清掉 worktree 與分支。
- 起點記錄是必要的：剛從 main 開出的分支本來就是 main 的祖先，只看祖先關係會一開就被刪。刪分支用 `-D` 而非 `-d`：`-d` 只看主 checkout 當下簽出的分支，主 checkout 停在別的功能分支時會拒刪已併進 main 的分支（使用者的 ltc 就是這種狀態）。

**驗證與下一步**
- Rust 58、前端 54 全過；測試實例實機驗了 `panex-cli open --worktree` → (w) 分頁、新 worktree 不被刪、commit＋ff merge 進 main 後分頁關閉且資料夾與分支消失。對話框與 hook 兩條路徑沒實機跑。
- squash／rebase merge 偵測不到（保守不刪），要用右鍵手動刪；舊的 worktree（沒有起點記錄）永遠不自動刪。
- hook 路徑（`claude -w`）的 (w) 分頁仍自動跑 `claude`（沿用 11-10 的決定），等於同一 worktree 兩個 session，使用者若嫌多再改。
- 待辦：`overview.md` 相關列要更新（archive-to-context）；網站、README、`shot-worktrees.png` 的 worktree 描述與截圖已過時。

## 2026-11-12 — worktree 裡自己的 claude 刪自己所在的 worktree 刪不掉，改成延後刪除，發佈 v0.7.24

**變更**
- `panex-cli worktree-remove`：在 panex 分頁裡刪 worktree 時，若 `git worktree remove` 因資料夾被目前程序（呼叫者自己的 shell／MCP）佔用而失敗，不再直接回 exit 1；改成起一個脫離程序樹的背景程序（`panex-cli worktree-remove-later`，Windows 用 `DETACHED_PROCESS` 旗標）每 2 秒重試、最多約 30 分鐘，自己先回 exit 0，stderr 註明「session 結束後才會刪除」。`remove_worktree` 加上可調的重試次數參數。改 `src-tauri/src/bin/panex-cli.rs`。
- `skills/panex/SKILL.md`：agent 清理自己所在的 worktree 時，只呼叫一次 `panex-cli worktree-remove` 就停手，不要重試、不要自己跑 `git worktree remove`、不要另開分頁；分支留給使用者或下一個 session 刪。
- 版本號改到 0.7.24（同慣例九個檔）。發版前前端 54、Rust 51＋6 全過。CI 成功，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.24。

**為什麼**
- 使用者在 panex 開 worktree、在裡面的 claude 下指令刪 worktree 和分支時出錯，而且 worktree 會卡在刪不掉的狀態。原因：那個 claude 自己的程序把資料夾當 cwd，Windows 刪不掉；舊版遇到這情況直接失敗，Claude 看到失敗後會自己想辦法（改跑 git、開新分頁），把情況弄得更亂。

**驗證與下一步**
- 只跑了 Rust／前端單元測試，沒有在真的 Windows panex 實機裡重現「worktree 裡的 claude 呼叫 worktree-remove」驗證延後刪除真的會生效、資料夾最終會消失。使用者之後若再踩到刪不掉或多開分頁，回來看這筆。
- 「多開一個 tab」這個症狀的確切成因沒有完全定位，只知道可能跟 `moveHome` 把 Claude 所在分頁搬回主工作區有關；若再發生要請使用者描述當時 claude 跑了什麼指令、錯誤原文。

## 2026-11-10 — worktree 開好自動跑 `claude`，焦點留在原對話，發佈 v0.7.22

**變更**
- `panex-cli open --worktree`（沒帶 `-- 命令` 時）與 Claude Code 的 `WorktreeCreate` hook，開完 worktree 工作區後自動在那個 shell 跑 `claude`（有 setupCommand 就先跑它再跑 `claude`），畫面與焦點仍留在原本的對話分頁，只是側欄多一列背景啟動好的工作區。改 `src/control.ts` 的 `open()` 與 `worktree()`。
- 側邊欄選單手動「新增 worktree」（`worktree-dialog.ts`）沒有動：它建好仍會切過去且是空 shell，跟這次要的「不移焦點」不同，待確認要不要一併改。
- 版本號改到 0.7.22（同 0.7.21 那九個檔，`tokio-util` 的 0.7.20 不要動）。發版前只跑了前端 `npm run test` 54 全過（這次沒動 `.rs`，沒跑 Rust 測試）。CI 成功，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.22。

**為什麼**
- 使用者要 worktree 建好就自動進入 Claude 對話框，但不要搶走目前畫面的焦點。

**驗證與下一步**
- 沒有實機跑 panex 驗證自動 `claude` 真的會啟動、沒有切分頁——這點直接發版了，風險記在這裡，日後若有回報「worktree 沒自動開 claude」先查這裡。
- 待定：`worktree-dialog.ts` 的手動新增流程是否也要改成同樣行為。

## 2026-11-10 — 側欄群組改回扁平，發佈 v0.7.21

**變更**
- 退掉 `fe34cc5`（主工作區當群組最上層、worktree 縮在下面）：群組一律是標題列（點擊收合）加所有工作區平行排列。改 `render.ts`（`wsRow` 不再有 lead 參數）、`input.ts`（拿掉箭頭收合與主工作區拖曳特例）、`context-menu.ts`、`groups.ts`（`siblings` 只在組內排序）、`style.css`（移除 `.led`／`.lead`／`.ws-children`）。`groupLead` 仍用於群組命名、排序（主工作區排第一）與 `control.ts` 的 `moveHome`。
- 版本號改到 0.7.21（同 0.7.20 那九個檔，`tokio-util` 的 0.7.20 不要動），內容是 `9df89cf`（擋 shell 的 `git worktree add`）與本次扁平化。發版前前端 54、Rust 51＋6 全過。CI 成功，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.21。

**為什麼**
- 使用者看到 worktree 縮在主工作區下面，要的是同一組內平行。

**驗證與下一步**
- 測試實例（合成的主工作區＋worktree）截圖確認兩列同一縮排、標題列收合有效；展開與拖曳沒驗證。
- `cargo tauri build` 會改寫 `Cargo.toml` 的 `macos-private-api`，這次建完已還原。

## 2026-11-06 — worktree-guard 也攔 shell 裡的 `git worktree add`（未 commit、未發版）

**變更**
- `panex-cli worktree-guard` 接 Bash／PowerShell：指令位置上有 `git [-C 路徑|-c 設定]... worktree add` 就 deny，理由叫它改用 `panex-cli open --worktree <分支>`（交給新 agent 就加 `-- claude "<任務>"`；不帶命令只開工作區），並提醒 copyFiles 以外的未追蹤檔要自己複製。指令裡寫出系統暫存資料夾路徑的放行。新增 `adds_worktree`／`strip_heredocs`／`shell_segments`／`mentions_temp_dir` 與兩個測試。
- `hooks.rs`：guard 的 matcher 改成 `EnterWorktree|Bash|PowerShell`；`status_at` 連 matcher 一起比，舊安裝啟動時會換新（新增測試）。
- `SKILL.md`：加「不要自己跑 `git worktree add`」。`overview.md` hooks 那列同步。

**為什麼**
- 使用者反映 worktree「每次都很難成功」。查近 14 天的對話紀錄：約 10 個 session 直接用 shell `git worktree add`（ltc、pch_conversation_ai、refactor_mltc、oldpaw、julefu、panex），`EnterWorktree` 一次都沒出現，`panex-cli open --worktree` 只有 2 個 session 用、而且都成功。所以破口是 shell，不是 EnterWorktree。
- 驗證：Rust 51＋6 全過；用 debug panex-cli 重放紀錄裡的真實指令，該擋的擋、heredoc／grep／暫存資料夾的放行；拋棄式 repo＋專案層級 hook 跑真的 `claude -p`（Haiku），`git worktree add` 被 deny、沒建出 worktree。

**下一步**
- 要發版、使用者重開 panex 才會生效（`ensure` 會把 matcher 換新）。
- 沒用真的 Claude 驗「deny 後改走 `panex-cli open --worktree`」的完整交棒（測試環境沒有 panex 管道）。
- 開工作區的 `worktree.copyFiles` 預設只有 `.env`／`.env.local`；像 ltc 的 `ConnectionProfile.json` 要加進設定，否則新 worktree 會缺檔。

## 2026-11-06 — 拿掉「不用時零成本」原則

**變更**
- `boundaries.md` 刪掉「資源最小化是硬需求：閒置時不跑任何計時器…」那條，以及下一條「沒在用時成本要是零」的條件。
- `overview.md`、`modules/updates.md`、`operations.md` 裡把零成本當理由或要求的字句拿掉，只保留實作事實（不輪詢、沒有計時器）。

**為什麼**
- 使用者裁定以後不再要求這條。下方舊紀錄裡「違反閒置零成本」的否決理由（背景常駐程式、CPU 取樣、側欄常駐數字、PR 狀態篩選等）都不再成立，要重新評估就照一般的成本效益看。

**下一步**
- 背景 daemon（參考 Orca 的 terminal daemon）可以重新評估。

## 2026-11-06 — 縮小 src-tauri/target 的 debug build 體積

**變更**
- `src-tauri/Cargo.toml` 新增 `[profile.dev]`（自己的程式碼只留 `debug = "line-tables-only"`）＋ `[profile.dev.package."*"]`（依賴 crate `debug = false`）。
- `[profile.test-build]` 拿掉 `incremental = true`。
- 同步更新 `docs/context/reference/operations.md` 第 13 行的 test-build 說明（原寫「有開增量」，改成「不開增量，免得 target/ 暴肥」）。

**為什麼**
- 使用者的 `src-tauri/target` 長到 63 GB。主因是沒設 `[profile.dev]`，MSVC 對每個依賴 crate 都產出完整 debug 符號；`test-build` 的 incremental 快取也會持續累積不回收。

**下一步**
- 使用者下次 build 後觀察 `target/` 實際縮小多少。
- 定期用 `cargo clean` 或 `cargo sweep --time 14` 清理，不會自動維持在 1 GB 左右。

## 2026-11-04 — 發布 0.7.20（tag `v0.7.20`）

**變更**
- 內容是下一筆的記憶體改動。發版前前端 54 項、Rust 51＋4 項測試全過。CI 全綠，release 已發布，說明列出第一次開啟後立刻拖曳的已知問題。

**下一步**
- 等使用者更新後留意選取位置與記憶體；有 Mac 時實測。拆解 Claude Code 分頁記憶體（MCP、語言伺服器）待使用者決定。

## 2026-11-04 — 降低 WebView2 記憶體

**變更**
- 還原的分頁改在第一次啟動 shell 時才讀取並解析捲動歷史（`restoreScrollback`，`src/terminal.ts`），不再全部在 App 啟動時處理。`createTab` 的第三個參數從快照字串改成布林值，`main.ts` 不再預先載入快照。
- 還原期間終端機透明且不收滑鼠（`.term.restoring`），打的字存在 `earlyKeys`，shell 啟動後才送。
- 切走分頁時用 `WEBGL_lose_context` 立刻交還 WebGL context（`releaseWebgl`），不等垃圾回收。先釋放舊的再建新的：兩個 context 重疊時 GPU 行程的記憶體省不下來，所以不改成延後釋放。
- 切分頁後改呼叫 `remeasureIfStale`：格子尺寸與實測差超過 1 px 才跑 `remeasureTab`。它讀 xterm 內部的 `_charSizeService`、`_renderService`，內部改名時退回每次都重量。

**為什麼**
- 使用者要求再大幅提升效能。量測後閒置 CPU 已接近 0，可動的主要是 WebView2 記憶體；每次切分頁的 fontSize 來回會多建一份字元圖集，GPU 行程因此變大。

**驗證**
- 測試實例，10 個分頁，修前修後交替跑 5 輪，A/B 量測與真的 Claude Code（haiku）12 項驗收都通過：隱藏分頁回答、切換後續問、關窗後重開接回同一個 session。對主視窗送 `WM_CLOSE` 時，關窗前 0.5 秒的輸出有存到，沒開過的分頁快照檔不變。
- 分頁第一次開啟後立刻打字，字元都有送到（9/9）。
- 已知差異：還原的分頁第一次開啟後約 100 ms 內開始拖曳，選取可能跨幾行（舊版不會），因為 shell 提示字元把畫面捲了 3 行；300 ms 起正常。只影響第一次開啟，沒有為此多加程式。
- 一般選取測試的偶發錯誤舊版也有（同批 240 次：舊版 1 次、新版 2 次，樣本太少分不出差異），形態不是舊 bug 的 0.8 倍偏移。
- 一次 A/B 量測中除錯連線被中斷，原因未查明；重跑 10 次啟動全部完成，Windows 事件記錄沒有當機紀錄。
- 未驗：macOS；舊的選取落在隔壁行 bug 沒重現，防護只用人為製造的過期尺寸驗過；負載下的 CPU 沒有足夠重複次數，不能下結論。

**下一步**
- 使用者更新後留意選取位置。
- 拆解每個 Claude Code 分頁約 1.1 GB 的記憶體組成。
- 升級 xterm 時確認 `remeasureIfStale` 仍生效。

## 2026-11-04 — 降低多分頁同時輸出的成本，發布 0.7.18（tag `v0.7.18`）

**變更**
- 隱藏分頁不再重畫：xterm 的 selection 重畫不受它對隱藏終端機的暫停限制，每次捲動都會重建 DOM 畫面。`skipHiddenSelectionDraws`（`src/terminal.ts`）在隱藏時只記下選取狀態，切回時由新的 renderer 套用。這是改 xterm 內部方法（`_core._renderService`）。
- PTY 輸出批次傳送（`src-tauri/src/output.rs`）：停頓後第一筆立刻送，連續輸出時可見分頁每 16 ms、隱藏分頁每 250 ms 送一次，累積 1 MB 提早送。切到分頁（`pty_set_visible`）或 shell 結束時立刻送出等待中的輸出。沒有輸出時 flusher 執行緒睡在 condvar 上，不跑計時器。
- 捲動歷史快照等輸出停下才存，持續輸出的分頁最多等 30 秒（原本每 4 秒）；關窗時照舊全部存。代價是持續輸出中當機最多掉 30 秒歷史。
- CI 全綠，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.18。

**為什麼**
- 使用者要求比照 Herdr 降低資源用量；拆解後，多分頁同時輸出時的成本主要在隱藏分頁重畫和跨程序傳送的次數。

**驗證**
- 前端與 Rust 單元測試全過（`output.rs` 新增 3 項）。測試實例＋真的 Claude Code（haiku）：在隱藏分頁啟動並回答，切回後繼續對話正常；隱藏分頁輸出 5000 行後切回，尾端連續（只看最後一屏，未逐行比對）；反白選取切走再切回仍在。
- 未驗：打字延遲實測、macOS。

**下一步**
- 升級 xterm 時確認 `skipHiddenSelectionDraws` 仍生效：內部方法改名時它會靜靜失效，不會報錯。
- `overview.md` 還寫快照 4 秒，也還沒列 `output.rs`，待更新。

## 2026-11-04 — 發布 0.7.17（tag `v0.7.17`）

**變更**
- 內容是記憶體不足時的休眠、接回保留啟動參數、認可額度判斷。CI 全綠，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.17。`v0.7.16` 草稿未發布、未動。

**下一步**
- 等使用者更新後實測；有 Mac 時實測 `KERN_PROCARGS2` 與 zsh 引號；pwsh 只有單元測試。

## 2026-11-04 — 記憶體不足時讓閒置分頁休眠（隨 0.7.17 發布）

**變更**
- 新增只在記憶體吃緊時才動作的休眠，取代 0.7.13 移除的定時休眠；規則與涉及檔案見 `overview.md`。
- 接回失敗時放回舊畫面與捲動歷史。
- 接回時重帶原本的啟動參數（白名單，不含提示詞與 `--model`），重開 panex 的自動接回同樣適用。
- 記憶體判斷加上 Windows 的認可額度：這台機器遇過 `os error 1455`，當時實體記憶體還有剩。
- 接回時拿掉遮罩前先送 Ctrl+L：Claude Code 第一次繪製不會清掉 shell 的文字，要等約 11.5 秒後自己整頁重畫，遮罩在第 4 秒拿掉時畫面是亂的。
- `v0.7.16` 是草稿，沒有發布：第一次打 tag 時併分支失敗、指令沒停下，修正後又在發布前決定把上面兩項一起帶上，所以直接跳到 0.7.17。
- `panex-cli list` 的 shell 多了 `asleep`。

**為什麼**
- 使用者要在不傷害進行中工作的前提下省記憶體，並選擇連著 Remote Control 的分頁絕不休眠（手機不斷線）。使用者本人開了 `remoteControlAtStartup`，所以在自己電腦上幾乎不會觸發，主要是提醒。

**驗證**
- 測試實例＋真的 Claude Code（haiku）：充足時不動；吃緊時只結束一般分頁，Remote Control、背景工作、`/loop`（cron 與 ScheduleWakeup）都留著；切回接回同一個 session，接回期間打的字有送達；接回失敗時歷史與 session id 都在；`panex-cli send` 叫醒成功。

**下一步**
- 未驗：macOS；提醒訊息的實際顯示（測試腳本沒抓到）；長時間 Stop hook 未再觸發的舊 session。有一次測試實例中途消失，原因不明，沒有 panex 當機紀錄，之後兩輪未重現。

## 2026-11-04 — 發布 0.7.15（tag `v0.7.15`）

**變更**
- 內容是點兩次的修正，加上一直停在草稿、未發布的 0.7.14（移除 `panex-cli wake`）。CI 全綠，release 已發布。

**下一步**
- 等使用者更新後，用真的 Claude Code 與實體滑鼠確認。`v0.7.14` 草稿未動，去留待使用者決定。

## 2026-11-04 — 修正點側欄工作區／分頁要點兩次

**變更**
- `src/render.ts`：在側欄、已隱藏列、分頁列按下時暫停排程重畫，放開（`pointerup`／`pointercancel`／視窗 `blur`）後補畫。重畫會換掉整排元素，按下的元素在放開前不見，瀏覽器就不觸發 click。
- 視窗 `blur` 不能掛 capture：按下列表時終端機失焦，capture 也會收到，等於提前解除暫停（第一版犯過，點擊只修好一半）。

**為什麼**
- 使用者回報每次都要點兩次。觸發來源是 agent 的標題動畫（每次標題變動都整排重畫）與滑鼠移到列上後的記憶體讀取。
- 測試實例以 CDP 實測，標題每 100 ms 變一次時：分頁列修前 0/20、修後 20/20；側欄修前 9/16、修後 16/16。滑鼠移上後 225 ms 按下：側欄修前 15/30、修後 30/30。

**下一步**
- 尚未用真的 Claude Code 與真實滑鼠驗證，等使用者更新後回報。v0.7.14 的草稿 release 一直未發布，內容併入 0.7.15。

## 2026-11-04 — 移除 `panex-cli wake`

**變更**
- 刪除 `wake` 子命令、控制通道的 `wake` op、`wakeTabs`，以及 help、skill、`overview.md` 的相關說明。`send` 回傳的 `woke` 欄位改名為 `started`。
- 保留 `startInBackground`：`send` 遇到沒在跑的分頁仍會先啟動，分頁總覽的「啟動」與 `usage.ts` 也在用。

**為什麼**
- 使用者認定 `wake` 也屬於休眠機制，決定刪除（回覆 0.7.13 留下的待決事項）。

**下一步**
- 尚未發版；是否另做新機制由使用者決定。

## 2026-11-04 — 發布 0.7.13（tag `v0.7.13`）

**變更**
- 內容是 `ea24326`（移除分頁休眠）。CI 全綠，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.13；網站部署成功。

**下一步**
- 有 Mac 時實測 `job_unix.rs` 的真實 `ps` 與 `terminate`（CI 只驗到 macOS 編譯）；`panex-cli wake` 的去留與是否另做新機制仍待使用者決定。

## 2026-11-04 — 移除整套分頁休眠機制（隨 0.7.13 發布）

**變更**
- 刪除 `src/hibernate.ts`、`src-tauri/src/agent_rule.rs`，以及 `pty_hibernate`、`Job::only_agent`、自動休眠設定（`agent.hibernateAfterMinutes`）、`tab.hibernated`／`noSleep`、右鍵選單項、分頁總覽的「睡著了」分組與休眠／不休眠／叫醒按鈕、zZ 樣式、相關 i18n、e2e 的 hibernate 檢查。
- 連帶清掉只有休眠在用的東西：`Pane.pid`、waiter 的 `Arc::ptr_eq` 判斷（`e601a10` 為休眠加的；`pty_spawn` 遇到同 id 會提早返回，新 pane 只會在舊 pane 移除後才插入，不再需要）、Windows 的 ToolHelp 快照與 feature、macOS `ps` 的 `comm` 欄與 `Row.name`。
- 保留 `panex-cli list`／`wake`／`send` 與分頁總覽的「啟動」：`wake()` 搬到 `terminal.ts` 改名 `startInBackground`，只負責在背景啟動沒在跑的分頁；`list` 的 `shell` 只剩 running／stopped，不再回 `noSleep`。`reference/overview.md`、`operations.md`、`panex-cli help`、`skills/panex/SKILL.md` 同步改寫。
- `session.json` 不需遷移：舊檔的 `noSleep` 讀取時被忽略，下次存檔消失。使用者 `panex.json` 裡舊的 `hibernateAfterMinutes` 不會被清，但已沒有程式讀它。

**為什麼**
- 使用者認為現行休眠機制很爛，要求相關程式碼全部刪除、完全不留。

**驗證（Windows test-build 測試實例）**
- `tsc`、`npm test` 23 項、`cargo test` lib 27＋cli 4 項全過，`cargo check` 無警告；關鍵字掃描程式、測試、skill、網站與 reference 皆 0 筆。
- 帶 `noSleep` 的舊 session 與帶 `hibernateAfterMinutes` 的舊設定正常載入，存檔後 `noSleep` 消失；`pty_hibernate` 回 command not found；`list`、`wake`、分頁總覽分組與「啟動」按鈕正常，主控台無錯誤。
- 未驗：macOS 整包編譯與 e2e（`job_unix.rs` 只在 Windows 用 stub 跑過 `parse`、`descendants` 兩個測試，真實 `ps` 與 `terminate` 沒跑）；`send` 接回真 Claude Code；右鍵選單只過型別檢查，沒實際點。

**下一步**
- 待使用者決定 `panex-cli wake` 要留、改名或刪除，以及是否另做新的機制。

## 2026-10-29 — 發布 0.7.12（tag `v0.7.12`）

**變更**
- 版本號改到 0.7.12（同 0.7.11 那九個檔）；內容是 `dabd990`（不休眠標記、`panex-cli list`／`wake`／`send`、分頁總覽）、`d3ede3c`（每個分頁與工作區的記憶體）。發版前 `npm test` 23 項、`tsc`、Rust 34＋4 項全過。CI 全綠，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.12；網站部署成功。

**下一步**
- 請使用者升級後實際用：分頁總覽、記憶體數字、「即時更新記憶體」開關的 10 秒更新；設定控制分頁後用手機實測叫醒與轉達。

## 2026-10-29 — 分頁「不要休眠」標記＋`panex-cli list`／`wake`／`send`＋分頁總覽＋記憶體顯示

**變更**
- 分頁右鍵「不要休眠這個分頁」／「允許休眠」：`tab.noSleep`，存進 `session.json` 的 `noSleep`（Rust `session::Tab` 加欄位、`skip_serializing_if` false，舊檔不需遷移），擋在 `canHibernate`，所以手動、工作區、資源面板、自動倒數都跳過它；分頁 tooltip 加「不會休眠」。
- `panex-cli list`／`wake TAB...`／`send TAB TEXT...`（或 `-` 讀 stdin）：後端 `control.rs` 轉給前端 `control.ts`。`list` 列分頁與 shell／Claude 狀態；`wake` 背景 `spawn`（休眠的會 `claude --resume`），叫醒後 `armHibernate`；`send` 只送進有 Claude 的分頁，休眠就先叫醒並等輸出安靜，bracketed paste 送文字、150 ms 後送 Enter，送前先把後端狀態設 running。名稱比對與控制字元過濾放 `src/remote.ts`（純函式，`tests/remote.test.ts`）。
- `panex-cli help` 補三條指令說明；`skills/panex/SKILL.md` 的 description 加「從手機問／叫醒／轉達其他分頁」情境；`reference/overview.md` 的 control.rs 列補機制。

**為什麼**
- 使用者想從 Claude mobile 跟休眠中的分頁對話；休眠時分頁沒有程序可連。做法是留一個不休眠的控制分頁（手機連它），由它的 claude 用 panex-cli 叫醒、轉達其他分頁。

**驗證（2026-10-29，Windows test-build 測試實例＋真 Claude Code，從 cmd 直接下 panex-cli）**
- `tsc`、`npm test` 22 項、`cargo test` lib 34＋cli 4 項全過。
- `list` 正確；對沒有 Claude 的分頁 `send` 被拒；`wake` 叫起背景分頁；分頁自動休眠後 `send` 會叫醒、接回同一個 session（記得上一輪回覆），`wait` 拿到新回覆而不是舊的 done；`noSleep` 選單、存檔、超過休眠時間仍不休眠都確認。
- 未驗：macOS；手機端實際用 Claude Code 遠端控制連進控制分頁；控制分頁的 claude 依 skill 自行呼叫 panex-cli；只 `wake` 不 `send` 時的自動休眠倒數（邏輯已補、未實測）。

**追加：「資源使用」改成「分頁總覽」（參考 Orca 的 Agent Dashboard）**
- 同一個視窗（`Ctrl+Shift+M`、工作區右鍵）改列出全部分頁並依狀態分組：在等你、正在做、做完、閒著、睡著了、未啟動；每列加最後訊息、這一輪時間，按鈕加「叫醒／啟動」「不休眠」。分組規則 `remote.ts::groupOf`（有測試）。`panex-cli list` 多回 `message`。快捷鍵 id 仍是 `showUsage`，使用者的綁定不受影響。
- 不照抄 Orca 的四欄看板（分頁少時列表好讀）和 PR 狀態篩選（要打 GitHub API，違反閒置零成本）。
- 驗證：測試實例用 `panex-cli notify` 假 hook 造出各狀態，截圖確認分組與欄位對齊；按休眠→移到「睡著了」、按叫醒→回到「做完」、按啟動→「閒著」、按不休眠→按鈕亮起且休眠鈕消失。`npm test` 23 項過。

**追加：每個分頁、每個工作區旁顯示記憶體**
- 新增 `src/mem.ts`：分頁列每個分頁、側欄每個工作區（收合的群組為整組加總）顯示記憶體，滑鼠停留顯示程序數。只在事件時讀 `pty_usage`（切分頁、視窗取回焦點、agent 開始／結束一輪、休眠、叫醒、shell 結束、滑鼠移到分頁或工作區上），300 ms 內併成一次；分頁總覽的讀取也同步過去。設定頁新增「即時更新記憶體」（`app.liveMemory`，預設關，schema 已補）：打開後視窗在前景時每 10 秒多讀一次。原本側欄滑鼠停留時才把加總塞進 tooltip 的做法拿掉。CPU 不做（要背景持續取樣，違反閒置零成本）。
- 驗證：測試實例上工作區與分頁都顯示數字、沒啟動的分頁不顯示、休眠後數字消失；閒置 20 秒 IPC 呼叫 0 次。未驗：即時更新開關的 10 秒計時（測試視窗不在前景，沒搶使用者焦點去測）。

**Commit**：`dabd990`（不休眠標記、list/wake/send、分頁總覽）＋`fd13111`（對應文件）、`d3ede3c`（記憶體顯示）＋`3fb19e1`（對應文件），連同這筆一起 push 到 main。

**下一步**
- 確認後發版；在正式版設定控制分頁，用手機實測整個流程。
- 若要 cmux-remote 式「手機直接看每個分頁」，再評估本機 relay＋Tailscale。

## 2026-10-28 — 發布 0.7.11（tag `v0.7.11`）

**變更**
- 版本號改到 0.7.11（同 0.7.10 那九個檔）；內容是 `c55e948`（重量終端機格子大小，修選取落在隔壁行）。發版前 `npm test` 16 項、`tsc`、Rust 34＋3 項全過。CI 全綠，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.11。

**下一步**
- 請使用者升級後在自己的環境確認選取不再歪；仍會歪就查切換順序與非 125% 的 DPI。

## 2026-10-28 — 切換分頁與字型載入後重量終端機格子大小（`c55e948`）

**變更**
- 新增 `remeasureTab(tab)`（`terminal.ts`）：fontSize +1 再改回原值，逼 xterm 重量字元格大小，再 `fit`；隱藏中的分頁略過。
- `showTab` 切到分頁後下一個 animation frame 呼叫一次；`config.ts` 的 `"panex emoji"` 字型載完後，對目前顯示的分頁也呼叫一次。

**為什麼**
- 使用者回報有些分頁滑鼠拖曳選取會落在相鄰一行（Claude 沒在跑時也會）。在該分頁按 Ctrl+滾輪放大再縮回後選取就正常，判斷是 xterm 記的格子尺寸過期。

**驗證（2026-10-28，Windows、DPI 125%、test-build 測試實例＋CDP 真實滑鼠拖曳）**
- 4 個分頁 × 3 個位置 × 2 輪共 24 次，修之前全偏（選到的位置是目標的 0.8 倍，即 1/1.25，選取帶高度也只剩 15px／正常 20px），修之後全對。
- 只測了 cmd 的一般輸出，沒測 Claude Code 畫面；使用者那邊「部分分頁正常」的分佈沒能重現。

**下一步**
- 請使用者在自己的 panex 實測；若仍會歪，再查切換順序與非 125% 的 DPI。

## 2026-10-27 — 發布 0.7.10（tag `v0.7.10`）

**變更**
- 版本號改到 0.7.10（同 0.7.9 那九個檔）；內容是 macOS 版分頁休眠、資源面板、關分頁收程序樹（`24c5500`、`4258bfd`）。CI 全綠（Windows、macOS 兩個 job 與 manifest），release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.10。這是 `job.rs` 重構後第一次完整 Windows 建置，編譯通過。

**下一步**
- 請使用者用側欄「更新並重新啟動」升級後，在正式版 Mac 上實際看一次休眠與關分頁；Windows 實機行為仍待確認。

## 2026-10-27 — macOS 也有分頁休眠、資源面板、關分頁收整棵程序樹

**變更**
- 新增 `job_unix.rs`（`#[path]` 掛成 `crate::job`，與 Windows 的 `Job` 同介面）：`ps -axo pid=,ppid=,rss=,comm=` 取程序表，從 shell pid 往下找子孫，`terminate` 逐一 SIGKILL 並重掃至多 4 輪（防收尾時又 fork）。`pty.rs` 去掉 `pty_usage`／`tab_close`／`pty_hibernate` 的 `cfg(windows)`。
- 「只剩 claude 才自動休眠」規則抽成 `agent_rule.rs`，Windows／Mac 各給一組執行檔名；原測試搬過去。
- 前端 `IS_WIN` 閘門改成 `CAN_MANAGE = IS_WIN || IS_MAC`（休眠、資源面板、右鍵選單）。

**驗證**
- `cargo test --lib` 37 項、前端 tsc、`npm test` 16 項過；e2e 整套 14 過 0 敗（新增 hibernate 一項：假 `claude` + 使用者程式時拒絕且不殺，只剩 claude 時休眠、程序全消失）。
- **真的 Claude Code 驗收**（測試實例、真 HOME 讓 claude 登入、使用者的 hooks 經 `PANEX_PIPE` 打到測試實例；腳本不放進 repo）：claude 跑了 Bash 工具後閒置，切到別的分頁 62 秒後（`hibernateAfterMinutes=1`）自動休眠、`ps` 無 claude 殘留；切回來 `claude --resume <同一個 session>` 接回；關分頁時 claude 底下 9 個程序（MCP server、caffeinate、npm/node）全部消失。資源面板的程序數（11）與記憶體和 `ps` 同一棵樹逐項核對一致。
- 驗收中發現並修掉兩個漏掉的 Mac 缺口：設定頁「閒置分頁自動休眠」那列被 `win-only` 藏掉（Mac 沒辦法改分鐘數）；資源面板在 Mac 沒有快捷鍵（現為 `⌘⇧M`）。
- 「files tab」e2e 先前敗是測試過時：`3436072` 起有變更的資料夾會自動展開，測試仍預期收合；已改測試。
- Windows 端：此機器無法整包交叉編譯（`ring` 要 MSVC 標頭），改把 `job.rs`＋`agent_rule.rs` 單獨放進只依賴 `windows-sys` 的小 crate，`cargo check --target x86_64-pc-windows-msvc --tests` 通過、無警告；完整 Windows 建置與執行仍待 CI／Windows 機器。

**下一步**
- 真 claude 背景任務也驗了：叫它用 `run_in_background` 跑 `sleep 613`，分頁藏起來 2.5 分鐘（含一次重試）後沒有休眠、sleep 與 claude 都還在；之後關分頁連背景 sleep 一起清掉（11 個程序、無殘留）。
- 仍未驗：Windows 實機行為；正式安裝版（要發版後在使用者的 Mac 看）。
- 自己 `kill` 測試實例或 panex 當掉時，分頁程式會殘留（Mac 無 kill-on-close，驗收時看到 claude 留在原處）。
- 盲點：Mac 的 claude 若不是以 `claude` 為執行檔名（例如 npm 安裝顯示成 `node`）會被判成「不只 claude」而不自動休眠；panex 當掉無保護（沒有 kill-on-close）。

## 2026-10-27 — 發布 0.7.9（tag `v0.7.9`）

**變更**
- 版本號改到 0.7.9（同 0.7.8 那九個檔）；內容是 `89766e8`（閒置 tool shell 不擋休眠）與 `4282f6f`（預設 15 分鐘）。發版前前端 16 項、Rust 34＋3 項全過（先前兩個 worktree 測試已修好）。CI 全綠，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.9。

**驗證**
- 測試實例（假 claude／bash 程序樹，呼叫 `pty_hibernate(onlyAgent=true)`）：閒置 bash 的分頁休眠成功；bash 底下有執行中子程序、裸 shell 都拒絕。沒用真的 Claude Code 驗證。

**下一步**
- 驗收時 `Ctrl+1` 切不到第一個工作區（`Ctrl+2`、`Ctrl+3` 正常），沒查是測試腳本問題還是快捷鍵 bug。
- 後續候選：記憶體壓力觸發休眠、每分頁選 MCP 組合；休眠機制尚未寫進 `reference/overview.md`。

## 2026-10-27 — 自動休眠放寬：claude 底下閒置的 bash／powershell 不再擋休眠（`89766e8`）

**變更**
- `job.rs::only_agent_in`：claude 底下的 bash／sh／powershell／pwsh 只有在自己還有子程序（背景任務）時才擋休眠；沒有子程序的是跑完指令留下的閒置 shell，可以一起結束。`conhost.exe` 不算子程序。

**為什麼**
- 原規則只要看到 tool shell 就不休眠，Claude Code 常留閒置 shell，導致大部分 claude 分頁休眠不了。

**下一步**
- 未用真實 Claude Code 驗證（此機器完整 `cargo test` 被 build script 擋，只單獨跑了純函式測試）；請在測試實例確認「閒置 bash 會休眠、背景 `sleep 600` 不會」。
- 盲點：純 shell 內建迴圈的背景任務沒有子程序，會被誤判閒置。
- 自動休眠預設從 30 分鐘改 15 分鐘（`settings.ts` 的 `hibernateMinutes`；只影響沒自訂過的使用者）。
- 後續候選：記憶體壓力觸發休眠、每分頁選 MCP 組合。

## 2026-10-27 — 發布 0.7.8（tag `v0.7.8`）

**變更**
- 版本號改到 0.7.8（同 0.7.7 那九個檔）；內容是 `f27b09f`（History 分頁）、`7c7400e`（檔案分頁標出改動行、面板快捷鍵改 Ctrl+Alt）、`e601a10`（分頁休眠、Job 拿掉 `BREAKAWAY_OK`、git 測試修正）。CI 全綠，release 已發布，兩個安裝檔與 `latest.json` 的 latest 轉址都指向 v0.7.8；網站部署成功。

**下一步**
- 請使用者用側欄「更新並重新啟動」升級後，實際確認休眠與關分頁不再殘留背景程式。

## 2026-10-27 — 分頁休眠：結束閒置分頁的 claude 與 MCP 釋放記憶體，切回自動接回（Windows）

**變更**
- 後端 `pty_hibernate(id, onlyAgent)`：把 pane 從表裡拿掉後終止 Job（整棵程序樹），分頁與 xterm 捲動歷史保留；下次 `pty_spawn` 開新 shell。`onlyAgent` 時先用 `Job::only_agent`（Toolhelp 快照，純函式 `only_agent_in` 有單元測試）確認 job 裡只有 shell、conhost、shell 直接開的 `claude.exe` 及其子孫，且 claude 底下沒有 bash／sh／powershell／pwsh（背景任務），否則不動。waiter 執行緒只在 map 裡還是同一個 pane（`Arc::ptr_eq`）時才報 `pty-exit`，休眠不會觸發 `endAgent` 清掉 session id，也不印「程序已結束」。
- 前端 `src/hibernate.ts`：手動（分頁／工作區右鍵「休眠」、資源使用面板每列「休眠」按鈕）與自動（`agent.hibernateAfterMinutes`，預設 30，0 = 關）。自動倒數只在分頁「看不見＋claude 停著（非 running、非 asking）」時起算，之後的事件不重設倒數（否則 Claude 的 idle_prompt 會一直往後推）；後端拒絕時重試一次就放棄。喚醒走原本的 `spawn` → `autoResume`，休眠中的分頁不受「重開後接回」開關影響。側欄與分頁列顯示 zZ。
- 實測（測試實例＋真的 Claude Code）：分頁 1.4 GB → 0；切回後 `claude --resume` 接回且記得前文；有背景 `sleep 600` 時自動休眠不動它；看得見的分頁選單為灰。

**為什麼**
- 實測使用者 panex 下約 14 GB，其中 claude 45%、MCP（每個 claude 各起一套 node／python）42%，介面只占 3%；凍結（suspend）不會釋放 commit，只有結束程序才會。

**影響檔案**
- `src-tauri/src/{pty,job,lib}.rs`、`src-tauri/Cargo.toml`（`Win32_System_Diagnostics_ToolHelp`）、`src/hibernate.ts`（新）、`src/{agent,terminal,workspaces,main,context-menu,usage,render,settings,settings-panel,i18n,types}.ts`、`src/style.css`、`index.html`

**下一步**
- 尚未 commit。macOS 不支援（沒有 Job，殺 shell 收不到 claude）。
- 順手修掉的既有問題：
  - Job 拿掉 `JOB_OBJECT_LIMIT_BREAKAWAY_OK`。原本 Claude 背景任務經 Git Bash 開的 `sleep.exe` 會跳出 Job，關分頁／休眠都收不到（實測重現）；拿掉後背景任務照常啟動、關分頁會一起結束，`git`、`start` 開新視窗、claude＋MCP 都正常。
  - `git::tests::worktree_*` 兩個測試：`fs::canonicalize` 在 Windows 加了 `\\?\` 前綴，改用 `temp_base` 去掉；正式程式本來就不用 canonicalize，只修測試。

## 2026-10-27 — 檔案分頁：已修改檔案標出變更；面板快捷鍵改 Ctrl+Alt

**變更**
- 檔案分頁打開有未提交變更（M／A 等，非 U）的檔案時，用 `git diff HEAD` 取差異：程式碼在行上畫綠色底（新增／改過的行）與紅線（刪除處），頂端多一條 `+N −M` 狀態列與「看差異／看全文」切換；Markdown 維持排版，也有狀態列。後端 `git_diff` 多可省略的 `head` 參數；`tree.ts` 新增純函式 `diffMarks`（有單元測試）。
- `toggleGitPanel`／`toggleFilesPanel` 預設改為 Windows `Ctrl+Alt+G`／`Ctrl+Alt+E`、macOS `⌘+Alt+G`／`⌘+Alt+E`（原為 Shift 組合）；已自訂的使用者不受影響。

**為什麼**
- 使用者打開標 `M` 的檔案只看到全文，看不出改了哪裡；快捷鍵是使用者指定的新預設。

**影響檔案**
- `src-tauri/src/git.rs`、`src/files-panel.ts`、`src/tree.ts`、`src/style.css`、`src/keys.ts`、`src/i18n.ts`、`tests/tree.test.ts`、`docs/context/reference/overview.md`

**下一步**
- 尚未在實際畫面確認標色位置與紅線；此機器 `cargo check` 被 tauri build script 擋下（`macos-private-api` 訊息），Rust 改動未編譯驗證，請用測試實例或 CI 確認。

## 2026-10-27 — 發布 0.7.6（tag `v0.7.6`）

**變更**
- 版本號改到 0.7.6（同 0.7.5 那九個檔）；內容是 `d8161e0`（Windows 分頁放進 Job Object）、`3949f22`（資源使用面板）、`d3e7acc`（overview 補 Job Object 說明）。
- 發版前前端測試 15 項全過；Rust 27 項中 2 項失敗，仍是 0.7.5 時已知的兩個 git worktree 測試（`\?\` 前綴），未處理。
- CI 兩平台（Windows、macOS）建置成功，`gh release edit --draft=false --latest` 發布；兩個安裝檔與 `latest.json` 的 `releases/latest/download` 皆回 302 指向 v0.7.6，網站部署成功。

**下一步**
- 使用者更新後確認：關分頁時 claude 與 MCP 一起消失、`Ctrl+Shift+M` 看得到各分頁記憶體。
- **macOS 版（使用者回家用家裡的 Mac 做）**：Job Object 與 `pty_usage` 目前全是 `#[cfg(windows)]`，Mac 上關分頁只殺 shell、資源面板不出現（`IS_WIN` 擋掉）。做法：`tab_close` 時從 shell pid 往下找出整棵子程序樹逐一結束（`sysctl`／`proc_listchildpids` 或 `ps -o pid,ppid`），資源面板同一棵樹逐一加總記憶體。**不要只殺 process group**：zsh 這類互動式 shell 會把每個指令放進各自的 process group，claude 不在 shell 的 group 裡，殺 group 抓不到它。Mac 沒有 kill-on-close，panex 當掉時無法保護，這點不如 Windows。驗證照 Windows 那次的做法，用 `tests/e2e`（`--features e2e` 的測試實例）：分頁裡起背景程式，關分頁，確認程序樹全消失；這台 Windows 機器只能交叉編譯檢查、不能實際驗證。

## 2026-10-27 — 「資源使用」面板：每個分頁的記憶體與程序數（Windows）

**變更**
- `job.rs` 加 `Job::usage()`：用 `JobObjectBasicProcessIdList` 列出 job 裡的程序，逐一 `K32GetProcessMemoryInfo` 加總 `PrivateUsage`。`pty.rs` 新指令 `pty_usage` 回傳 `[{id, bytes, procs}]`，非 Windows 回空陣列。`windows-sys` 補 `Win32_System_ProcessStatus`、`Win32_System_Threading`。
- 新增 `src/usage.ts`：「資源使用」對話框（`showUsage`，預設 `Ctrl+Shift+M`、mac 不綁；工作區右鍵選單也有），依記憶體排序列出執行中的分頁、附合計，點一列切到該分頁；滑鼠移到側欄工作區時查一次，把「記憶體 N・M 個程序」放進該列的 tooltip。`platform.ts` 加 `IS_WIN`，只在 Windows 出現。
- 使用者定案：不在側欄常駐數字（那要輪詢，違反閒置零成本），只在開對話框、按重新整理、滑鼠移入時讀。

**驗證**
- 測試實例兩個工作區，一個分頁跑佔 300 MB 的 node：`pty_usage` 回 331 MB／3 程序與 5 MB／1 程序，跟 `Get-Process` 加總同一棵程序樹一致；`Ctrl+Shift+M` 開出的表與兩個工作區的 tooltip 數字相同。前端測試 15 項全過。

**下一步**
- 使用者裝新版後實際看哪些分頁最肥，再決定要不要做 P2（每個分頁選 MCP 組合）。

## 2026-10-27 — Windows 每個分頁的 shell 放進 Job Object，關分頁連同 MCP 子程序一起收掉

**變更**
- 新增 `src-tauri/src/job.rs`：`Job::assign` 建 Job Object（`KILL_ON_JOB_CLOSE | BREAKAWAY_OK`），把 shell 指派進去；`Drop` 關 handle。`Cargo.toml` 的 `windows-sys` 補 `Win32_Security`、`Win32_System_JobObjects`。
- `pty.rs`：`Pane` 多一個 `#[cfg(windows)] job: Option<Job>`（建不起來只 `eprintln!`，分頁照開）；`tab_close` 先 `TerminateJobObject` 再 kill shell。shell 自己 exit、panex 當掉或結束時，job handle 被關閉，觸發 kill-on-close。`kill_all` 的 `mem::forget` 沒改。
- 行為改變：從分頁開的 GUI 程式（`code .`、`start notepad`）會隨分頁關閉，也會在 panex 結束、更新重開時一起被關。

**為什麼**
- 使用者的 panex 開 10 個 Claude Code 分頁吃到 13 GB，查到 Claude Code 在 Windows 收不乾淨 MCP 子程序（anthropics/claude-code#1935、#90362）。這些子程序有自己的 console，不會隨 pseudoconsole 結束，只有終端機這層兜得住。cmux、orca 都沒做這件事。

**驗證**
- 測試實例在分頁跑 `start "" /min node -e …`（模擬有自己 console 的 MCP）和 `start /b ping …`，測 `tab_close`、shell `exit`、`Stop-Process -Force` 三種情況，全部清乾淨；重開後 session 還原正常。對照組把指派 job 拿掉，三種情況都殘留 node 和 conhost。
- Rust 單元測試 25 過 2 敗，失敗的是既有的兩個 git worktree 測試（`\\?\` 前綴）。

**下一步**
- P1：每個分頁顯示記憶體與 process 數（可用 job 的 `JobObjectBasicAccountingInformation`、`JobObjectBasicProcessIdList`）。
- macOS 對應做法（process group）待補。

## 2026-10-27 — 側欄可隱藏單一工作區，發布 0.7.5（tag `v0.7.5`）

**變更**
- 新增 `src/hidden.ts`：隱藏的工作區 id 存 `localStorage`（`panex.hiddenWorkspaces`），跟收合群組一樣是「每台機器的檢視偏好」，所以沒動 session 格式、不需要遷移。
- 右鍵工作區 →「隱藏工作區」（已隱藏的變「取消隱藏」）、群組標題 →「隱藏群組」。隱藏後從側欄列表消失，終端機照跑；最後一個可見的工作區不能隱藏。
- 側欄列表下方出現「已隱藏 (N)」列（帶組內最急的狀態），展開後點工作區就顯示回來。`showTab` 一律取消隱藏，所以 `jumpToUnread` 等路徑會把它帶回來。
- Ctrl+1–9 與下一個／上一個工作區改走「可見」順序，側欄上的數字提示也跟著。

**發版**
- 版本號改到 0.7.5（同 0.7.4 那九個檔）。發版前前端測試 15 項全過；Rust 27 項中 2 項失敗（`git::tests::worktree_reports_its_main_checkout`、`worktree_info_and_remove`），原因是測試比對路徑時一邊有 `\?\` 前綴、一邊沒有，這次沒動任何 `.rs`，屬既有的環境問題，未處理。

**下一步**
- 查那兩個 git 測試為何在這台出現 `\?\` 前綴差異。
- 使用者實際用過，看「已隱藏」列的位置與狀態點夠不夠醒目；要的話再考慮是否讓隱藏的工作區有 attention 時自動浮出來。

## 2026-10-25 — 發布 0.7.4（`b1b189c`，tag `v0.7.4`）

**變更**
- 版本號改到 0.7.4（`tauri.conf.json`、`Cargo.toml`、`Cargo.lock`、`package.json`、`package-lock.json`、兩份 README、網站兩頁）；內容是 `dacd990`（Option 拖曳選字、選取底色調亮、FAQ）。
- 發版前兩組測試全過（Rust 27＋3、前端 15）；push 前掃描只命中公開 repo 網址。CI 兩平台成功，兩個安裝檔與 `latest.json` 的 `releases/latest/download` 都回 302 指向 v0.7.4。

**下一步**
- 使用者在自己的 App 更新後確認：開滑鼠回報的程式裡按住 Option 拖曳能選字。

## 2026-10-25 — macOS 上程式開了滑鼠回報就完全選不了字：打開 `macOptionClickForcesSelection`

**變更**
- `src/terminal.ts` 建立 `Terminal` 時加 `macOptionClickForcesSelection: true`。
- 原因：Claude Code、tmux、vim 等程式會開滑鼠回報，此時 xterm 把點擊與拖曳轉給程式，不做選取。xterm 的強制選取規則是「macOS 只認 Option，且要這個選項為 true；其他平台認 Shift」，預設 false，所以 Mac 上沒有任何按鍵能選字（Shift 在 Mac 上也無效）。
- 測試（隔離測試實例＋Quartz 真實滑鼠事件，`CGEventSetFlags` 帶 Option）：shell 裡一般拖曳選取、⌘C 正常；用 `printf '\e[?1000h\e[?1006h'` 開滑鼠回報後，舊版 Option 拖曳複製到 `[]`，新版複製到被圈的字。
- 選取底色 `#3f3f4699` 在深色背景上對比很低，幾乎看不出來，可能讓人以為「圈不到」；改成 `#6366f180`，目視確認清楚可見。
- 兩份 README 的 FAQ 補「跑 Claude Code／tmux／vim 時選不了字」（macOS 按 Option、Windows 按 Shift）。

**為什麼**
- 使用者回報終端機無法點擊、圈選、複製。

**下一步**
- 使用者在自己的 App 確認；下次發版隨附。

## 2026-10-25 — 網站上線後修正手機版橫向溢出（`8face4f`）

**變更**
- 網站 `website/style.css`：功能區塊、使用指南的 grid 容器補 `minmax(0, 1fr)`，行內 `code` 加 `overflow-wrap: anywhere`。
- 原因是 grid 子元素預設 `min-width: auto`，程式碼區塊、設定範例、快捷鍵表把容器撐寬；390px 與 320px 寬度下四個頁面（英文／繁中首頁與指南）都會橫向溢出。
- 上線後用瀏覽器在 390px、320px 兩種寬度逐頁量測 `scrollWidth`，改完重新量過確認四頁都不再溢出，深色模式也看過一遍。

**為什麼**
- 使用者要求「全做做到完，且正確無誤」；上線後補做手機寬度檢查時才發現這個問題，修完才算完成。

**下一步**
- 無（已驗證線上版本）。

## 2026-10-25 — 介紹網站上線準備：`website/`（`ae6d22a`）

**變更**
- 新增雙語靜態網站 `website/`（英文＋`zh/` 繁中）：首頁（hero、demo、五個功能區塊、四張真截圖、與通用終端機的對照表、效能、隱私、安裝、FAQ）與使用指南（十三節，含快捷鍵表與設定檔範例）。`.github/workflows/pages.yml` 在 `website/**` 變動時部署到 GitHub Pages。
- 標題、描述與 FAQ 的用字照 Google Suggest 實查（見 `modules/website.md`）；附 OG 圖（英文／繁中）、`sitemap.xml`、`robots.txt`、hreflang。
- 結構借鏡競品官網（hero → 功能 → FAQ → 下載），但文案不出現競品名稱或品牌（`boundaries.md` 的規定）。對照表只跟通用終端機比，且只寫確定的列；分割窗格明寫「not yet」。
- 文件：新增 `reference/modules/website.md`、根 `CLAUDE.md` 索引一列、`operations.md` 發版「改版本號」多一處（網站安裝區的檔名）、兩份 README 頂部加網站連結。

**為什麼**
- 使用者要一個參考競品做法、好看且詳細介紹功能使用的網站。純靜態、不引入建置工具，是因為內容只有四頁，部署與維護成本要最低。

**下一步**
- 到 repo 的 Settings → Pages 把 Source 設成 GitHub Actions（若 push 後 workflow 沒自動啟用 Pages）。
- 上線後在 Search Console 提交 `sitemap.xml`，過幾週用 GSC 看「claude code」相關查詢的曝光。
- 每次發版要同步改網站安裝區的版本檔名（`grep -rn "panex_<舊版本>" website`）。

## 2026-10-25 — README 與素材更新：新 hero／快捷鍵截圖、27 秒 demo 影片（未 commit）

**變更**
- 在 macOS 測試實例重拍 `assets/hero.png`（原本是 10/20 的 Windows 舊畫面）與 `assets/shortcuts.png`，新增 `assets/demo.mp4`（190 KB）與 `assets/demo.gif`（0.5 MB）。影片內容：兩個 agent 回報（藍＝要權限、綠＝完成）→ 切過去看 → Git 面板的 diff → 檔案分頁排版後的 README。畫面裡的 agent 是假腳本印出來的 Claude Code 風格輸出，通知是真的 `panex-cli notify`。
- 英文與繁中 README：hero 下方加 demo；簽章說明改成「Windows 安裝檔未簽章、macOS 版未公證」；效能表標明是 Windows 實測；快捷鍵表補「工作區上移／下移」「搜尋／清除捲動歷史」；設定面板列出五頁並說明可從側欄拖曳；FAQ 加 dim／斜體為何變灰與直體。
- 做法與雷寫進 `operations.md` 的「macOS 上重拍截圖與 demo 影片」。

**為什麼**
- 使用者要求 README 全面對照功能更新並更新影片；盤點後文字大致已跟上 0.7.x，缺口在視覺素材與少數細節。

**下一步**
- 確認 GitHub 上 `<a href="assets/demo.mp4">` 連結與 GIF 顯示正常，再 commit／push（push 前先獨立掃一次私人資訊；影片與截圖裡只有示範的 `web-app`／`api-server`／`docs`）。

## 2026-10-25 — 發布 0.7.3（`73dc78a`，tag `v0.7.3`）

**變更**
- 版本號改到 0.7.3（`tauri.conf.json`、`Cargo.toml`、`Cargo.lock`、`package.json`、`package-lock.json`、兩份 README）；內容是設定面板可拖曳（`1c11332`）加上 dim／斜體黑底修正（`5efdb10`）。
- 發版前兩組測試全過；push 前的私人資訊掃描單獨跑，只命中公開 repo 網址。CI 兩平台成功，兩個安裝檔與 `latest.json` 的 `releases/latest/download` 都回 302 指向 v0.7.3。

**下一步**
- 黑底修正只在隔離測試實例驗過，尚未在使用者自己的 App 看過。

## 2026-10-25 — dim／斜體文字的黑底：改寫 SGR 2 成灰色、丟掉斜體（`5efdb10`）

**變更**
- `sanitize.ts` 新增 `createDimFilter`：把輸出裡的 SGR 2 換成固定灰色前景（`38;2;114;114;118`），22 時補 39 還原；SGR 3／23（斜體）整個丟掉；跨 chunk 的跳脫序列暫存到下一塊。
- `terminal.ts`：pty 輸出先經 `TextDecoder`（stream）＋ 過濾器再 `term.write`；還原的 scrollback 也過一次。
- `tests/sanitize.test.ts` 補兩個測試。`tsc`、`npm test` 通過；e2e 測試實例截圖驗收（dim、灰、dim＋斜體、純斜體各一行）無黑底。

**為什麼**
- Claude Code 輸入框提示（`Try "edit main.ts…"`）與 recap 用 dim，在 panex 裡會多出黑色底塊。用最小頁面重現：xterm WebGL ＋ `allowTransparency` ＋ 透明背景時，dim 格子會畫黑底；SGR 90、RGB 灰、DOM 渲染器都正常。`@xterm/addon-webgl` 0.19.0 已是最新穩定版，升級修不了。
- 驗收時發現純斜體（沒有 dim）也會有同樣的黑底，Claude Code 的 recap 是 dim＋斜體，所以一併丟掉斜體。代價：疊在彩色字上的 dim 會變灰、斜體全變直體。

**下一步**
- 更新到 0.7.3 後在自己的 App 再看一次 Claude Code 的提示與 recap。若 xterm 日後修掉這個 bug，可整段移除過濾器。

## 2026-10-24 — 設定面板可拖曳移動（未 commit）

**變更**
- `settings-panel.ts`：在左側欄或「一般」頁的 App 卡片空白處按住拖曳，面板跟著移動（pointer 事件＋`setPointerCapture`，位移用 CSS `translate`，不跟開啟動畫的 `transform` 衝突）；至少留 80px 在視窗內，視窗縮小時重新夾。位移只存在記憶體，關掉再開沿用，重開 App 回置中。
- `style.css`：把手區 `cursor: grab`，拖曳中 `grabbing`。
- 驗證：`tsc`、前端單元測試、`vite build` 通過；尚未在實際 App 裡手動拖過。

**為什麼**
- 使用者要求設定窗口可以移動（面板會擋住後面終端機的內容）。

**下一步**
- 在 App 裡實測拖曳；若想要記住位置跨重開，再考慮存 localStorage。

## 2026-10-24 — 發佈 v0.7.1：設定的「一般」頁與 macOS 權限（`f102fe9`）

**變更**
- 版本 0.7.0 → 0.7.1，tag `v0.7.1`，CI 一次跑通；發布後兩個安裝檔與 `latest.json`（version 0.7.1）都回 302。內容是 `af6fcd0`（一般頁）；之後的圖片檢視（`57de0c8`）不在這版。

**為什麼**
- 使用者要求把一般頁單獨發 0.7.1。

**下一步**
- 圖片檢視與系統開啟按鈕待下一版。

## 2026-10-24 — 檔案檢視：圖片直接顯示、其他二進位交給系統（`57de0c8`）

**變更**
- 後端 `files.rs` 新增 `file_image`（圖片轉 `data:` URL，上限 20 MB）與 `file_action`（quicklook／open／reveal，路徑同樣限在專案內）；`FileText` 多回傳 `size`；`links.rs` 的 `shell_open`／`reveal` 改 `pub(crate)` 共用。
- 前端：圖片放在棋盤格背景上、標尺寸與大小，SVG 有「看原始碼」；PDF、試算表、文書、音訊、影片等顯示類型卡片與三個按鈕（`tree.ts` 的 `kindOf`／`fmtSize`，有單元測試）。README 英／繁中、overview 同步。
- 驗證：前端 13 項、e2e 13 項（檔案分頁那項加了 PNG 尺寸、SVG 內 script 不執行與原始碼切換、PDF 卡片按鈕）全過；測試實例截圖確認圖片與試算表卡片，實際按「快速查看」有起 `qlmanage -p`，檢視器保持開著。

**為什麼**
- 使用者回報圖片、SVG、PDF、Excel 都看不了（舊版一律「二進位檔案，不顯示內容」，SVG 只會顯示原始碼）。PDF／Excel 不內嵌：pdf.js 約 1 MB 且要放寬 CSP，SheetJS 的 npm 版停更；macOS 的 Quick Look 品質更好又零依賴。

**下一步**
- 未推送；v0.7.1（一般設定頁）的 CI 還在跑，這筆不在 0.7.1 裡。Windows 沒有 Quick Look 按鈕，開啟／顯示位置沒在 Windows 測過。
- 若常要在 panel 內看 PDF，再評估 pdf.js。

## 2026-10-24 — 發佈 v0.7.0：右側面板的「檔案」分頁（`a807754`）

**變更**
- 版本 0.6.1 → 0.7.0（新功能動次版本號，使用者確認維持），tag `v0.7.0`，CI 一次跑通，發布後 Windows／macOS 安裝檔與 `latest.json`（version 0.7.0）都回 302。
- 內容只有檔案分頁（`729821c`）；之後的「一般」設定頁（`af6fcd0`）不在這版。

**為什麼**
- 使用者要求發新版。

**下一步**
- 「一般」頁要發 0.7.1 或累積到下一版，待使用者決定。

## 2026-10-24 — 設定新增「一般」頁：App 資訊、更新、macOS 權限（`af6fcd0`）

**變更**
- 設定第一頁改為「一般」：圖示＋版本、GitHub／回報問題、自動檢查更新與立即檢查（從「外觀」搬來；側欄 nav 底部原本的版本號拿掉）。macOS 另有權限區：輔助使用、螢幕錄製、完整磁碟取用顯示狀態＋「授權…」，檔案與資料夾只有「打開設定」。後端 `perms.rs`（直接 FFI，不加依賴）。README 英／繁中更新「設定 → 一般」與一段 macOS 權限說明。
- e2e 新增「設定開在一般頁、版本與三項權限狀態都有值」；檔案分頁那項改成面板沒開才按切換鈕。
- 驗證：前端 12 項、e2e 13 項連跑兩次全過；測試實例截圖確認版面。

**為什麼**
- 使用者問為何沒有像 Liftoff 那樣的授權與相關頁面。panex 本身不需要權限，但分頁裡的程式用到時 macOS 算在 panex 頭上，使用者常在 agent 失敗後才知道要授權、也不知道去哪開。

**踩到的雷**
- e2e「檔案分頁」偶發失敗的原因：WebKit 的 localStorage 用真正的家目錄，不跟 `run.mjs` 改的 `HOME`；手動開過測試實例、面板留在開著，e2e 一按切換鈕反而關掉面板。
- 從終端機啟動的測試實例，TCC 權限算在啟動它的終端機頭上（顯示已授權），不代表正式安裝版的狀態。

**下一步**
- 未推送、未發版；正式安裝版的權限狀態與「授權…」流程還沒實際看過。Windows 不顯示權限區，沒測。

## 2026-10-24 — 右側面板新增「檔案」分頁：整個專案的資料夾樹＋唯讀檢視（`729821c`）

**變更**
- 右側面板改成「Git｜檔案」兩個分頁，新快捷鍵 `toggleFilesPanel`（`Ctrl+Shift+E`／`⌘⇧E`）。後端 `files.rs`：`project_tree`（`git ls-files`，非 git 資料夾改掃目錄）與 `file_read`（限專案內、1 MB、偵測二進位）；`git_capped` 改成 `pub(crate)` 共用。前端 `files-panel.ts`（樹、檢視、連結）、`tree.ts`（純函式）。
- 新依賴 `markdown-it@15.0.2`、`highlight.js@11.12.0`（都選發佈兩週以上的版本、精確鎖版），各自是延遲載入的 chunk。
- `boundaries.md` 拿掉「前端不引入 UI 框架」，改成允許，但沒在用時成本仍要是零；`overview.md` 同步。README 英／繁中、schema、i18n 已更新。
- 驗證：Rust 單元測試 3 項（gitignore、目錄掃描、讀檔不出專案含 symlink）、前端 12 項、macOS e2e 12 項全過（連跑 3 次；改完後第一次跑有一次「等不到樹」與一次 worktree 對話框焦點失敗，之後重現不出來）。測試實例開 panex 自己的 repo 截圖確認樹、程式碼上色、Markdown 表格。

**為什麼**
- 使用者要在側欄直接看專案，方便理解 AI 開發了什麼。先做的「Markdown 文件清單（依修改時間）」被否決：Git 已經看得到最近改了什麼，缺的是整個專案的結構。

**下一步**
- 尚未推送、未發版；Windows 沒測（路徑分隔符、`git ls-files` 輸出在 Windows 上應同為 `/`，未實測）。
- 沒做、可能有人要：檢視器裡的搜尋、鍵盤上下移動選取、「用編輯器開啟」按鈕。

## 2026-10-24 — 發佈 v0.6.1：修 macOS 空白與大寫字母被送兩次（`aa52519`、`50d473d`）

**變更**
- `src/terminal.ts` 的 `guardImeInput` 多追蹤 `keypress`：xterm 已在 `keypress` 送出的按鍵，之後 WebKit 補的 `input` 不再由守衛重送。版本號 0.6.0 → 0.6.1，tag `v0.6.1`，CI 一次跑通，兩個安裝檔與 `latest.json` 都回 302 指向新版。
- 驗證：測試實例＋`osascript` 真實按鍵，在頁面包 `fetch` 記每次 `pty_write`。修前一個空白 1ms 內兩次 `pty_write " "`，修後一次；ABC 與 OpenVanilla 下空白、Shift+U 都不重複。

**為什麼**
- 使用者回報 panex 的空白比 iTerm2 寬、zsh-autosuggestions 不出現。根因是 0.5.5 加的守衛：空白與大寫字母走 `keydown → keypress`，xterm 送過一次，守衛又對隨後的 `input` 送一次，`pip3 install` 變 `pip3  install`，對不上歷史。0.5.5、0.5.6、0.6.0 都受影響。

**下一步**
- 使用者從 0.6.0 的更新列更新到 0.6.1，順便是第一次真實驗證 App 內更新路徑（尚未驗證）。

## 2026-10-23 — 發佈 v0.6.0：第一個含 App 內更新的版本（`fcc31bb`）

**變更**
- 設好四個 GitHub secrets（`TAURI_SIGNING_PRIVATE_KEY`／`_PASSWORD`、`MACOS_CERT_P12`／`MACOS_CERT_PASSWORD`），版本號 0.5.6 → 0.6.0，tag `v0.6.0`。CI 一次跑通（憑證匯入、簽章、`latest.json` 都成功），草稿資產齊全後發布，三個下載連結都回 302 指向新版。

**為什麼**
- 使用者要求發新版；這版帶有更新功能，裝了之後才收得到之後的更新。

**下一步**
- **還沒驗證**：從已發布的 v0.6.0 實際更新到下一版（要等 0.6.1 才能測 Windows 與 macOS 的真實路徑）。reference 歸檔（operations 的 secrets 與發版步驟、boundaries 的金鑰不可遺失）仍待確認路由。

## 2026-10-23 — 補上 App 內更新，與 macOS 更新後權限保留（`3fc92de`）

**變更**
- 參考 Liftoff（Sparkle＋固定自簽憑證）：用 `tauri-plugin-updater`（minisign 驗簽）加 App 內更新。後端 `src-tauri/src/updater.rs` 兩個指令 `update_check`／`update_install`，前端 `src/update.ts`：啟動與視窗取回焦點（距上次 ≥ 6 小時）才檢查，沒有計時器；找到新版在側欄 `#update-row` 顯示，**按下才**下載、安裝、重啟；有 agent 在工作時沿用關閉確認對話框（`openCloseAsk` 多一個確認鈕文字參數）。重啟不經視窗關閉處理，所以安裝前先 `flushForClose()`。
- 新設定 `app.checkForUpdates`（預設開，設定頁「外觀」有開關與「立即檢查」）。debug／測試實例（`hooks::may_write` 為 false）不檢查也不安裝；e2e 測試版可用 `PANEX_E2E_UPDATES` 開啟。
- `tauri.conf.json` 加 `createUpdaterArtifacts`、公鑰、端點 `releases/latest/download/latest.json`。`release.yml`：檢查 secrets、匯入 macOS 憑證到臨時 keychain 並以 `panex Release Signing` 簽章、上傳 `.sig` 與 `panex.app.tar.gz`，新增 `manifest` job 產 `latest.json`。
- README 英／繁中：「隱私」不再說沒有任何連網（更新檢查是唯一例外、可關）、新增更新與 macOS 權限說明。
- 金鑰與憑證產在 `~/.config/panex-signing/`（更新簽章金鑰＋密碼、憑證 p12＋密碼，權限 600）。
- 驗證：前端 6 項、Rust 24＋3 項過。本機用臨時 keychain 與測試 identifier 建 0.5.6／0.5.7，實測整條流程：偵測、側欄按鈕、下載驗簽、換檔、重啟成 0.5.7，重啟後 single-instance 沒擋；兩版簽章 designated requirement 同為 `identifier … and certificate leaf = H"b163…"`（ad-hoc 則是 cdhash）；竄改更新檔會被拒（`The signature verification failed`）、舊版不受影響。

**為什麼**
- 使用者要求參考 Liftoff 補上更新功能，且更新後不必重設權限。macOS 原本 ad-hoc 簽章，身分是程式碼雜湊，每次更新權限都失效。

**下一步**
- **發版前必做**：在 GitHub repo 設四個 secrets：`TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`、`MACOS_CERT_P12`（p12 的 base64）、`MACOS_CERT_PASSWORD`，缺任何一個 CI 會在檢查步驟就失敗。金鑰與憑證要另外做異地備份，遺失更新金鑰＝已安裝的版本再也收不到更新，換憑證＝使用者要重新授權。
- 沒測到的：CI 本身（沒跑過）、Windows 更新（只在 Mac 上開發）、自簽憑證從 GitHub secret 匯入的那段步驟。第一個含更新功能的版本要使用者手動裝；舊 macOS 使用者換到固定憑證時要最後再授權一次。
- reference 歸檔（operations 發版步驟與 secrets、boundaries 的金鑰不可遺失）待使用者確認路由後用 archive-to-context 處理。

## 2026-10-23 — 發佈 v0.5.6：拿掉小工人測網頁用的設定（`5541a49`）

**變更**
- 版本號 0.5.5 → 0.5.6（六個檔），tag `v0.5.6`，CI 建好 Windows／macOS 安裝檔後發布，下載連結兩個檔名都回 302 指向新版。
- 說明寫「Changed」一條：設定與 Playwright 共用登入已拿掉，改動內容見下一筆（`26f848c`）。

**為什麼**
- 使用者要求把這個功能拿掉後發版，讓 App 實際不再有這個設定。

**下一步**
- 發版前測試：前端 6 項、Rust 24＋3 項全過；安裝檔本身沒有人裝來看過，設定頁拿掉後的實際畫面也沒人眼看過。

## 2026-10-23 — 拿掉「小工人測網頁用」設定與 Playwright 共用登入（`26f848c`）

**變更**
- 刪除設定頁「小工人測網頁用」與「小工人共用的登入」兩列，以及 `agent.crewBrowser`／`agent.crewLoginUrl`（settings.ts、settings-panel.ts、i18n、style.css、schema）。
- `panex-cli` 拿掉 `browser-login` 指令、Playwright 相關函式（`browser_help`、`init_script`、`cli_config`、`playwright`、`config_dir`、`agent_config`、`login_dir`）與對應測試；`help` 回到只印固定說明。
- `newWorkspace` 拿掉只給「登入並儲存」用的 `input` 參數。
- README 英／繁中刪掉「驗網頁畫面」段，「隱私」改回只剩 SSH 一個例外。
- `skills/panex/SKILL.md` 刪掉 `27efdf2` 加的「動到網頁要照 `panex-cli help` 做瀏覽器驗收、沒指定工具先問使用者」那條（help 不再指定工具，留著會讓帶頭的 agent 每次都問）。
- 驗證：`tsc --noEmit` 過；`cargo test --bin panex-cli` 3 項過；`cargo check --features e2e --bins` 無警告。

**為什麼**
- 使用者決定不要這些預設值與處理：小工人測網頁就用 Claude in Chrome，使用者想用別的工具就自己用，panex 不介入。

**下一步**
- 已裝過舊版的人 `panex.json` 可能留著 `agent.crewBrowser`，schema 的 `agent` 是 `additionalProperties: false`，編輯器會標警告，但不影響執行。

## 2026-10-23 — 修 macOS 輸入法下 Shift+符號偶爾被吞掉（`0cfd71f`）

**變更**
- `src/terminal.ts` 新增 `guardImeInput`（只在 macOS 掛上）：`insertText` 的 `input` 比它的 `keydown`（keyCode 229）先到時，由 panex 在 capture 階段用 `term.input` 送出並擋掉 xterm 的處理；229 keydown 先到（Chromium 順序，xterm 的 textarea 比對會補送）或組字中，一律交回 xterm。
- 驗證：測試版＋System Events 送真實按鍵（OpenVanilla 嘸蝦米開著），只打冒號 40 次，修正前到 pty 33 個、修正後 40/40 無重複；「單獨冒號」「打完中文再冒號」「字根未送出就冒號」三情境各 15 次全對，組字照常；e2e 11 項過（第一次有一項 worktree 測試偶發失敗，重跑全過）。

**為什麼**
- 使用者回報在 Claude Code 輸入框按 Shift+: 有時「卡住」。實測是被吞掉：WKWebView 在 IME 下 `input` 比 `keydown` 先到，上一鍵的 `keyup` 晚到時 xterm 的 `_keyDownSeen` 還是 true，`input` 被忽略；229 keydown 的 textarea 比對又因字已在 textarea 裡而補不到。Terminal.app、cmux 是原生 App，沒有這層。

**下一步**
- 發 0.5.5。Windows 沒掛這段，沒測。
- 只用 OpenVanilla 驗過；其他 macOS 輸入法（注音、拼音）若事件順序是 keydown 先到，會走原本 xterm 路徑，理論上不受影響，但沒實測。

## 2026-10-23 — 發佈 v0.5.4：攔下 `EnterWorktree` 交棒給新 agent、擋掉上一次啟動殘留的 hook

**變更**
- 版本 0.5.3 → 0.5.4（README、繁中 README、`package.json`、`tauri.conf.json`、`Cargo.toml`、`Cargo.lock`）。
- 包含 `8cdf323`／`e71a84f`（`worktree-guard`，見下一筆）與 `877fe7d`（`panex-cli notify` 帶 `PANEX_TOKEN`，`notify.rs` 丟掉別次啟動的 shell 送來的 hook，避免它的 SessionEnd 清掉正要自動接回的 session id；沒帶 token 的舊版 cli 照收）。`877fe7d` 是同一時間另一個 session 在這個工作區做的，經隔離 worktree 全套測試後一併提交。

**為什麼**
- 兩項都是使用者回報的行為問題，一起發免得使用者要升兩次。

**下一步**
- 發版前驗證：前端 6、Rust 24+5、macOS e2e 11 個全過（在隔離 worktree 跑，另一個 session 同時改檔時直接在工作區跑會互相干擾）。Windows 沒測。
- 真 `claude` 在真 panex 內走完「deny → 開分頁」、以及正式安裝版 `ensure` 實際寫入 settings.json，都還沒驗；升級後第一次開 panex 時觀察。

## 2026-10-23 — 攔下 `EnterWorktree`，worktree 需求改成交棒給新 agent（`8cdf323`）

**變更**
- 新增 `panex-cli worktree-guard`（`panex-cli.rs`）與 `hooks.rs` 的 `PreToolUse` hook（matcher `EnterWorktree`），跟 `agent.worktreeViaPanex` 同一個開關進出，不新增設定項；使用者自己的 PreToolUse 條目保留。`skills/panex/SKILL.md` 加「worktree 需求都是交棒」規則。
- 驗證：單元測試 24 個全過；手動餵 hook 輸入測五種放行／deny；用真的 `claude -p` 在拋棄式 repo（專案層級 hook 指向 debug panex-cli，不碰 `~/.claude`）驗證 `EnterWorktree` 會觸發 PreToolUse、deny 後 Claude 改跑 `panex-cli help` → `panex-cli open --worktree`，沒重試、沒自己做事。

**為什麼**
- 使用者用「use worktree:」時 Claude 選了內建 `EnterWorktree`：同一個 session 切進 worktree，panex 另開的 worktree 工作區是空 shell。使用者要的是任務交給 worktree 裡的新 agent；原本的 skill 沒涵蓋這種說法，也不可能涵蓋所有說法，所以在動作上攔。

**下一步**
- `panex-cli open` 的實際開分頁沒在這輪驗（測試環境沒有 panex 管道，只確認 Claude 會去呼叫它）；發版前用 e2e 或正式版實測一次。
- deny 後 Claude 要自己從任務取分支名；若常取得不好，可考慮在 guard 的說明裡給命名規則。
- 還沒推送／發版；Windows 沒測。

## 2026-10-23 — Claude 開 worktree 不再搬走對話；panex 外刪掉的 worktree 自動離開側欄；發佈 v0.5.2、v0.5.3，本機改裝 0.5.3（`e209c18`、`06c3dd9`、`a0820f3`）

**變更**
- `e209c18`（v0.5.2）：`WorktreeCreate` hook 不再把 Claude 所在的分頁搬進 worktree 的工作區；改成在 repo 群組底下另開一個 shell 在 worktree 裡的工作區（會跑 setupCommand、不切畫面），對話留在原分頁。拿掉 `Tab.followCwd`。`worktreeRemove` 改成關掉資料夾裡的分頁，Claude 分頁本身在資料夾裡時才搬回主工作區。
- `06c3dd9`（v0.5.3）：新指令 `worktrees_gone`（純檔案系統判斷）＋前端 `sweepGoneWorktrees`，在焦點回來、任一分頁回到提示字元、啟動時收掉指向已刪 worktree 的分頁；開著 Claude 的搬回主工作區。e2e 新增「shell 裡 git 刪 worktree 側欄自動消失」。
- 兩版都推 tag、CI 兩平台成功並發布；`releases/latest` 的 `.exe`、`.dmg` 回 302 指向 v0.5.3。本機 `/Applications/panex.app` 0.5.1 → 0.5.3（ditto、清 quarantine），沒關正在跑的 panex。

**為什麼**
- 使用者認為把原工作區的對話搬到縮排的 worktree 工作區很怪：worktree 是另一個資料夾，對話屬於原工作區。
- 在 shell 直接 `git worktree remove` 後側欄留下空的 worktree 工作區；之前只處理了 Claude 的 hook 與右鍵刪除兩條路。

**下一步**
- 使用者重開 panex 才會跑 0.5.3；舊版搬過去、資料夾已刪的那個 worktree 工作區會在啟動時自動收掉。
- 沒用真的 `claude` 跑過新版 EnterWorktree（只用模擬 hook 輸入）；Windows 沒測。
- 中途 e2e 有兩次無法重現的失敗（改動前後各一次），之後連續全過，原因未查。

## 2026-10-22 — 發佈 v0.5.1，本機改裝 0.5.1（`8e72a96`）

**變更**
- 版本號改 0.5.1（六個檔），推 main 與 tag `v0.5.1`，CI 兩個平台都成功；release notes 寫右鍵刪除 worktree、Claude 刪 worktree 後側欄殘留的修正、兩個 worktree hook 成對進出。`releases/latest` 的 `.exe`、`.dmg` 都回 302 指向 v0.5.1。
- 本機：換掉 `/Applications/panex.app`（0.5.0 → 0.5.1，dmg 內容用 `ditto` 複製、清掉 quarantine）。沒關掉正在執行的 panex，工作區與設定資料都沒動。

**為什麼**
- 使用者要求發布並在本機安裝最新版。

**下一步**
- 使用者重開 panex 才會跑新版；重開後第一次啟動會在 `~/.claude/settings.json` 補上 `WorktreeRemove` hook。
- 側欄那個已刪 worktree 的工作區：右鍵「關閉工作區並刪除 worktree…」會顯示資料夾已不在、只關工作區（或直接「關閉工作區」）。

## 2026-10-22 — 刪除 worktree：右鍵「關閉工作區並刪除 worktree」＋ Claude 的 WorktreeRemove hook（`d4419d9`）

**變更**
- `hooks.rs`：`WorktreeCreate` 與新的 `WorktreeRemove`（`panex-cli worktree-remove`）成對安裝、成對移除；使用者自己有任一個 worktree hook 就兩個都不加。舊安裝（只有我們的 WorktreeCreate）下次啟動會補上 WorktreeRemove。
- `panex-cli worktree-remove`：在 panex 分頁裡先送控制請求 `worktree-remove`，前端（`control.ts`）把 Claude 的分頁搬回群組的主工作區（沒有主工作區就留在原工作區，清掉 worktree 名稱），關掉其他開在資料夾裡、沒在工作的分頁；shell 還在已刪資料夾裡的話，下一個提示字元 cd 回主 checkout（`Tab.leaveDir`）。接著自己 `git worktree remove --force`（從主 checkout 跑，失敗重試），空掉的 `<repo>-worktrees` 一併刪；分支保留（同 Claude Code）。panex 外只刪 worktree。
- 右鍵「關閉工作區並刪除 worktree…」（`src/worktree-remove.ts`）：只在 worktree 的工作區出現。新指令 `git_worktree_info`（未提交檔案數、其他分支與遠端都沒有的 commit 數）、`git_worktree_remove`（可選刪分支）。有會遺失的東西時按鈕變「仍要刪除」、焦點留在取消，分支有獨有 commit 時預設不勾刪分支。資料夾已不存在時只提供「關閉工作區」。
- README 中英文、`overview.md`（hooks.rs 列與一鍵 worktree 列）更新。
- 驗證：Rust 23（新增 worktree_info／remove 與 hook 成對安裝的測試）、前端 6、e2e 8（新增 3 項：模擬 Create→Remove hook、右鍵刪除含警告與分支勾選、panex 外刪掉的 worktree）連跑兩輪都過。

**為什麼**
- 使用者回報 worktree 刪了側欄還在：只有 WorktreeCreate hook 時，Claude Code 自己用 git 刪，panex 收不到通知；panex 本身也沒有任何刪除 worktree 的功能。使用者要兩個都做。

**下一步**
- 沒用真的 `claude` 跑過 ExitWorktree（只照官方文件模擬 hook 輸入）；對話框外觀沒截圖（沒有螢幕錄製權限）。Windows 沒測（刪除時 shell 鎖住資料夾的重試）。
- 使用者側欄裡那個已刪 worktree 的工作區是舊版留下的，直接關閉即可（新版右鍵會顯示「資料夾已經不在了」）。
- 已在 v0.5.1 發布（見上一筆）。

## 2026-10-22 — 發佈 v0.5.0，本機改裝 0.5.0

**變更**
- 版本號改成 0.5.0，推 main 與 tag `v0.5.0`，CI 兩個平台都成功；release notes 寫 worktree 交給 panex（含「hook 對 panex 外的 Claude Code 也生效」的提醒）、主工作區當群組最上層、小工人瀏覽器與共用登入、複製路徑、macOS Shift+Enter、預設視窗大小。`releases/latest` 的 `.exe`、`.dmg` 都回 302 指向 v0.5.0。
- 本機：刪掉 `/Applications/panex.app`（0.4.5），從 release 的 dmg 複製 0.5.0 進去並清掉下載標記。沒關掉正在執行的 panex（這個 Claude session 就跑在裡面），工作區與設定資料都沒動。

**為什麼**
- 使用者要求發布並在本機安裝最新版。

**下一步**
- 使用者重開 panex 才會跑新版；重開後第一次啟動會在 `~/.claude/settings.json` 加 `WorktreeCreate` hook。
- 這台 macOS 的 `xattr` 不支援 `-r`，README 與 release notes 寫的 `xattr -cr /Applications/panex.app` 會失敗；可改成 `xattr -d com.apple.quarantine /Applications/panex.app`。

## 2026-10-22 — Claude Code 開 worktree 交給 panex（設定開關，預設開；`b14c377`）

**變更**
- 新設定 `agent.worktreeViaPanex`（預設 true，設定頁「終端機」有開關）。`hooks.rs` 依它在 `~/.claude/settings.json` 加入或移除 `WorktreeCreate` hook（`panex-cli worktree-create`，timeout 120）；使用者自己已有 WorktreeCreate hook 就不加。新指令 `hooks_sync` 讓開關切換時立即生效（同樣只有正式安裝版會寫）。
- `panex-cli worktree-create`：在 panex 分頁裡送控制請求 `worktree` 給 panex，由前端 `control.ts` 用 `git_worktree_add`（新增 `reuse`）建在 `<repo>-worktrees/<name>`、複製 copyFiles，把 Claude 所在分頁搬到 repo 群組底下的新工作區，原工作區只剩它時補一個新 shell；同一個 worktree 已有工作區就沿用。有 `agent_id`（subagent）只建不動側欄。panex 外或連不到 panex 時，照 Claude Code 預設建在 `.claude/worktrees/<name>`、分支 `worktree-<name>`、base 用 `origin/HEAD`（沒有就 HEAD）。
- `Tab.followCwd`：分頁搬進 worktree 後，Claude 結束、shell 回到提示字元時自動 `cd` 進 worktree（cmd／PowerShell／POSIX 各自的指令）。
- README 中英文補說明（含群組的新樣子）。
- 驗證：Rust 22 個（新增開關與重用測試）、前端 6、原有 e2e 5 都過；測試實例模擬 hook 7 項全過（建立位置、.env、側欄搬移、沿用、subagent、非 git 錯誤、panex 外預設位置、設定開關）；另用真的 `claude -p` 呼叫 EnterWorktree：worktree 由 panex 建立、Claude 的 `pwd` 在裡面、執行中側欄顯示在主工作區底下、結束後 shell 自動切進 worktree。

**為什麼**
- 使用者請 Claude 開 worktree 時，Claude 用內建的 EnterWorktree，panex 看不到，側欄沒有工作區也不在群組裡。使用者要求預設交給 panex，並做成開關。

**下一步**
- 這個 hook 會影響 panex 外所有 Claude Code：那時不處理 `.worktreeinclude`、`worktree.baseRef`，也不做 Claude 的「預設分支過舊先 fetch」。發版說明要寫清楚。
- worktree 的 setupCommand 不會跑（分頁裡 Claude 正在執行，無法打字進 shell）。
- Windows 沒測（cmd／PowerShell 的 cd 指令只寫好沒實測）。還沒發版。

## 2026-10-22 — 主資料夾的工作區當群組最上層，worktree 縮排在下（`fe34cc5`）

**變更**
- `groups.ts` 新增 `groupLead`：組內有分頁開在主 checkout 資料夾（或子資料夾）的工作區，用存檔的 cwd 判斷，不靠 git 偵測（還原的分頁沒被看過前沒有 git 資訊）。`tidyGroups` 讓它排在組內第一；`placeRun` 結束後也 tidy；`siblings` 讓它代表整組移動，其他成員只在它底下互換。
- 側欄：有主工作區時不畫標題列，主工作區那一列名字前加 `▾`／`▸`（`data-caret`），worktree 放進 `.ws-children` 縮排並帶導引線；收合時那列顯示組內工作區數和最緊急的狀態。沒有主工作區時退回原本的標題列。點列切換、點箭頭收合；拖它整組移動、組內拖曳不能越過它；右鍵把「移出群組」換成收合／解散群組／關閉群組內的工作區。
- 驗證：測試實例 7 項（session 裡主工作區排第二也會被排到最上層、縮排 18px、點列不收合、箭頭收合展開、右鍵選單、拖整組、組內拖不越過主工作區、session.json 順序），原有 e2e 5 項、`tsc`、`npm test` 都過。沒有截圖（無螢幕錄製權限），外觀只量了座標。

**為什麼**
- 使用者要的是樹狀：主資料夾的工作區本身就是群組的根，底下才是各個 worktree，不要另外多一行 repo 名稱。

**下一步**
- 請使用者實際看一眼外觀。還沒 push、沒發版。

## 2026-10-22 — 群組標題改用主工作區的名字（`c6e1a63`）

**變更**
- `groups.ts` 新增 `groupName`：群組裡主 checkout 那個工作區有使用者自訂名字（`customTitle`）就用它，否則照舊用 repo 資料夾名。側欄標題列和右鍵「加入「…」群組」都改用它。
- 驗證：測試實例重現使用者的版面（取了名的主工作區＋一個 worktree），標題顯示那個名字；沒取名時顯示 repo 資料夾名。原有 e2e 5 項、`tsc`、`npm test` 都過。

**為什麼**
- 使用者看到群組標題是 repo 資料夾名，以為版面跑掉了；使用者記得的是自己幫主工作區取的名字。只認自訂名字，因為自動標題會跟著終端機標題變，標題列會跳來跳去。

**下一步**
- 還沒 push、沒發版。另一件待決：Claude 用內建的 EnterWorktree 開 worktree 時 panex 看不到、不會開工作區；使用者要做成開關，三個做法還沒選。

## 2026-10-22 — feat/crew-browser 驗收：合併 main、修「登入並儲存」第一次按會失敗（`9aca664`、`c23e7f9`）

**變更**
- 把 main 合進分支（`9aca664`），解 `panex-cli.rs`（`browser-login`／`help` 與 `e2e` 指令並存）和本檔的衝突。
- 修 bug（`c23e7f9`）：新增 `config.ts` 的 `writeSettingNow`，立刻寫入並等寫完；「登入並儲存」改用它寫網址，寫完才開新分頁。
- 驗收：在測試實例用本機假網站跑 8 項（設定列顯示／隱藏與版面、寫入 panex.json、三種 `panex-cli help`、無效網址、存登入、兩個小工人同時登入＋新分頁、不帶 config 被導回登入頁），全過且連跑兩次穩定。假網站的登入拆成 cookie 和 sessionStorage 兩半。原有 e2e 5 項、Rust 26、前端 6 也都過。驗收腳本只放在 scratchpad，沒進 repo。

**為什麼**
- 設定頁寫 panex.json 有 250ms debounce，新分頁的 `panex-cli browser-login` 比這更早讀檔，讀到舊網址（第一次用時是空的）就報錯退出。修正前照真人速度直接按，3 次都重現失敗。

**下一步**
- 沒驗到：設定列的實際畫面（這台 Mac 沒給螢幕錄製權限，`screencapture` 失敗，版面只量了座標）、真實網站與 SSO 跨網域登入。
- 由使用者決定是否合併進 main 並 push；目前只在本地 commit。

## 2026-10-22 — macOS 真實 App 的端對端測試（`1e028d5`）

**變更**
- 新 Cargo feature `e2e`（預設關）：開了它的建置接受 `panex-cli e2e <js>`，經既有控制通道送到後端，用 `webview.eval` 在視窗裡跑，結果走既有的 `ctl_reply` 回來（`src-tauri/src/e2e.rs`，`control::ask_frontend` 從 `open` 抽出來共用）。三道鎖：正式版不編進去、要帶啟動時設的 `PANEX_E2E_TOKEN`、identifier 是 `dev.panex.terminal` 就拒絕。
- `tests/e2e/run.mjs`：用暫存 HOME 開測試實例（session、`~/.claude`、shell rc 都落在暫存資料夾），以合成 `session.json` 起兩個分頁，驗：工作區／分頁「複製路徑」、Shift+Enter 讓 shell 收到 ESC CR（`cat -v` 寫檔比對）、小隊模式 `panex-cli open --worktree` + `wait`（假 claude 腳本 commit 後送 Stop）、錯 token 被拒。連跑兩輪 5/5 通過，沒有殘留程序或暫存檔。
- 順手修 `git::tests::worktree_reports_its_main_checkout` 在 macOS 必失敗（暫存路徑 `/var` 是 `/private/var` 的連結）。`cargo test`（含／不含 e2e）、`npm test`、`tsc` 全過。

**為什麼**
- Mac 的 WKWebView 沒有 WebDriver 也沒有遠端除錯埠，Windows 那套 CDP 測法用不了；使用者要能在 Mac 上全自動驗真的 App。
- 使用者問小隊模式在 Mac 能不能用：這次在 Mac 實測通過（之前流水帳寫「macOS 沒測」）。

**下一步**
- 雷與建置方式還沒歸檔進 `reference/operations.md`（CSP 擋 `new Function` 所以 JS 直接嵌入、WebKit 的 `KeyboardEvent` 要補 `keyCode`、`/private/var`、沒有 `cargo tauri` 時用 `cargo build --features tauri/custom-protocol`）。
- 小隊模式用真的 Claude Code 在 Mac 跑一輪（這次是假 agent）。
- Shift+Enter 到 Claude Code 端是否換行仍未驗（shell 已確認收到 ESC CR）。

## 2026-10-22 — 預設視窗大小 1400×820 → 1518×860（`0b1d8b4`）

**變更**
- `tauri.conf.json`、`config.rs` 的 `DEFAULT_WINDOW`、`settings.ts` 的 `DEFAULTS`、`panex.schema.json` 四處同步改成 1518×860。
- 寬度取自使用者正在用的 cmux 視窗（用 `CGWindowListCopyWindowInfo` 量到 1518×806）。高度依使用者要求再加高一點，定為 860。
- 只改了預設值，沒 build、沒在 App 裡實際開過。

**為什麼**
- 使用者要 panex 開啟時跟 cmux 差不多大。cmux 的 `NSWindow Frame` 存檔記的是 900×450，跟畫面上的視窗不一樣，所以改用量到的實際視窗大小。

**下一步**
- 重新 build 後開一次，確認開啟時是 1518×860。使用者的 `panex.json` 沒設 `app.windowWidth/Height`，會直接用新的預設值。

## 2026-10-22 — 右鍵選單「複製路徑」、macOS 換行預設 Shift+Enter（`07e7715`）

**變更**
- 工作區與分頁的右鍵選單加「複製路徑」：工作區複製目前分頁的 cwd（側欄名稱下那行），分頁複製自己的 cwd；沒有 cwd（SSH 分頁）時停用。
- `insertNewline` 的 macOS 預設由未綁定改為 `shift+enter`（Windows／Linux 仍是 `ctrl+enter`）；README 英文、繁中的快捷鍵表同步。
- 驗收：`tsc`、`npm test` 全過。Mac 上沒有 CDP，改用 Vite 開前端＋`@tauri-apps/api/mocks` 的 `mockIPC` 當假後端，在 Chrome 裡實測：右鍵點工作區的「複製路徑」複製出目前分頁的 cwd、點分頁的則是該分頁自己的 cwd、SSH 工作區的選項是停用的；在終端機按 Shift+Enter 只送出一次 `\x1b\r`，一般 Enter 仍送 `\r`。沒在真的 Tauri App（WKWebView）裡跑，也沒接真的 Claude Code。

**為什麼**
- 使用者要能從側欄直接複製專案路徑；Mac 上原本沒有預設的換行鍵，Shift+Enter 在 xterm.js 送的是單純 `\r`，會直接送出訊息。

**下一步**
- 在真的 panex（Mac）裡用 Claude Code 按一次 Shift+Enter，確認是換行（送出的位元組已驗，Claude Code 端沒驗）。
- 工作區另有未 commit 的預設視窗大小改動（1400×820 → 1518×806，四個檔），不是這次做的，待使用者決定。

## 2026-10-22 — 未完成：小工人測網頁用的瀏覽器（分支 feat/crew-browser，在獨立 worktree，main 未動）

> **2026-10-23 已整個拿掉**（使用者決定不要這些預設值與處理），本筆與下一筆的「下一步」都不用做了。

**變更**
- 工作不在 main，在獨立 worktree `../panex-worktrees/crew-browser`（分支 `feat/crew-browser`，已推到 GitHub、未合併；main 本身無改動）。5 個 commit：
  - `6f89350` 設定頁「終端機」加 `agent.crewBrowser`（none／playwright／claude-in-chrome），`panex-cli help` 依設定分流說明。
  - `afb3514` 先做的版本：小工人用 Playwright CLI 透過 Playwright Extension 接使用者自己的 Chrome。實測發現同一時間只能一個 session 連線，第二個會報 `Could not start the session`；且擴充功能的允許頁會把整個瀏覽器（所有登入與 cookie）交給連線方。
  - `98db5fc` 改掉 `afb3514` 那版：換成每個小工人各開自己的 Playwright 瀏覽器＋共用一份登入（`panex-cli browser-login`）。發現測試站把登入狀態放在 `sessionStorage`，Playwright 的 `state-save` 不存這個，只存 cookie／localStorage 的話換瀏覽器會被踢回登入頁；改成額外抓一次 sessionStorage 寫成 init script，開瀏覽器時補回去。
  - `27efdf2` `skills/panex/SKILL.md` 加一條：小工人的工作動到網頁畫面時，`TASK.md` 一定要寫瀏覽器驗收（照 `panex-cli help` 的方式），通過才 commit；help 沒指定瀏覽器工具就先問使用者。
  - `README` 英文與繁中補上「驗網頁畫面」一段；「隱私」改寫：選 Playwright 時 `npx` 會從 npm 下載 `@playwright/cli`（第一次可能連瀏覽器），是 panex 唯二的連網例外之一。
- 驗收：`tsc`、`npm test`（6）、`cargo test`（26，`TAURI_CONFIG='{"app":{"macOSPrivateApi":true}}'` 才跑得過，main 本身直接 `cargo test` 也會因這個不符而失敗，跟這次改動無關）全過；用本機假網站（`python -m http.server`）完整跑過 `browser-login` 存檔 → 兩個 session 同時以 `cli.config.json` 開都保持登入 → 新分頁登入狀態保留 → 不帶 config 的 session 被導回登入頁，四段都驗證過。**使用者自己還沒在畫面上看過設定頁新列的排版，也還沒拿真的小工人派工驗收過。**

**為什麼**
- 使用者想讓小工人在各自的 worktree 上做 e2e 驗收，沿用登入狀態又不互相干擾；社群評測 Playwright CLI 比 Playwright MCP 省 token、比 Claude in Chrome 快且穩，故採 Playwright CLI。
- 在獨立 worktree 做：避免動到 main 當時一批尚未 commit 的既有修改。

**下一步**
1. 進 `../panex-worktrees/crew-browser`（或 `git switch feat/crew-browser`），驗收設定頁「小工人測網頁用」新列與「登入並儲存」按鈕的實際排版（只過 tsc，沒人眼看過）。
2. 對一個測試站實際按一次「登入並儲存」。
3. 真的跑一輪派工（任務要動到網頁畫面），確認帶頭的 agent 有把瀏覽器驗收寫進 `TASK.md`、小工人 playwright-cli 操作正常。
4. README 已補（分支上），驗收時順便看文字跟畫面對不對得上。
5. 確認沒問題後合併回 main。
6. 設定頁新列與 `panex-cli browser-login` 在 Windows 以外沒測。
## 2026-10-22 — 設定「小工人測網頁用」＋共用登入（分支 feat/crew-browser，未合併）

> **2026-10-23 已整個拿掉**，見當天紀錄。

**變更**
- 設定頁「終端機」加 `agent.crewBrowser`（none／playwright／claude-in-chrome，預設 none）與 `agent.crewLoginUrl`；選 playwright 時多一列「小工人共用的登入」（網址欄＋「登入並儲存」）。
- `panex-cli browser-login`：從 panex.json 讀登入網址（不經命令列，免得 `&`、`%` 被 cmd 吃掉），用 `npx -y @playwright/cli@0.1.22` 開有畫面的瀏覽器、等使用者登入後按 Enter，存 `auth.json`（cookie＋localStorage）並把當下頁面的 sessionStorage 寫成 `session-init.js`，產生 `cli.config.json`（isolated＋storageState＋initScript），都放在設定資料夾的 `playwright/`。設定頁按鈕開新工作區打這個指令。
- `panex-cli help` 每次讀設定：playwright＝小工人以 `claude --no-chrome` 啟動、各自 `-s=<分支> open --headed --config=<cli.config.json>`、做完 `close`；說明 initScript 會在每次載入補回登入，所以測登出要開不帶 config 的 session。
- 驗證：Rust 26 個測試（新增 help 與 init script 產生）、`tsc`、`npm test`；用本機假網站跑完整流程：`browser-login` 存檔、兩個 session 同時以 config 開首頁都保持登入、新分頁也登入、不帶 config 的被導回登入頁。

**為什麼**
- 先做過「Playwright Extension 接使用者自己的 Chrome」：實測同一時間只能一個 session 接上，允許頁還會把整個瀏覽器（含所有登入與 token）交出去，改成每人獨立瀏覽器＋共用登入，可同時測、不碰使用者的 Chrome。
- 只存 storageState 不夠：被測系統把登入放在 sessionStorage（Playwright 不存），換新瀏覽器會被導回登入頁，所以另存 sessionStorage 並用 initScript 補回。

**下一步**
- 設定頁新列的版面沒在測試實例上看過；使用者驗收時實際按一次「登入並儲存」並派工一輪，再決定合併。
- initScript 只處理登入當下那個 origin；跨網域登入（SSO 回跳）只會補到最後停留的網域。
- 在 main 直接 `cargo test` 會因 `macos-private-api` 與 tauri.conf 不符而失敗，要帶 `TAURI_CONFIG='{"app":{"macOSPrivateApi":true}}'`。

## 2026-10-22 — 發佈 v0.4.5（側欄 worktree 標示與群組）

**變更**
- 版本號改成 0.4.5（`0691c22`），推 main 與 tag `v0.4.5`，CI 兩個平台都成功；release notes 寫 worktree 標示、repo 群組、拿掉「已啟用」那行。`releases/latest` 的 `.exe`、`.dmg` 都回 302 指向 v0.4.5。

**為什麼**
- 使用者要求發布。

**下一步**
- 群組的拖曳排序只用 CDP 驗過，使用者裝 0.4.5 時實際拖一下。macOS 沒測。

## 2026-10-22 — 側欄底部不再顯示「Claude Code 通知：已啟用」

**變更**
- `refreshHooks`：hooks 正常時整行隱藏，只有自動寫入失敗才顯示「未啟用」與「啟用」按鈕。README 中英文的疑難排解同步改寫。

**為什麼**
- 使用者指出 hooks 已是必要功能、啟動時自動寫入，「已啟用」永遠成立，顯示它沒有資訊量。

## 2026-10-22 — 側欄標示 worktree，同 repo 的工作區排成可收合的群組

**變更**
- `git_branch` 改回傳 `{branch, repo, worktree}`（讀 gitdir 的 `commondir` 判斷 worktree 並找回主 checkout），`git_worktree_add` 也回傳 `repo`；側欄分支前加 `worktree` 標籤。
- 新模組 `src/groups.ts`：工作區多一個 `group`（`session.json` 的可省略欄位，Rust `Workspace` 同步加上），建 worktree 時自動成組，右鍵可加入、移出、建立、解散；群組標題列可收合，收合時顯示組內最緊急的狀態。
- 拖曳排序改成「組內只在組內動，組外與整組在頂層動」；`moveWorkspace(id, index)` 換成 `moveBy`／`moveToTop`／`placeRun`，快捷鍵上移下移照同一套規則。
- 驗收：Rust 新增 2 個測試（`normalize`、真的建 repo＋worktree 比對 `repo`），全部 24 個通過；`tsc`、`npm test` 過。測試實例用 CDP 跑過：手動建的 worktree 顯示標籤、右鍵設為群組、對話框從工作區與從標題列各開一個 worktree、重開後群組還原、收合後標題列亮藍點、Ctrl+3 跳進收合組會展開、組內拖曳、組外工作區拖到群組上（落在整組前）、拖標題列移動整組、組內工作區拖到組外無效、快捷鍵上移、移出／加入／解散／重組、關到剩一個自動解散並寫回 `session.json`、`panex-cli open --worktree` 與不帶 worktree 的 `open` 都進呼叫者的組且順序正確、從別的 repo 的工作區連開兩個 `open --cwd <repo> --worktree` 也會成組。
- 測試中出現過一次 `open` 之後畫面停在新工作區。在原始條件下重跑，並在頁面記錄所有輸入事件，沒有重現；記錄到的只有腳本送的 Enter。前一張截圖已經有滑鼠 hover 的痕跡，判斷是測試視窗被實際點到，`open` 本身不切畫面。

**為什麼**
- 使用者想在側欄一眼看出哪些工作區是 worktree、屬於哪個 repo。群組歸屬刻意存在工作區上、不依 cwd 即時計算：否則在終端機 `cd` 到別的 repo，工作區會自己跳到別組。

**下一步**
- 標題列可以再加「移除 worktree」（要先確認沒有未提交的內容）。
- 沒在 macOS 測。

## 2026-10-22 — 發佈 v0.4.4（小隊模式）

**變更**
- 功能名稱定為「小隊模式」（英文 Crew mode）：README 中英文版、skill 描述、`panex-cli help` 都用這個名字。中間試過 panlings，使用者不喜歡，已移除。
- README 拿掉所有 cmux 的描述（「跟類似工具的差別」只留 Windows Terminal 那句），頂部拿掉 Tauri、Rust 兩個徽章；「從原始碼建置」照舊列出 Rust 與 `cargo tauri`。
- 版本號改成 0.4.4（`c7981b6`），推 main 與 tag `v0.4.4`，CI 兩個平台都成功；release notes 寫小隊模式、`panex-cli open`／`wait`、skill、核准後側欄狀態修正、Ctrl+W 關分頁。`releases/latest` 的 `.exe`、`.dmg` 都回 302 指向 v0.4.4。

**為什麼**
- 使用者要求發布。

**下一步**
- Ctrl+W 關分頁仍沒有人實按驗過（d1e6475 那筆的下一步），使用者裝 0.4.4 時順手試一下。
- macOS 的小隊模式沒測。

## 2026-10-22 — agent 驅動 panex：`panex-cli open`／`wait`，skill 自動安裝

**變更**
- 通知管道改成「一行 JSON 進、一行 JSON 出」：有 `op` 的訊息是控制請求，交給新模組 `control.rs`，答覆寫回同一條連線。舊的 `notify` 不帶換行，照樣讀得到。
- `PANEX_TOKEN`：每次啟動隨機產生，只注入 panex 開的 shell；控制請求沒帶對就拒絕。
- `panex-cli open [--cwd] [--worktree --base] [--title] -- 指令`：前端（`control.ts`）開 worktree，新工作區插在呼叫者的工作區下方（同一呼叫者連續開的依序往下排），立刻 `spawn` 但不切畫面，回傳分頁 id。
- `panex-cli wait 分頁... [--timeout]`：後端記下經過管道的 hook 狀態，等到這些分頁都不在 starting／running，或逾時（預設 110 秒）。分頁關閉時回 `exited`。
- hooks 不會回報「使用者按 Enter 回答權限／提問後 agent 繼續」與「按 Esc／Ctrl+C 中斷」：前端 `agentKey` 用 `tab.asking` 旗標從按鍵判斷，再用 `agent_state` 通知後端。順便修好既有的小問題：核准權限後側欄一直停在藍色「需要權限」。
- `skills/panex/SKILL.md`（只叫 agent 去讀 `panex-cli help`）用 `include_str!` 嵌入，正式安裝的 panex 啟動時寫到 `~/.claude/skills/panex/`。
- 驗收：
  - 假 agent（cmd 腳本模擬 hook）：3 個 worktree 並行、done／needs-input、逾時、錯誤、token 拒絕、關分頁回 exited、背景分頁點開後畫面正常、子分支 commit。
  - 真的 Claude Code（主 agent 用 Sonnet、子 agent 用 Haiku）：skill 被載入、開兩個 worktree 子 agent、needs-input 時主 agent 回報而不代答、核准後兩邊都 commit、最後總結正確。
  - 修正後再用假 agent 驗 Enter／Esc。Rust 22 個、前端 6 個測試全過。
  - 本機正式版（release 建置、NSIS 靜默安裝取代使用者的 panex）：啟動後 `~/.claude/skills/panex/SKILL.md` 寫入且與 repo 相同；在使用者的 panex 分頁裡由 Claude 當主 agent `open --worktree` 一個 Haiku 子 agent（`--permission-mode acceptEdits`＋允許 `git add`／`git commit`），全程沒跳權限確認，`wait` 回 done，子分支 commit 正確。release 從零編譯時 rustc `STATUS_STACK_BUFFER_OVERRUN` 連續兩次，`CARGO_BUILD_JOBS=2` 重跑即過。

**為什麼**
- 使用者要 cmux／Orca 那種「agent 派工給 agent」的能力。依第一性原理只做開、等兩個動作；結果靠 git 拿，不做讀畫面、不做對別的分頁打字、不做 MCP。Orca 和 cmux 也都是走 CLI 加 skill。

**下一步**
- macOS 沒測。
- 真實使用時 Claude Code 對組合指令（`cd` 加重導向、`$(...)`）一律要人工核准，子 agent 會常停下來；可以考慮在 skill 建議用 `--permission-mode auto` 開子 agent。
- 想再進一步可以參考 cmux 的 Feed：把 `PermissionRequest` hook 導進 panex，在側欄直接核准。

## 2026-10-22 — 終端機失去焦點時不畫游標（已改回）

**變更**
- `terminal.ts` 的 xterm 選項加 `cursorInactiveStyle: "none"`。原本預設是 `outline`：視窗或終端機失去焦點時，游標畫成空心框。
- 測試實例截圖：有焦點時是實心方塊，失去焦點時不畫任何東西。

**為什麼**
- 使用者截圖看到 Claude Code 輸入框第一個字「發」被一個黑框框住，Windows Terminal 沒有。重現後確認那是 xterm 的空心游標：Claude Code 把真實游標停在輸入框插入點（方便輸入法），截圖工具一拿走焦點，xterm 就畫出空心框。Claude Code 自己的反白游標在 panex 裡顯示正常，跟它無關。Windows Terminal 失去焦點時本來就不畫游標。

**後續**
- 同日使用者要求改回，`cursorInactiveStyle` 回到 xterm 預設（失去焦點時畫空心框）。從沒發版過。之後若有人回報同樣的框，原因就是上面這段，處理方式先問使用者。

## 2026-10-22 — 拆分 `src/main.ts`（2715 行 → 22 個模組），每個檔案補上檔頭註解

**變更**
- 前端依原本的 `// ──` 區塊拆成 `main`（只剩啟動與後端事件）、`state`、`settings`、`types`、`util`、`config`、`session`、`terminal`、`agent`、`workspaces`、`render`、`input`、`actions`、`git-panel`、`settings-panel`、`search`、`links`、`rename`、`context-menu`、`close-ask`、`worktree-dialog`、`ssh-dialog`，最大的 `settings-panel.ts` 約 400 行。
- 其他模組會重新賦值的 9 個值改放在 `state.ts` 的 `S` 物件上；只有單一模組用的狀態留在原地，對外給 getter（`isGitOpen`、`isCapturing`、`configWritesPending`）；關窗前的存檔整理成 `flushForClose`。
- 搬移用腳本按行號切、自動產生 import，再用 `tsc` 收斂。逐行比對原檔與新檔（去掉 `export`／`S.`），除了上面列的刻意改動之外，沒有一行遺失、重複或改動。打包大小幾乎不變（585.8 → 586.4 kB），搜尋仍是獨立 chunk。
- 所有原始碼檔頂部都有說明它負責什麼的註解：新模組、`index.html`、`style.css`、`vite.config.ts`、測試、`lib.rs`、`git.rs`、`main.rs`、`build.rs`、`Cargo.toml`、`tsconfig.json`、`.gitignore`。不能寫註解、所以沒加的只有 `package.json`、`tauri.conf.json`、`capabilities/*.json`、`schemas/*.json`。
- 驗收：寫一份 CDP 腳本跑 32 個檢查點（還原與捲動歷史、打字、搜尋、Git 面板與 diff、新分頁／工作區、各種切換、agent 三種狀態、跳到需處理的分頁、關分頁與關視窗確認、改名、右鍵選單、worktree／SSH 對話框、設定頁與寫回 panex.json、側欄切換、縮放、關閉後存檔），拆分前後各跑多次；另外補兩條手寫接線的檢查（設定頁錄快捷鍵寫入 `panex.json`、從外部改 `panex.json` 後畫面套用），兩版結果相同。所有差異都能在兩個版本中各自重現（視窗焦點決定切過去時是否清掉狀態、git 徽章的時間差），沒有一個只出現在拆分後；5 次執行 0 個 JS 例外。`npm test`、Rust 16 個測試全過。
- 為了不跟同時在跑的 session 撞檔，在 `../panex-worktrees/split-main` 的分支上做，完成後合回 main。

**為什麼**
- 第一性分析第 4 項：多個 session 同時改同一個 2700 行的檔案容易互相干擾（曾發生 commit 帶走別人改動）；拆開後改一個功能只碰一個檔案，也更省讀取量。使用者要求每個檔案頂部都要有註解。

- 第二輪驗收（使用者要求「全部再驗一次」）：另一份腳本補 36 個檢查點，拆分前後結果完全相同、0 個 JS 例外：重開後自動 `claude --resume`（用假的 claude）、右鍵選單上移／下移／移到最上面／顏色、雙擊改名、雙擊分頁列開分頁、中鍵關閉、拖曳排序分頁與工作區、Git 面板的提交內容與重新整理、拖曳調 Git 面板與側欄寬度、實際建立 worktree、`StopFailure`、`SessionEnd`、Esc 中斷、shell 以錯誤碼結束後按 Enter 重啟、`exit` 關分頁、捲動歷史快照寫檔、連續按鍵快捷鍵、清除捲動歷史、透明度／Mica／預設 shell／視窗寬度寫回 `panex.json`、中英切換。長腳本裡有一次「建立 worktree 後 Ctrl+1 沒反應」，兩版都出現，用只做這幾步的小腳本兩版都正常，判斷是前面步驟湊出的時序，不是 bug。

**下一步**
- 沒有自動化驗到的：從檔案總管拖檔進來、Ctrl+點擊真的開出瀏覽器或編輯器、真的連 SSH、複製貼上（會動到使用者的剪貼簿）、macOS。請使用者實機試一下。
- 新增模組時記得：頂層只查 DOM、掛事件，不要在模組頂層呼叫別的模組（見 `overview.md`）。

## 2026-10-22 — Windows／Linux 關閉分頁預設改成 Ctrl+W（`d1e6475`）

**變更**
- `keys.ts` 的 `closeTab` 預設從 `ctrl+shift+w` 改成 `ctrl+w`（Mac 維持 `meta+w`），README 中英快捷鍵表同步。只跑過 `tsc`，沒在 App 實按。

**為什麼**
- 使用者要跟 Mac 一樣用 Ctrl+W 關分頁。代價：終端機裡 Ctrl+W（往回刪一個字）不再送進 shell／Claude Code；agent 跑到一半時仍會先跳確認框。

**下一步**
- 下次發版時實按驗一次 Ctrl+W 關分頁，並在 release notes 提醒這個行為變更。

## 2026-10-22 — 發佈 v0.4.1（真實環境驗收、VS Code 改走 CLI）

**變更**
- 使用者授權我自己驗收後直接發版。用測試實例搭配**真的 Claude Code** 驗收：
  - Claude 跑到一半按 Esc：Claude 停止並顯示「Interrupted」，側欄轉圈停止，改成「已中斷」。
  - Claude 在跑時關閉視窗：跳出確認框，按取消後視窗沒有關。
  - Claude 正常做完：側欄顯示完成和最後回覆的內容。
  - 輸入 `/exit`：`session.json` 裡的 `agentSession` 被清掉（SessionEnd 生效）。
- 真的 Ctrl+點擊：
  - 網址：Chrome 開出 Example Domain。
  - `note.txt`：用記事本打開。
  - `run.bat`：只在檔案總管裡標出來，沒有執行（陷阱 `ran.marker` 沒有產生）。
  - 選 VS Code 的路徑一開始走 `vscode://file/...`，VS Code 每次都跳「外部應用程式想要在 Code 中開啟…」確認框。修正（`e5b6392`）：改成先找 PATH 上的 `code`／`cursor`，用 `-g 檔案:行:欄` 開啟；找不到 CLI 才退回用網址開。修正後 VS Code 直接開檔，沒有確認框。
  - 測試開出的記事本、檔案總管、VS Code 視窗事後已關閉；Chrome 的 example.com 分頁留著沒動。
- 版號改成 0.4.1（`c2f4a13`）。`package-lock.json` 開頭的版本號也一起改了，`operations.md` 列的版本號檔案清單裡沒有它。推上 main 並推 tag `v0.4.1`，CI 兩個平台都建置成功。發布後，`releases/latest` 的 `.exe`、`.dmg` 連結都回 302，指向 v0.4.1。

**為什麼**
- 使用者說「你測就好，不要再問我。測好後，發新版到 github」。

**下一步**
- 使用者要裝 v0.4.1，並在 panex 按一次「啟用」：一方面補上兩個新 hook，另一方面把 hook 從 `target/test-build/panex-cli.exe` 改回指向安裝版的路徑。
- 值得歸檔、還沒歸檔的雷：①`vscode://` 網址會觸發 VS Code 的確認框；②測試實例覆寫 `USERPROFILE` 會起不來；③Git Bash 會把 `/exit` 這類開頭是 `/` 的參數轉成路徑（`MSYS_NO_PATHCONV=1`）；④`operations.md` 的版本號檔案清單要補上 `package-lock.json`。

## 2026-10-22 — 發佈 v0.4.3（hooks 自動寫入），本機更新

**變更**
- 版本改成 0.4.3，推 tag，CI 兩個平台成功後發布；`releases/latest/download` 兩個檔名都轉到 v0.4.3，下載的安裝檔 SHA-256 與 GitHub 記錄一致。
- 本機更新沿用上次的排程器腳本，另外在重開 panex 後把 `settings.json` 裡 panex-cli 的路徑寫進 log，確認 `hooks::ensure` 真的把 hooks 改回正式路徑。

**為什麼**
- 使用者要求發版並更新本機，讓 hooks 不必按「啟用」就修好。

**下一步**
- 重開後看 log：版本應為 0.4.3，hooks 應指向 `%LOCALAPPDATA%\panex\panex-cli.exe`。

## 2026-10-22 — Claude Code hooks 改成啟動時自動寫入，不再詢問

**變更**
- `hooks::ensure` 在 `setup` 時呼叫：正式安裝的 panex（release build 且 identifier 為 `dev.panex.terminal`）發現 hooks 缺少，或指向別的 panex-cli，就自動寫入；照舊先備份 `.panex-bak`、只替換含 `panex-cli` 的條目。debug build 與測試實例一律不寫。
- 移除啟動時的「啟用 Claude Code 通知？」對話框和 `agent.askToEnableHooks` 設定（schema、i18n、CSS 一起清掉）。側欄「啟用」按鈕保留，只在自動寫入失敗（例如 settings.json 壞掉）時出現。
- `hooks.rs` 拆出 `status_at`／`install_at`／`may_write` 並加 4 個測試：只有正式版會寫、保留其他 hooks 並把舊的 panex 條目換掉而不是重複加、檔案不存在時建立、檔案壞掉時不動。Rust 測試共 16 個。
- 測試實例實測：啟動後沒有對話框，使用者真正的 `settings.json` 前後 SHA-256 相同。
- `boundaries.md`、`overview.md`、README 兩版（功能、隱私、Claude Code 通知、FAQ、解除安裝）同步改寫。

**為什麼**
- 使用者裁定 hooks 是必要功能，不要再徵求同意。同時這也修好「hooks 被指到別的位置就一直壞著」的問題：新版每次啟動都會把它們改回自己這份安裝。

**下一步**
- 要發 0.4.3 並更新本機，使用者的 hooks 才會自動從 `target\test-build` 改回正式路徑，同時補上 0.4.1 新增的兩個 hook。

## 2026-10-22 — 發佈 v0.4.2，本機更新

**變更**
- 發版前兩組測試全過（前端 6、Rust 12）。版本改成 0.4.2（`chore: bump to 0.4.2`），推 tag `v0.4.2`，CI 兩個平台都成功，換上發布說明後發布；`releases/latest/download` 的 `.exe`、`.dmg` 都回 302 指向 v0.4.2。
- 內容：關閉分頁／工作區前先確認、`validSessionId` 拒絕 `-` 開頭、遷移測試。
- 本機更新：panex 一關，在裡面跑的 Claude Code（包括執行更新的這個 session）就會中斷，所以用排程器（`schtasks`）在 panex 外跑腳本：強制結束已安裝的 panex（正常關閉會停在「還有 agent 在工作」的確認框）→ `setup.exe /S` → 重開 panex，每步寫進 log。

**為什麼**
- 使用者要求 commit 全部、發新版並在本機安裝，並授權「幫我做到好」。

**下一步**
- 重開後確認 log 與 `panex.exe` 版本是 0.4.2。
- hooks 仍指向 `target\test-build\panex-cli.exe`，要使用者在新版側欄按「啟用」改回正式路徑。

## 2026-10-22 — 補上遷移與輸入檢查的測試

**變更**
- Rust（`cargo test`，12 個）：`session.rs` 測 v0.1 扁平分頁轉工作區（id、標題顏色、active、壞 id 丟棄、備份、轉完再讀一致）、現行格式所有欄位來回不掉、壞檔或沒檔從空白開始、`valid_id`。`config.rs` 測 v1 快捷鍵改名（含 `cycleTabPrev`、只跑一次、備份）、改名目標不重複、v2 檔不動、v0.1 settings 對應、`read` 的 BOM／空白／非物件、`config_set` 只改單一鍵且清空殼、壞檔拒寫。為了能指定路徑，`migrate_v1_bindings`／`config_set` 拆出 `_at(&Path)` 版本，行為不變。
- 前端（`npm test`，6 個，Node 內建 `node --test`，沒有新增依賴）：`validSshTarget`、`validSessionId`、`squeezeBlankRuns` 從 `main.ts` 搬到沒有副作用的 `src/sanitize.ts`，測試在 `tests/`。
- 順手修正：`validSessionId` 原本接受 `-` 開頭（例如 `--dangerously-skip-permissions`），會變成 `claude --resume` 後面的另一個選項；改成第一個字必須是英數字。
- 故意改壞 v1 工作區 id 與 `cycleTabPrev` 對應，兩個測試都會失敗，改回後全過。

**為什麼**
- 第一性分析的第 3 項：遷移寫錯會靜默洗掉使用者資料，是全專案風險最高、又完全沒測試的地方；之後要拆 `main.ts` 也需要安全網。

**下一步**
- 測試跑法已歸檔進 `operations.md` 的「單元測試」，發版步驟加上「先跑測試」。CI 刻意不跑：每次 push 都要從零編 Rust，遷移又很少改，不划算。
- 刪掉 `src/pty.rs`：第一個 commit 就混進來的 0 位元組空檔，沒有任何地方引用。

## 2026-10-22 — 關閉分頁／工作區也先確認

**變更**
- 使用者主動關閉的路徑（Ctrl+Shift+W、分頁 ×、中鍵、右鍵「關閉分頁／其他／右側」、工作區 ×、中鍵、`closeWorkspace` 與右鍵各項）改走 `askCloseTabs`：其中有 agent 在這一輪中（`workingTabs()`）就沿用關視窗的對話框。`pty-exit` 代碼 0 的自動關閉不經過確認（程序已經結束）。原本的 `closeWorkspaces` 沒人用了，已刪。
- 對話框內文改成依情境填入：關視窗沿用「重開會自動接回」；關分頁是「不會自動接回對話」（分頁關掉，接回紀錄也跟著沒了）。沿用設定 `agent.confirmCloseWhileRunning`，設定頁、schema、README 兩版的說明一起改。
- 測試實例＋CDP 實測 8/8：執行中按 × 會問、取消保留、Ctrl+Shift+W 會問、確認後關閉；等你回應的那一輪中關工作區會問；閒置直接關；設定關掉直接關；關視窗的對話框文字與「仍要關閉」照舊。

**為什麼**
- 第一性分析的「不丟狀態」缺口：只擋了關視窗，Ctrl+W 誤關一個跑著 agent 的分頁反而損失更大（不會自動接回）。

**下一步**
- 已 commit（`78a2998`）並推上 main，還沒發版。
- 建置時遇到另一個程序在跑 `rustup update`，工具鏈裝到一半，`rustc` 暫時消失，tauri-cli 會在 `rustc -vV` 的 `unwrap` panic。等它跑完就好；另外 PowerShell 5.1 會吃掉 `cargo tauri build … -- --profile` 的 `--`，要改用 Bash 建置。

## 2026-10-22 — agent 工作中關閉前先確認

**變更**
- 新增 `fbe769a`：在 `onCloseRequested` 裡，只要有分頁「執行中」，或在這一輪中等你回應（狀態是 `attention` 且 `runStart` 還在），就先 `preventDefault`，跳出對話框列出這些分頁。按「仍要關閉」會先存檔再 `win.destroy()`；按「取消」或 Esc 就不關。焦點預設停在「取消」上，免得原本要給終端機的 Enter 把視窗關掉。macOS 的 Quit 也會走關閉視窗這條路，所以一樣會問。
- 新設定 `agent.confirmCloseWhileRunning`（預設開，設定頁「終端機」也能切換）；schema、i18n、README 兩版同步更新。
- 測試實例實測：對測試行程送 `CloseMainWindow()`，有 agent 在跑時會出現對話框且行程沒結束；Esc、取消都不會關；「仍要關閉」會結束行程，且 `session.json` 有寫入；閒置時直接關閉。

**為什麼**
- 和使用者用第一性原理討論 orca 的背景常駐程式後的決定：「關閉 App 時 agent 正在工作」機率低、損失小（`--resume` 能接回對話，損失的只有正在做的這一輪），不值得為此加一個常駐背景程式（違反「不用時零成本」）。所以只用確認對話框擋掉最常見的誤關。

**下一步**
- 單獨關掉一個正在跑 agent 的分頁（Ctrl+W）還不會詢問；有需要再加。

## 2026-10-22 — 側欄狀態不再卡住、捲動歷史搜尋、Ctrl+點擊連結

**變更**
- 側欄狀態（`c40f478`）：hooks 改成接五個事件，新增 `StopFailure`、`SessionEnd`。`StopFailure` 時顯示藍點加 API 錯誤原文；`SessionEnd` 時清掉「執行中」和接回紀錄；分頁在「執行中」時按 Esc 或 Ctrl+C，改顯示「已中斷」；shell 提示符回來時，如果還卡在「執行中」也一併清掉。README 兩版的 hook 清單同步更新。
- 捲動歷史搜尋（`59a922b`）：`find` 動作預設 Ctrl+Shift+F（mac 是 ⌘F），搜尋框在終端機右上角，打字就逐字搜尋，Enter／Shift+Enter 跳下一個／上一個，Esc 關閉並把焦點還給終端機。`@xterm/addon-search` 拆成獨立 chunk，第一次搜尋時才載入。只有焦點在搜尋框時，Esc 才會被攔下；焦點在終端機時，Esc 照常送給程式（用來中斷 Claude）。
- 可點擊的連結（`2bbae96`）：按住 Ctrl（mac 是 ⌘）點擊才會開，單純點擊還是選取文字。網址用 `@xterm/addon-web-links`。檔案路徑由自寫的 link provider 比對，相對路徑以分頁的 cwd 為準，用 `links_resolve` 確認檔案存在才標成連結；SSH 分頁不處理檔案路徑。新增 `src-tauri/src/links.rs`：Windows 用 `ShellExecuteW`（`windows-sys` 本來就在依賴樹裡，只是補上 features），不經過 shell；只開 http(s) 網址；可執行檔（.exe、.bat、.ps1 等）只在檔案總管裡標出來，不會執行；網路路徑（`\\server\...`）完全不去探測。新設定 `terminal.openFilesWith`（`system`／`vscode`／`cursor`，在設定頁「終端機」），選編輯器時用 `vscode://file/...:行:欄` 開檔並跳到行號。
- README 兩版：搜尋與連結加進功能列表，把「搜尋捲動歷史」從投票清單移除（`78c3b51`）。
- 測試實例＋CDP 實測：用 `panex-cli` 模擬 hook，狀態轉換全部正確；搜尋的筆數、上下跳、無符合、Esc 關閉都正常，且一開始沒有載入 chunk；滑鼠移到連結上的偵測（含行號、結尾句點、不存在的檔案、`v1.2.3` 不被誤判）、拒絕危險輸入（`file:`／`javascript:`／`ms-settings:`、相對路徑、網路路徑）、設定頁寫回 `panex.json` 都驗過。**沒有實際點開任何連結**，因為點下去會在使用者桌面開出視窗。

**為什麼**
- 第一性原理分析後，使用者同意的優先順序：AI 終端機的瓶頸是人的注意力和驗收，所以先修狀態信號的正確性（Claude Code 官方文件寫明使用者中斷時 `Stop` 不會觸發，API 錯誤觸發的是 `StopFailure`），再做搜尋與連結，縮短驗收流程。

**影響檔案**
- `src-tauri/src/hooks.rs`、`src-tauri/src/bin/panex-cli.rs`、`src-tauri/src/links.rs`（新增）、`src-tauri/src/lib.rs`、`src-tauri/Cargo.toml`／`Cargo.lock`
- `src/main.ts`、`src/keys.ts`、`src/i18n.ts`、`src/style.css`、`index.html`、`schemas/panex.schema.json`、`package.json`
- `README.md`、`translations/README.zh-Hant.md`

**下一步**
- 使用者的 `~/.claude/settings.json` 在 10:19:42 被加進 `StopFailure`、`SessionEnd`（指向 `target/test-build/panex-cli.exe`），**原因沒查清楚**：可能是本 session 的測試實例，也可能是同時在跑的另一個 session。已經問使用者要保留還是還原，還在等回覆。
- 請使用者實機確認：Ctrl+點擊網址、檔案、`.exe`（應該只在檔案總管裡標出來）、選 VS Code 時是否跳到行號；在真的 Claude Code 裡按 Esc，側欄是否顯示「已中斷」。
- 還沒發版。剩下的建議：分割窗格、Codex 等其他 agent 的 adapter、量測側欄掃描光帶的耗用。

## 2026-10-22 — 發佈 v0.4.0（Git 面板、SSH、彩色 emoji）

**變更**
- 唯讀 Git 面板（`8319574`）以 fast-forward 合併進 main，刪掉本機的 `feat/git-panel`（這個分支沒推上 GitHub 過）。版號改成 0.4.0（`1458ed3`），推上 main 並推 tag `v0.4.0`。CI 兩個平台都建置成功，換上發布說明後發布。`releases/latest` 的 `.exe`、`.dmg` 兩個連結都回 302，指向 v0.4.0。
- 這一版包含 v0.3.1 之後的所有功能：Git 面板與側欄徽章、SSH 連線、終端機彩色 emoji、字型下拉選單、可改綁的換行鍵、側欄狀態行。新功能多，所以升 minor 版號。
- `operations.md` 的「發布 release」改成目前實際的流程（推 tag → CI 建草稿 → 發布）。

**為什麼**
- 使用者要求合併、推送並發新版。

**下一步**
- 使用者自己的機器還是舊版，要裝 v0.4.0 才用得到 Git 面板。

## 2026-10-22 — 唯讀 Git 面板＋側欄 git 徽章

**變更**
- 右側新增可收合的 Git 面板（`toggleGitPanel`，預設 `ctrl+shift+g`／mac `meta+shift+g`，上方列右側也有按鈕）：分支與 upstream 同步狀態、已暫存／變更（含未追蹤）檔案、最近 30 筆提交（未推送的有藍點）。點檔案或提交在終端機區上方開 diff 檢視，Esc 或切分頁就關；agent 送出 attention 時也會自動關掉，免得提示被蓋住。
- 側欄分支後面加 `↑n`（未推送）`↓n`（上游較新，上次 fetch 的結果）`●n`（未提交）。
- `git.rs` 新增 `git_status`／`git_diff`／`git_log`／`git_show`（async＋spawn_blocking、`--no-optional-locks`、輸出有上限）；`git_branch` 改用共用的 `repo_root`。
- 測試實例實測：各種檔案狀態（M／A／D／R／二進位／未追蹤檔與資料夾）、未推送標記、非 repo／空 repo／SSH 分頁的訊息、輸入指令後的 prompt 刷新、`panex-cli` 送 Stop 後的刷新、重開後面板狀態保留都正確。用 CDP Network 監看 IPC：面板開著閒置 20 秒是 0 次呼叫，每個 prompt 只有 1 次 `git_status`＋1 次 `git_branch`。

**為什麼**
- 使用者想在 panex 內像 VS Code 原始檔控制那樣看到哪些已改、未 commit、未 push，並能看 diff 與提交內容；同時明確要求資源占用最小。所以只做唯讀、不輪詢不 watch，靠既有事件（prompt、hook Stop、focus）觸發；操作類（stage／commit／push）與完整檔案樹經討論後不做。
- 這台 Git for Windows（`core.autocrlf=true`）的 `git diff`／`git status` 會對每個檔案往 stderr 印 CRLF 警告；只讀 stdout 不讀 stderr 會在檔案多時塞滿管道而卡住，所以 `git_capped` 另開執行緒讀 stderr，並加 `-c core.safecrlf=false`。

**影響檔案**
- `src-tauri/src/git.rs`、`src-tauri/src/lib.rs`
- `src/main.ts`、`src/keys.ts`、`src/i18n.ts`、`src/style.css`、`index.html`、`schemas/panex.schema.json`

**下一步**
- Claude Code 一輪做很久時，中途改的檔案要等 `Stop` 才反映；若使用者覺得不夠即時，可考慮加 `PostToolUse` hook（需要使用者重按「啟用」寫入 settings.json）。
- 使用者實際用一陣子後，確認大型 repo 每個 prompt 跑一次 `git status` 的負擔是否可接受。

## 2026-10-22 — 換行快捷鍵改成設定頁可調

**變更**
- 新增動作 `insertNewline`（分類「編輯」，預設 `ctrl+enter`），可在設定頁「快捷鍵」比照其他動作改綁，也能改成 `shift+enter`（原本的按鍵合法性檢查只收 Ctrl/Alt/Win 組合，特別放行 `shift+enter` 這個例外）。觸發時送出 `ESC CR`（和 Alt+Enter 送的序列一樣），Claude Code 等會收成插入換行而不是送出。
- 原本寫死在 `isWindows` 分支裡、只認 Ctrl+Enter 的 `attachCustomKeyEventHandler` 移除，改走 `runAction("insertNewline")`，所以 mac 使用者原則上也能自行綁一組（預設沒綁，`mac: null`）。
- 這段改動原本是獨立改的，過程中被同一台機器上另一個同時在跑的 session 的「SSH 連線」commit（`20420cb`）一起帶進去 push 了，commit 訊息沒提到這件事，這裡補記。
- 測試實例實測：預設 Ctrl+Enter 送 `ESC CR`、Enter 送 `\r`；在設定頁改綁成 Shift+Enter 後，Shift+Enter 送 `ESC CR`、Ctrl+Enter 變回送 `\r`，`panex.json` 正確寫入 `shortcuts.bindings.insertNewline`。「Claude Code 收到 `ESC CR` 真的換行」只在早先同一個改動下用真的 Claude Code 畫面確認過一次，這次改綁後沒有再用真的 Claude Code 複驗。

**為什麼**
- 使用者在 Windows Terminal 習慣用 Ctrl+Enter 換行，搬來 panex 後這個鍵變成直接送出；原本寫死處理掉之後，使用者接著問「這個也能在設定頁配置嗎」，所以比照其他快捷鍵的模式做成可調動作而不是寫死行為。

**影響檔案**
- `src/keys.ts`（新增 `insertNewline` 這個 `ActionDef`）
- `src/main.ts`（移除 `attachCustomKeyEventHandler` 分支、`runAction` 加 case、按鍵合法性檢查放行 `shift+enter`）
- `src/i18n.ts`、`schemas/panex.schema.json`

**下一步**
- 找機會用真的 Claude Code（不是記位元組的小程式）確認改綁後的按鍵一樣會換行，而不是只驗證送出的位元組對。

## 2026-10-22 — SSH 連線

**變更**
- ⌄ 選單最下面新增「SSH 連線…」，也可以綁快捷鍵（`newSsh`，預設沒有綁）。點了會開對話框，主機清單來自 `~/.ssh/config` 的 `Host`，會跟著 `Include` 讀，略過萬用字元和行尾註解；也可以手打 `帳號@主機:埠號`。每個連線開一個新工作區。
- 分頁裡直接跑系統的 `ssh`（`src-tauri/src/ssh.rs`），分頁的 shell 設為 `"ssh"`，`session.json` 的分頁多一個可省略的 `ssh` 欄位，所以舊檔不必轉換。主機字串會變成 ssh 的參數，前後端都會檢查格式：不能用 `-` 開頭，只允許主機、帳號、埠號會用到的字元；另外在主機前面加 `--`。
- SSH 分頁不記錄 cwd（遠端路徑對本機沒有意義，免得新分頁或 git 分支誤用）。斷線時顯示「連線已中斷，按 Enter 重新連線」。
- 測試實例實測：主機清單正確，錯誤格式會被擋，實際連上遠端主機、全螢幕 `top` 顯示正常，關掉再重開會自動重連，連不上的主機會顯示中斷提示。

**為什麼**
- 使用者要 SSH 功能。改用系統的 ssh、不內建 SSH 函式庫：金鑰、config、known_hosts、agent 都能照常沿用，panex 不碰密碼，沒在用時也不佔資源。

**影響檔案**
- `src-tauri/src/ssh.rs`（新增）、`pty.rs`、`session.rs`、`lib.rs`
- `src/main.ts`、`src/keys.ts`、`src/i18n.ts`、`src/style.css`、`index.html`、`schemas/panex.schema.json`

**下一步**
- 已 commit。
- 遠端 cwd 與 Claude Code 通知目前不支援，要做得另外設計。

## 2026-10-22 — 終端機彩色 emoji＋字型改下拉選單

**變更**
- 新增 `@font-face "panex emoji"`（`local()` Segoe UI Emoji／Apple Color Emoji／Noto Color Emoji）。`unicode-range` 只包含預設就是 emoji 的字元，另外加上 ⚠。改完後 ⚠ ✨ 會顯示成彩色，⏺ ✳ ⏸ ✔ 仍是單色、照樣跟著前景色變色。xterm 開啟 `rescaleOverlappingGlyphs`；啟動時先用 `document.fonts.load` 載入 emoji 字型，再呼叫 `clearTextureAtlas`。
- 交給 xterm 的字型字串改由 `termFontFamily()` 組成：最前面固定是 emoji 字型，接著是使用者選的字型，再補上中文備援字型和 `monospace`。
- 設定頁的字型欄位從手打 CSS 字串改成下拉選單，選項有「預設」、已安裝的等寬字型、「自訂…」，選「自訂…」時才顯示原本的文字框。舊的 `fontFamily` 值照樣能讀，不需要遷移。
- Rust 新增 `fonts::fonts_list`，用 `fontdb` 列出系統裡的等寬字型。只在第一次打開設定頁時掃描一次，閒置時沒有負擔。
- 測試實例實測：彩色 emoji、字型清單（14 個）、挑選字型、自訂、改回預設都能正確寫回 `panex.json`。測試中發現「自訂」選項的值原本用 `\u0000`，已修正。

**為什麼**
- 使用者 statusline 的 ⚠ 在 panex 裡是單色線條，在 Windows Terminal 裡是彩色 emoji，使用者要彩色版。原因是預設字型都沒有 ⚠，WebView2 自動挑了 Segoe UI Symbol 來畫。
- 字型原本要手打 CSS 字串，容易打錯。

**影響檔案**
- `src/main.ts`（`termFontFamily`、`fillFontPicker`、`FONT_CUSTOM`、`emojiFontReq`）、`src/style.css`、`index.html`、`src/i18n.ts`、`schemas/panex.schema.json`
- `src-tauri/src/fonts.rs`（新增）、`src-tauri/src/lib.rs`、`src-tauri/Cargo.toml`／`Cargo.lock`（`fontdb` 0.23）

**下一步**
- 尚未 commit。請使用者在自己的 panex 上確認 Claude Code 畫面：⚠ 是否為彩色、狀態圓點的顏色有沒有受影響。

## 2026-10-22 — 側邊欄狀態顯示改版（執行中／需回應／完成）

**變更**
- 原本三種狀態都只靠整列淡底色區分（執行中底色太淡，選中時又被 active 底色蓋掉，幾乎看不出來）。改成每列有明確的狀態列：執行中＝轉圈圖示＋「執行中…」＋右側即時計時（每秒更新）；需要回應＝藍點＋通知內容，仍保留淡藍底讓它跟單純在跑的列分開；完成＝綠勾＋這一輪花了多久。執行中另外在卡片底部加一道左右掃動的光帶。
- 計時：`Tab` 新增 `runStart`（本輪開始時間）/`runMs`（上一輪耗時），從送出提示到完成都算，中途等待權限核准不會被歸零。計時器只在畫面上有「執行中」列時才跑 `setInterval`，沒有就自己清掉，不常駐背景。
- 系統開啟「減少動態效果」時，轉圈與掃描光帶都會停住。

**為什麼**
- 使用者反映側邊欄狀態「不太清楚與明白」，希望比照 cmux 的清楚度但不要原樣抄，要有 panex 自己的特色（計時是 cmux 沒有的）。

**影響檔案**
- `src/main.ts`（`stateLine`、`fmtDuration`、`startElapsedTimer`、`wsStatus`、`notify`、`Tab` 型別）
- `src/style.css`（`.t-state`、`.s-ico`、`.t-time`、`.t-scan` 相關樣式）
- `src/i18n.ts`（新增「執行中…」「已執行時間」「這一輪花的時間」）

**下一步**
- 尚未用測試實例實機截圖確認三種狀態的視覺效果與光帶動畫速度，使用者看過後可能要再微調。

## 2026-10-21 — 發佈 v0.3.1（自動接回 Claude Code）

**變更**
- 提交 `03ba09c`（自動接回、拿掉提示列／側欄 ↻）與 `0f657b2`（版本號 0.3.1），推上 main 並推 tag `v0.3.1`，由 CI 同時建 Windows `.exe` 與 macOS `.dmg` 到草稿 release；補上發佈說明後手動發布，兩個下載連結實測回 302 → 200。
- 設定頁左下角顯示版本號（`7eef377`）一併進入此版。
- 使用者機器：先解除安裝舊版（保留資料）再裝本機建置的新版。

**為什麼**
- 使用者要求把「重開後自動接回」發成新版。

**下一步**
- 提交前務必先 `git checkout src-tauri/Cargo.toml`：在 Windows 跑 `cargo tauri build` 時，tauri CLI 會依 Windows 設定把 `tauri` 依賴的 `macos-private-api` feature 自動刪掉（`tauri.macos.conf.json` 才有 `macOSPrivateApi`），這個改動不能提交，否則 macOS 版建置會壞。
- 使用者的 `~/.claude/settings.json` hooks 目前指向測試實例的路徑（`target/test-build/panex-cli.exe`），不是正式安裝的路徑；要使用者開新版 panex 按一次「啟用」改回來（規定只能由使用者按鈕寫入，我沒有動）。
- 發版流程已改成「推 `v*` tag → CI 建兩平台 → 補說明並發布草稿」，`operations.md` 的「發布 release」段還是舊的手動流程，待更新。

## 2026-10-20 — macOS 版：可編譯打包、平台預設字型／快捷鍵、視窗大小設定

**變更**
- 可在 Mac（Apple Silicon）編譯打包：`notify` 開 `macos_kqueue`（原本 `default-features = false` 把 macOS 後端也關了，編不過）；新增 `tauri.macos.conf.json`（`app`/`dmg`、`macOSPrivateApi` 讓透明視窗生效、把 `panex-cli` 放進 `Contents/MacOS/`）；Cargo 以 macOS 專屬依賴開 `macos-private-api`。
- cwd 回報：zsh 用 ZDOTDIR 包一層（`<app data>/shell/zsh/`，各檔先 source 使用者原檔，`.zshrc` 還原 ZDOTDIR 並掛 precmd 送 OSC 9;9）；bash 用 `PROMPT_COMMAND`。macOS `/etc/zshrc` 會在 ZDOTDIR 還是我們的時候把 HISTFILE 指過來，`.zshrc` 先改回去（測試時踩到，歷史檔曾寫錯位置）。
- 平台預設：字型（Windows 字型在 Mac 不存在時 xterm 量錯字寬、字距被拉開）；快捷鍵 `ActionDef.mac`，⌘ 取代 Ctrl（⌘T/⌘W/⌘N/⌘1–9/⌥1–9、工作區 ⌘↓/⌘↑、分頁 ⌘→/⌘←（使用者指定））；Mac 上 ⌘V 走原生 Edit 選單（WKWebView 讀剪貼簿會跳權限提示）、Ctrl+C/V 一律給終端機；顯示改 ⌃⌥⇧⌘；Mac 版說明文字用 i18n 的 `MAC` 對照表。
- macOS 自訂選單：拿掉 Window › Close（會搶 ⌘W），Quit 改成關視窗以觸發存 scrollback。
- 視窗大小：預設 1400×820（使用者指定），設定頁「外觀」可改寬高（立刻 `setSize`，需 `core:window:allow-set-size`）或「用目前大小」；存 `app.windowWidth/Height`，啟動時由 `config::apply_window_size` 套用並縮到螢幕內，window-state 不再還原大小（只還原位置）。
- 開啟時若 hooks 未啟用就跳對話框（啟用／以後再說／不用了），「不用了」存 `agent.askToEnableHooks: false`。焦點刻意放在對話框本身而不是「啟用」：測試時連兩次在開啟後幾秒被寫入，判斷是使用者打給終端機的 Enter 觸發了已取得焦點的按鈕；改完後 Enter 不會寫入。測試實例用 `HOME` 指向 scratch，沒碰使用者的 `~/.claude/settings.json`。
- 已用測試實例（scratch `XDG_CONFIG_HOME`、`PANEX_PIPE_NAME=/tmp/panex-t.sock`）實測：字型、cwd、通知、工作階段還原、⌘, ⌘T ⌘W、視窗大小即時套用。

**為什麼**
- 使用者想在 Mac 上裝；並要求字型、快捷鍵依平台不同，視窗預設大一點且可調。

**下一步**
- 已 commit（6a4cc56、CI 修正 0091714），tag v0.3.0；新增 `.github/workflows/release.yml`：推 tag 就在 windows-latest／macos-latest 建置並附到草稿 release，發布草稿仍手動。v0.3.0 已由 CI 建置兩平台並發布（Windows 由 CI 編譯通過，執行面仍未在 Windows 實測）。推 workflow 檔需要 gh 權杖有 `workflow` scope。本機打包 macOS 要用系統的 `/usr/bin/xattr`（pyenv 的 xattr 不支援 `-r`，ad-hoc 簽章步驟會失敗）。
- Windows 端未實測：需在 Windows 建置確認 tauri-build 接受 macOS 專屬的 tauri feature、以及「不再記住視窗大小」這個行為改變使用者是否接受。
- 未做：Mac 版 GitHub release（未簽章，使用者第一次開要右鍵「打開」）、README 的 Mac 說明、fish shell 的 cwd 回報。測試實例的 session 寫在正式的 `~/Library/Application Support/dev.panex.terminal/`（這台 Mac 原本沒裝 panex）。

## 2026-10-21 — 恢復 Claude Code 改成重開後自動接回（拿掉按鈕）

**變更**
- 照 cmux 的做法：重開 panex 後，關閉時還在跑 Claude Code 的分頁，在第一次啟動 shell 時自動送 `claude --resume <id>`。`agentSession` 只在 Claude 執行期間保留，shell 回到提示符（或 shell 結束）就清掉，所以已正常退出的分頁不會被接回。
- 移除終端機下方的提示列（`#resume-bar`）、「恢復／略過」按鈕與相關樣式、字串；設定開關保留並改成「重開後接回 Claude Code」。README 兩版、`overview.md`、`operations.md` 同步。
- 用測試實例＋假的 `claude.cmd` 驗證：關閉時還在跑的兩個分頁各自在被打開時自動接回；跑完的分頁記錄被清掉、重開後不再接回；開關關掉就不自動接回；DOM 裡已沒有提示列。測試資料已清除。

**為什麼**
- 使用者要求「照 cmux 的做法，可以回復的重開後自己進到 claude code」；手動按鈕對每天更新 Claude Code 的流程多一步。

**下一步**
- 尚未 commit、未重新打包安裝；使用者的 panex 還是帶側欄 ↻ 與提示列的版本。
- 沒被打開的分頁不會自動接回（沿用 lazy spawn 以省資源）；若使用者希望一開 panex 全部接回，要另外決定（會一次啟動多個 Claude Code）。

## 2026-10-21 — 移除側欄的恢復標記 ↻（保留終端機下方的提示列）

**變更**
- 移除 `renderSidebar` 的 `↻` 標記、側欄點擊處理、`.t-resume` 樣式與相關字串；設定頁與 schema 的說明文字改成只提「終端機下方」。恢復提示列、設定開關、`agentSession` 記錄不變。README 兩版、`overview.md` 同步。

**為什麼**
- 使用者回報側欄的恢復只能恢復工作區的「第一個」可恢復分頁，無法一次恢復整個工作區，並要求整個移除。
- 曾試著改成恢復全部分頁：發現 ConPTY 會把同一個提示符回報兩次，背景分頁恢復後被誤判回「可恢復」；用去重修好，但使用者選擇直接移除，該改動未提交。

**下一步**
- 尚未 commit、未重新打包安裝；使用者的 panex 還是帶側欄 ↻ 的版本。

## 2026-10-20 — 一鍵恢復 Claude Code session（提示列＋側欄 ↻）

**變更**
- 事後加開關 `agent.resumeSession`（預設開；設定頁「終端機」、panex.json、schema 同步，`f1a27de`）。關掉只是不顯示，不刪已記的 id。用測試實例驗過開／關都即時生效並寫回設定檔。
- `panex-cli` 多帶 hook 的 `session_id`；前端存成每個分頁的 `agentSession`（`session.json` 新增選填欄位 `agentSession`），Claude 結束（下個 shell prompt）後在終端機下方顯示「恢復／略過」提示列，側欄工作區名稱旁顯示 `↻`。按恢復就把 `claude --resume <id>` 送進分頁。機制已歸檔在 `overview.md`。
- 用測試實例＋CDP＋`panex-cli` 模擬 hook 驗證：hook 進來時提示列隱藏、回到 prompt 後出現、按恢復真的啟動 claude、重開 panex 後仍顯示、略過會清掉 session 檔裡的 id。測試資料已清除。README 兩版同步。

**為什麼**
- 使用者每天更新 Claude Code 都要退出再重進；原本想的「當機後接回」場景太少見，改成涵蓋每日更新。

**下一步**
- 已 commit（0f12e57）、發佈 v0.2.0 release、使用者的 panex 已裝新版。注意：功能從安裝後的第一個 hook 才開始記錄，安裝前就在跑的 Claude Code 沒有 session id 可恢復（使用者以為壞掉，其實是沒資料）；可考慮後備方案讀 `~/.claude/projects/` 最新 session，但會依賴 Claude Code 內部檔案格式。
- 已知取捨：刻意結束的 session 也會一直顯示提示列，要按「略過」才消失；`--resume` 只在同一個專案目錄下找得到 session，tab 的 cwd 若已改掉會找不到。
- 「整批更新並恢復」尚未做，等使用者確認真的想要這個流程。

## 2026-10-20 — 一鍵 worktree、修復拖檔進終端機（排序改 pointer 事件）

**變更**
- 一鍵 worktree：`git.rs` 新增 `git_worktree_add`／`git_branches`，側欄右鍵與 `newWorktree` 動作開對話框（分支欄與起點欄皆為本機分支下拉）；建在 `<repo>-worktrees/`，複製 `worktree.copyFiles`、自動跑 `worktree.setupCommand`。schema 與 i18n 同步。機制已歸檔在 `overview.md`。
- 拖檔進終端機失效：上一輪為了讓排序可用把 `dragDropEnabled` 設成 false，同時殺掉了原生檔案拖放。改回預設 true，列表排序從 HTML5 拖曳改成 pointer 事件（`wireDrag`），拖入檔案由 `onDragDropEvent` 把路徑 paste 進目前分頁。雷已更正在 `boundaries.md`。
- 用測試實例驗證：建立（新分支／既有分支／被佔用報錯／非 git 目錄）、`.env` 複製與 setup 指令、縱向與橫向排序、點擊仍可切換。

**為什麼**
- 使用者要求 worktree 並要能帶 .env；回報 session 無法拖檔案與圖片進終端機（含 Claude Code）。

**下一步**
- 使用者的 panex 還是舊版：安裝會關掉他執行中的 panex（裡面有進行中的 Claude Code 分頁），要等他同意再裝。
- 真正從檔案總管拖檔：有一次真實 OLE 拖放成功把路徑貼進終端機，之後的自動化重試誤打到使用者桌面而中止（雷已記進 `operations.md`）。請使用者安裝後實測拖檔案與圖片檔。
- 新增 `[profile.test-build]`（不 LTO）加速驗證建置；錯誤訊息濾掉 git 的 `Preparing worktree` 進度行。

## 2026-10-20 — 還原後大片空白：還原時壓縮連續空行

**變更**
- `src/main.ts` 新增 `squeezeBlankRuns`，還原快照寫回 xterm 前把連續 3 行以上的空行壓成 2 行。機制與原因已歸檔在 `overview.md`「還原機制」。
- 已重新打包並靜默安裝；以使用者現有快照預演，兩個 Claude Code 分頁從 67 行縮到 20 行，其他分頁不變。

**為什麼**
- 使用者回報重開後有些 session 上方一大片空白：是 Claude Code 全螢幕介面墊在輸入框上方的空行被存進快照。

**下一步**
- 請使用者重開後確認空白消失；若 TUI 的空行帶有 SGR 底色（非純空白）就不會被壓到，到時再放寬規則。

## 2026-10-20 — 側欄顯示 git 分支、英文介面（含語言設定）

**變更**
- 側欄每個工作區在 cwd 下方多一行 `⎇ <分支>`：新增 `src-tauri/src/git.rs`（`git_branch` 直接讀 `.git/HEAD`，支援 worktree、detached 顯示 7 碼 hash），前端 `refreshBranch` 在每次 cwd 回報時重查（同分頁 1 秒節流），非 git 目錄整行不顯示。
- 英文介面：新增 `src/i18n.ts`（繁中原文當 key 的字典 + `translateDom`），`index.html` 以 `data-i18n*` 標記，`main.ts` 所有字串改走 `tr()`；設定「外觀」頁最上方新增「語言」（自動／English／繁體中文），存在 `app.language`，schema 同步。Rust 端的錯誤訊息（hooks.rs、config.rs）改成英文。README 兩版同步（移出投票清單、補功能條目）。
- 驗證用獨立測試實例 + CDP：英文介面各頁、語言來回切換、`git checkout` 後下個 prompt 分支更新、detached、離開 repo 隱藏，都正常；測試資料已清除。

**為什麼**
- 使用者要求把這兩項從投票清單提前做掉（英文介面為開源推廣所需，分支顯示對多 agent 並行最有用）。

**下一步**
- 已 commit（0f12e57）、發佈 v0.2.0 release、使用者的 panex 已裝新版。注意：功能從安裝後的第一個 hook 才開始記錄，安裝前就在跑的 Claude Code 沒有 session id 可恢復（使用者以為壞掉，其實是沒資料）；可考慮後備方案讀 `~/.claude/projects/` 最新 session，但會依賴 Claude Code 內部檔案格式。
- 沒做的：port 偵測、一鍵 worktree、搜尋捲動歷史、分割窗格。
- 從零編譯會遇到 rustc 崩潰，解法記在 `operations.md`。

## 2026-10-20 — 工作區狀態改底色（拿掉邊框）、側欄快捷鍵改 Ctrl+Alt+H

**變更**
- `.tab.st-attention/done/running` 原本的左側色條＋藍色外框拿掉，改成淡藍／淡綠／淡黃底色（比照 cmux），hover 稍加深；選中（`.active`）時仍用灰白底，狀態只剩 `.t-note` 文字色。
- `toggleSidebar` 預設鍵 `Ctrl+Shift+B` → `Ctrl+Alt+H`（`src/keys.ts`；每個動作只能綁一組，是替換不是新增）。
- 已重打包並靜默安裝；commit `435598d` 已推上。

**為什麼**
- 使用者再次指出狀態外框是 AI 味 border；要求側欄快捷鍵改 Ctrl+Alt+H。

**下一步**
- 請使用者實測底色與快捷鍵；若要選中時也看到狀態色，或舊鍵與新鍵並存，需再改。

## 2026-10-20 — 側欄收合按鈕、選中分頁樣式、拖曳插入線改用無邊框風格

**變更**
- 分頁列最左邊加側欄收合按鈕（`#sidebar-toggle`），點一下切換 `sidebarHidden`，與既有快捷鍵 `Ctrl+Shift+B` 行為一致；分頁列外包一層 `#topbar`。
- 側欄最大拖曳寬度 360→280px（使用者仍嫌寬，`main.ts` 的 `SIDEBAR_W.max`）。
- 選中分頁（`.htab.active`）樣式改了三次才定案：先是邊框＋底線＋白字，使用者說「AI 味的 border 風格」打回；改成純底色＋白字粗體，拿掉所有邊框／陰影／頂線。
- 拖曳排序時的插入線，原本側欄與分頁列都是實心藍色邊框（`box-shadow`），同樣被判定是 AI 味的樣式；改成插在項目縫隙間的一小段半透明白色短條（`::before`/`::after` 偽元素），不再用強調色邊框。
- 每次調整都重新 `cargo tauri build` 並靜默安裝到 `%LOCALAPPDATA%\panex`。

**為什麼**
- 使用者持續嫌側欄拖曳上限太寬；選中分頁原本太不明顯，調整後又被指出邊框／頂線是常見的 AI 生成樣式 tell，改走純色塊 + 柔和短條的方向。

**影響檔案**：`index.html`、`src/main.ts`、`src/style.css`

**下一步**
- 這些樣式改動和側欄收合按鈕都還沒 commit／push。
- 工作區「有 agent 需要處理」狀態的藍色外框（`.tab.st-attention`）還沒動；使用者若也覺得像 AI 味再調。

## 2026-10-20 — 側欄可拖曳寬度、拖曳排序修復、圖示改 SVG、快捷鍵提示預設關

**變更**
- 側欄右緣加拖曳把手（`#sidebar-resizer`）：寬度 160–280px（520、360 都被嫌太寬）、存 `localStorage` 的 `panex.sidebarWidth`、雙擊還原 220px。
- 側欄工作區與分頁列的拖曳排序原本程式就有，但在 Windows 完全沒反應：`tauri.conf.json` 主視窗加 `"dragDropEnabled": false`（雷已記進 `boundaries.md`）。
- 側欄底部三顆按鈕的 `＋`／`⌄`／`⚙` 文字符號改成內嵌 SVG，按鈕改 `inline-flex`。使用者回報「1 個 icon 跑版」，但截圖太小、沒確認是哪顆，也沒確認修好沒，屬預防性處理。
- 「快捷鍵提示」（按住 Ctrl／Alt 顯示編號）：`modifierHints` 預設改 `false`（schema 同步），設定面板「外觀」頁新增「快捷鍵提示」開關。原本只有 `panex.json` 的 `shortcuts.showModifierHoldHints` 能關。
- 重新 `cargo tauri build` 並靜默安裝到 `%LOCALAPPDATA%\panex`（第一個重裝時 panex 正在跑，安裝程式把它關掉）。

**為什麼**
- 使用者要側欄能拖曳、icon 跑版要修、Alt+Shift 的提示太吵要能關且預設關。

**下一步**
- 新版（含快捷鍵提示預設關、最大寬度 360）已打包安裝並推上 `698eeb6`；拖曳排序、寬度把手、圖示都還沒經使用者確認，要請使用者開新版實測。
- 跑版圖示若仍存在，請對方提供整排三顆按鈕的大張截圖再查。

## 2026-10-20 — 公開發佈到 GitHub + v0.1.0 release + README 改版

**變更**
- 建立公開 repo `firstfu/panex` 並推送：初始 commit `5f9269b`（全部原始碼）、README 改版 commit `68c98bd`。
- README 依 Liftoff 風格重寫（置中頂部、徽章、Why／Features／Performance／Privacy／Install／Configuration／FAQ／比較／投票清單／Build／Contributing），新增 `translations/README.zh-Hant.md`、`assets/`（icon、hero、shortcuts 截圖，用獨立測試實例的示範資料拍，不含使用者真實分頁）。
- 發佈 v0.1.0 release，附 `panex_0.1.0_x64-setup.exe`（用推上去的同一份原始碼重新打包）。下載連結實測 302。
- 公開前掃描個資：字型預覽的 `C:\Users\mis` 改為 `C:\Users\you`。
- 歸檔：`overview.md` 修正為工作區／分頁現況並加「專案狀態」、新增 `operations.md`（測試實例、重拍截圖、發布流程）、`boundaries.md` 加一條「公開 repo 混進私人路徑」。

**為什麼**
- 使用者要求公開到 GitHub，README 格式比照自己的 Liftoff 專案。

**下一步**
- 依 README「投票清單」：英文介面、搜尋捲動歷史、分割窗格、側欄 git branch／port、一鍵 worktree。

## 2026-10-20 — 改成 cmux 的兩層結構：側欄工作區 + 水平分頁

**變更**
- 側欄改列「工作區」，每個工作區上方一排水平分頁，每個分頁一個終端機。Ctrl+N 新工作區、Ctrl+T 在目前工作區新分頁（使用者指定）。
- session.json 改為 `{workspaces:[{id,title,color,tabs:[{id,shell,cwd,title}],active}], active}`；前端擁有版面、整份 `session_save`（結構變動立即存、cwd 變動 500ms 防抖、關窗前 flush）；`pty_spawn` 不再登記分頁；`tab_close` 只殺 PTY＋刪 scrollback，前端先存版面再呼叫。
- 遷移：舊 `{tabs,active}` 每個分頁變成一個單分頁工作區（工作區 id = `w`＋分頁 id 前 11 碼，名稱與顏色搬到工作區，分頁 id 不變所以 scrollback 對得上），先備份 `session.v1.json.bak`。panex.json `schemaVersion` 1→2 時把快捷鍵 id 一次改名（newTab→newWorkspace、nextTab→nextWorkspace…、cycleTabNext→nextTab），先備份 `panex.json.v1.bak`。
- 通知：分頁有自己的狀態點，工作區顯示其分頁中最緊急的狀態；跳到未處理會連工作區一起切。關掉工作區最後一個分頁會連工作區一起關；最後一個工作區關掉會自動開新的。
- `PANEX_PIPE_NAME` 環境變數可覆寫通知管道名稱（給測試實例用）。

**驗證**（獨立測試實例：identifier `dev.panex.terminal.test`、`XDG_CONFIG_HOME` 指 scratch、管道 `panex-test`，種子為使用者真實 session/config 的複本）
- 5 個舊分頁 → 5 個工作區，scrollback 還原；快捷鍵改名正確、schemaVersion 2，UI 寫入後仍為 2。
- 真實按鍵：Ctrl+T 同工作區多一個分頁（沿用 cwd）、Ctrl+N 多一個工作區、Ctrl+Shift+W 關最後一個分頁會關工作區。
- panex-cli 通知背景分頁：分頁藍點、工作區亮起並顯示訊息。重開後各工作區的選中分頁還原。

**為什麼**
- 測試改用獨立實例：之前直接在使用者的 panex 上測，重開會殺掉他正在跑的 agent，也可能關錯分頁。

## 2026-10-20 — 一個動作可綁多組快捷鍵

**變更**
- `shortcuts.bindings` 新增「陣列裡放陣列＝多組任選一組」（如 `"newTab": [["ctrl+n"], ["ctrl+t"]]`），字串與字串陣列（連續按鍵）維持 cmux 相容。
- 設定面板每組按鍵是一個 chip，滑過出現 × 可移除；列尾 ＋ 再加一組；衝突時只從別的動作拿走撞到的那一組。
- 移除「切回視窗自動給焦點」（造成 focus 事件無限迴圈；使用者裁定不需要）。
- 使用者設定：newTab 改為 Ctrl+N 與 Ctrl+T。實測真實按鍵兩組都能開新分頁。

**注意**
- Ctrl+T 在 Claude Code 是切換待辦清單，綁給 panex 後 Claude Code 收不到。

## 2026-10-20 — 設定面板改版

**變更**
- 設定面板改成左側分頁（外觀／終端機／快捷鍵／設定檔）＋右側內容；每列為「名稱＋一行說明」配右側控制項。
- 控制項：不透明度滑桿（填色軌道）、背景效果與預設 shell 改成分段按鈕、字型大小加減按鈕、開關取代核取方塊、字型欄位下方即時預覽。
- 快捷鍵頁：依「分頁／切換／編輯／檢視／設定」分組、可搜尋；按鍵畫成一顆顆鍵帽（面板唯一的擬物元素），錄製中整格變藍；固定操作（Ctrl+滾輪、雙擊、右鍵、中鍵）列在最後。
- 設定檔頁：路徑、用編輯器開啟、重新載入、快捷鍵寫法範例。

**為什麼**
- 刻意不用卡片堆疊與區塊小標，只用細分隔線；強調色只沿用 App 既有的「需要注意」藍。

## 2026-10-20 — 可自訂快捷鍵 + 仿 cmux 的 panex.json 設定檔

**變更**
- 設定改存 `~/.config/panex/panex.json`（舊的 app-data `settings.json` 自動搬遷後刪除），附 `panex.schema.json`，存檔 0.3 秒後即時套用；JSON 壞掉時沿用上次設定並跳出錯誤提示（可直接開檔）。
- 快捷鍵全部可改：設定面板點按鍵後直接錄新組合，衝突時自動從原動作移除並提示，每列可單獨恢復預設，另有「全部恢復預設」。檔案格式同 cmux `shortcuts.bindings`（含連續按鍵、取消綁定）。側欄編號提示、右鍵選單、shell 選單的按鍵標示都跟著綁定變。
- 新增設定：`terminal.scrollback`、`terminal.smartCopyPaste`、`shortcuts.showModifierHoldHints`；新動作 `openConfigFile`、`reloadConfiguration`（Ctrl+Shift+,）。
- 實測（release）：錄製 F2 → 衝突移除、寫檔只留覆寫值；手改檔案（改 opacity、加連續按鍵）即時生效；故意寫壞 JSON 出現錯誤提示且設定不變；Ctrl+K Ctrl+N 連續按鍵可用。

**為什麼**
- 按鍵用 `KeyboardEvent.code` 比對，換鍵盤配置也不會跑掉；錄製時要求 Ctrl/Alt/Win（F 鍵例外），避免綁到一般字元吃掉終端機輸入。
- 自己寫檔觸發的 reload 在寫入排隊中時略過，否則拖透明度滑桿時會被舊值拉回。

**下一步**
- 搜尋（Ctrl+Shift+F）、分割窗格。

## 2026-10-20 — 分頁改名／顏色／排序、cmux 對應快捷鍵、設定面板（透明度）

**變更**
- 分頁：雙擊、右鍵選單或 Ctrl+Shift+R 改名（清空＝回到自動名稱）；右鍵選單可標 8 種顏色（cmux 同名色）、上移／下移／移到最上、關閉其他／下方／上方；拖曳排序；中鍵關閉；按住 Ctrl 顯示分頁編號。名稱、顏色、順序存進 session.json。
- 快捷鍵依 cmux README 的配置對應到 Windows（⌘ → Ctrl／Ctrl+Shift，避開終端機常用的 Ctrl 單鍵）：Ctrl+1–8／9、Ctrl+PgUp/PgDn、Ctrl+Shift+PgUp/PgDn、Ctrl+Shift+B/K/U/R/W、Ctrl+=/-/0、Ctrl+滾輪、Ctrl+,。
- 設定面板（`settings.json`）：透明度 30–100%、背景效果（無／Mica／Acrylic）、字型大小與字型、預設 shell、游標閃爍；附快捷鍵表。視窗改為 `transparent: true`，背景由 `#terms`／側欄的 rgba 畫，xterm 背景全透明。
- 實測（release）：右鍵選單、雙擊改名、顏色、透明度 75% 真的透出後方視窗、Acrylic 毛玻璃生效、設定與 session 落檔。

**為什麼**
- 雙擊改名用手動偵測兩次點擊：第一下點擊會重繪側欄，原生 dblclick 的目標被換掉時不會觸發。
- cmux 參考碼只放 scratchpad、只看行為與按鍵，不抄 GPL 程式碼。

**下一步**
- 搜尋（Ctrl+Shift+F，@xterm/addon-search）、分割窗格。

## 2026-10-20 — v0.1 骨架：垂直分頁 + 通知 + 還原

**變更**
- 建專案（Tauri 2.12 + xterm.js 6 + portable-pty 0.9，前端純 TS + Vite 8）。context-kit 初始化。
- 垂直分頁（每頁一個 PTY）、預設 cmd、⌄ 選單可開 Windows PowerShell／PowerShell 7。
- agent 通知：`panex-cli` + named pipe；Notification＝藍、Stop＝綠、UserPromptSubmit＝黃（執行中）；視窗不在前景才發 toast＋閃工作列。側欄「啟用」按鈕寫入 Claude Code hooks。
- 還原：session.json + 每分頁 scrollback 快照；lazy spawn；single-instance、window-state。
- 實測：cmd/PowerShell、中文、OSC 9;9 cwd 追蹤正常；`Stop-Process -Force` 後重開分頁、cwd、scrollback 都回來，且沒有遺留 cmd/conhost；release 閒置 10 秒 panex+WebView2 CPU 0.03 秒；panex.exe 9 MB、安裝檔 2.2 MB。

**為什麼**
- 先做分頁不做分割窗格：通知與還原要有多個工作階段才有意義，分割窗格留到下一輪。
- scrollback 用 serialize 快照而非重播 raw bytes：TUI（Claude Code/Ink）重繪流換寬度重播會亂掉。
- `panex-cli` 獨立成 console 小程式：GUI exe 有 windows_subsystem 與 single-instance，不適合給 hook 呼叫。

**下一步**
- 分割窗格（窗格樹 + 存進 session）。
- 側欄顯示 git branch、監聽中的 port；一鍵建 worktree 開 agent。
- 驗證安裝版的 toast（dev 版受 AUMID 限制可能不跳）與安裝檔內含 panex-cli.exe（NSIS hook）。
- 分頁拖曳排序、重新命名。
