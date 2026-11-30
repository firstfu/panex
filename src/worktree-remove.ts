// 「關閉分頁並刪除 worktree」對話框（舊版整個工作區開在 worktree 裡的，也從工作區選單進來）：先列出刪掉會失去什麼（未 commit 的檔案、只在這個分支上的 commit、
// 還在工作的 agent），使用者確認後關掉開在那個資料夾裡的分頁，再用 `git worktree remove` 刪掉它，可選擇連分支一起刪。
// 主 checkout 不會出現在這裡（後端 git_worktree_info 會拒絕）。

import { invoke } from "@tauri-apps/api/core";
import { t as tr } from "./i18n";
import { type Tab } from "./types";
import { $ } from "./util";
import { activeTab, tabs } from "./state";
import { workingTabs } from "./agent";
import { inFolder } from "./groups";
import { closeTabs } from "./workspaces";
import { hideCtx } from "./context-menu";

/** 對應 git.rs 的 WorktreeInfo。 */
interface WorktreeInfo {
  path: string;
  repo: string;
  branch?: string | null;
  changes: number;
  unique: number;
}

export const wtRmEl = $("wt-rm");

const pathEl = $("wt-rm-path");
const warnEl = $("wt-rm-warn");
const branchRowEl = $("wt-rm-branch-row");
const branchEl = $<HTMLInputElement>("wt-rm-branch");
const branchLabelEl = $("wt-rm-branch-label");
const errEl = $("wt-rm-err");
const okEl = $<HTMLButtonElement>("wt-rm-ok");
const cancelEl = $<HTMLButtonElement>("wt-rm-cancel");

/** 對話框開著時的對象；undefined 表示還在查或查失敗。 */
let target: { info: WorktreeInfo; tab: Tab } | undefined;
/** 資料夾已經不在時的分頁：按鈕只關分頁，不呼叫刪除。 */
let gone: Tab | undefined;
/** 每次開啟加一，舊的查詢晚回來時不會蓋掉新的。 */
let openSeq = 0;

/** 要一起關掉的分頁：被選的分頁，加上任何工作區裡開在這個 worktree 資料夾裡的；同工作區的其他分頁（主 checkout）不動。 */
function tabsToClose(tab: Tab, path: string): string[] {
  const inside = [...tabs.values()].filter((t) => !t.ssh && inFolder(t.cwd, path)).map((t) => t.id);
  return [...new Set([tab.id, ...inside])];
}

/** 分頁開在 linked worktree 裡（分頁列標 (w) 的那些）：分頁右鍵選單提供刪除。 */
export function isWorktreeTab(tab: Tab): boolean {
  return !!tab.cwd && !tab.ssh && !!tab.worktree;
}

/**
 * 舊版的 worktree 工作區（整個工作區開在 worktree 裡）：工作區右鍵選單才提供「關閉工作區並刪除」。
 * 現在 worktree 是主工作區裡的 (w) 分頁，只要有一個分頁不在 worktree 裡就不算，免得連主 checkout 的分頁一起關。
 * 還原後還沒被看過的分頁也有 git 資訊（建立分頁時就讀），群組判斷是保險。後端會再確認一次。
 * @param ws 要判斷的工作區
 */
export function isWorktreeWs(ws: { tabs: string[]; group?: string }): boolean {
  return ws.tabs.every((id) => {
    const t = tabs.get(id);
    if (!t?.cwd || t.ssh) return false;
    return !!t.worktree || (!!ws.group && !inFolder(t.cwd, ws.group));
  });
}

/**
 * 開啟對話框並向後端查這個 worktree 的狀態；查到之前刪除鈕是停用的。
 * @param tab 被右鍵的分頁（以它的 cwd 找 worktree）
 */
export function openWorktreeRemove(tab: Tab) {
  hideCtx();
  const seq = ++openSeq;
  target = undefined;
  gone = undefined;
  pathEl.textContent = tab.cwd ?? "";
  warnEl.replaceChildren();
  branchRowEl.hidden = true;
  errEl.textContent = "";
  okEl.disabled = true;
  okEl.textContent = tr("刪除");
  wtRmEl.hidden = false;
  cancelEl.focus();
  invoke<WorktreeInfo>("git_worktree_info", { cwd: tab.cwd ?? "" })
    .then((info) => {
      if (seq !== openSeq || wtRmEl.hidden) return;
      target = { info, tab };
      pathEl.textContent = info.path;
      if (info.branch) {
        branchLabelEl.textContent = tr("一併刪除分支 {b}", { b: info.branch });
        // 分支上有別處找不到的 commit 就預設保留分支。
        branchEl.checked = info.unique === 0;
        branchRowEl.hidden = false;
      }
      okEl.disabled = false;
      update();
    })
    .catch((e) => {
      if (seq !== openSeq) return;
      if (String(e) !== "missing") {
        errEl.textContent = String(e);
        return;
      }
      // 資料夾已經被刪了（例如在 panex 外刪掉）：沒有東西可刪，只剩關掉分頁。
      gone = tab;
      warnEl.replaceChildren(Object.assign(document.createElement("li"), { textContent: tr("這個資料夾已經不在了") }));
      okEl.textContent = tr("關閉分頁");
      okEl.disabled = false;
      okEl.focus();
    });
}

/** 依目前的勾選重畫警告清單與按鈕；有任何會遺失的東西時按鈕改成「仍要刪除」，焦點留在取消。 */
function update() {
  if (!target) return;
  const { info, tab } = target;
  const busy = new Set(workingTabs().map((t) => t.id));
  const working = tabsToClose(tab, info.path).filter((id) => busy.has(id)).length;
  const warns: string[] = [];
  if (info.changes) warns.push(tr("{n} 個檔案的變更還沒 commit，刪除後找不回來", { n: info.changes }));
  if (info.unique && branchEl.checked && info.branch) warns.push(tr("分支 {b} 有 {n} 個 commit 不在其他分支上，刪掉分支就找不回來", { b: info.branch, n: info.unique }));
  if (working) warns.push(tr("{n} 個 agent 還在工作，會被中斷", { n: working }));
  warnEl.replaceChildren(...warns.map((w) => Object.assign(document.createElement("li"), { textContent: w })));
  okEl.textContent = warns.length ? tr("仍要刪除") : tr("刪除");
  (warns.length ? cancelEl : okEl).focus();
}

function closeDialog() {
  wtRmEl.hidden = true;
  target = undefined;
  gone = undefined;
  activeTab()?.term.focus();
}

/** 關掉分頁（shell 不能還在資料夾裡，Windows 會鎖住它），再刪 worktree；失敗時對話框留著顯示原因。 */
async function confirmRemove() {
  if (gone) {
    closeTabs(tabsToClose(gone, pathEl.textContent ?? ""));
    return closeDialog();
  }
  if (!target) return;
  const { info, tab } = target;
  okEl.disabled = true;
  errEl.textContent = "";
  closeTabs(tabsToClose(tab, info.path));
  try {
    await invoke("git_worktree_remove", {
      path: info.path,
      force: info.changes > 0,
      branch: branchEl.checked && info.branch ? info.branch : null,
    });
    closeDialog();
  } catch (e) {
    errEl.textContent = String(e);
    cancelEl.textContent = tr("關閉");
  }
}

branchEl.addEventListener("change", update);
okEl.onclick = () => void confirmRemove();
cancelEl.onclick = () => {
  cancelEl.textContent = tr("取消");
  closeDialog();
};
wtRmEl.addEventListener("mousedown", (e) => e.target === wtRmEl && cancelEl.click());
wtRmEl.addEventListener("keydown", (e) => {
  e.stopPropagation();
  if (e.key === "Escape") cancelEl.click();
});
