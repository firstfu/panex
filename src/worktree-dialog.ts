// The "new worktree" dialog: `git worktree add` from the current tab's repo, then a new tab in the
// current workspace (marked (w) in the tab bar), with copied files and the optional setup command.

import { invoke } from "@tauri-apps/api/core";
import { t as tr } from "./i18n";
import { $, newId } from "./util";
import { S, activeTab, tabs, workspaces } from "./state";
import { groupLead, groupMembers } from "./groups";
import { createTab } from "./terminal";
import { showTab } from "./workspaces";
import { saveSession } from "./session";
import { scheduleRender } from "./render";
import { hideCtx } from "./context-menu";

export const wtEl = $("wt");

const wtBranchEl = $<HTMLInputElement>("wt-branch");
const wtBaseEl = $<HTMLInputElement>("wt-base");
const wtErrEl = $("wt-err");
const wtOkEl = $<HTMLButtonElement>("wt-ok");
let wtCwd: string | undefined;
let wtWs: string | undefined; // workspace the new tab goes into

/** `git worktree add` next to cwd's repo, copying the files named in worktree.copyFiles; `reuse` returns one already there. */
export function addWorktree(cwd: string, branch: string, base: string | null, reuse = false) {
  const copyFiles = Array.isArray(S.rawConfig.worktree?.copyFiles) ? S.rawConfig.worktree.copyFiles : [".env", ".env.local"];
  return invoke<{ path: string; repo: string; copied: string[] }>("git_worktree_add", { cwd, branch, base, copyFiles, reuse });
}

/** The worktree.setupCommand to type into a new worktree's shell, if any. */
export function worktreeSetup(): string | undefined {
  const setup = S.rawConfig.worktree?.setupCommand;
  return typeof setup === "string" && setup.trim() ? setup.trim() : undefined;
}

interface WorktreeTab {
  path: string; // the worktree folder
  wsId: string; // workspace the tab goes into
  after?: string; // tab it goes right after (default: the end)
  title: string; // the branch
  copied: string[]; // files copied into the worktree, noted in the new tab
  input?: string; // typed into the shell once it starts
}

/**
 * A worktree gets a tab of its own in an existing workspace, not a sidebar entry; the tab bar marks it (w).
 * The caller shows or spawns it.
 * @returns the new tab
 */
export function openWorktreeTab(o: WorktreeTab) {
  const ws = workspaces.get(o.wsId)!;
  const tab = createTab({ id: newId(), shell: S.settings.defaultShell, cwd: o.path }, ws.id);
  tab.customTitle = o.title;
  tab.initialInput = o.input;
  if (o.copied.length) tab.term.write(`\x1b[90m${tr("已複製：{files}", { files: o.copied.join(", ") })}\x1b[0m\r\n`);
  const at = o.after ? ws.tabs.indexOf(o.after) : -1;
  ws.tabs.splice(at < 0 ? ws.tabs.length : at + 1, 0, tab.id);
  saveSession();
  scheduleRender();
  return tab;
}

/** Opens the dialog for the current tab's repo, or for `at` (a group's header: its main checkout). */
export function openWorktreeDialog(at?: { cwd: string; base: string }) {
  const tab = activeTab();
  wtCwd = at ? at.cwd : tab?.branch ? tab.cwd : undefined;
  // From a group's header the tab goes into the group's main workspace (the one open in the main checkout).
  wtWs = (at && groupLead(at.cwd, groupMembers(at.cwd))) || S.activeWsId;
  hideCtx();
  wtBranchEl.value = "";
  wtBaseEl.value = at ? at.base : tab?.branch ?? "";
  wtErrEl.textContent = wtCwd ? "" : tr("目前的工作目錄不在 git repo 裡");
  wtOkEl.disabled = false;
  wtEl.hidden = false;
  wtBranchEl.focus();
  // Existing branches as suggestions for both fields; typing a new name still works.
  $("wt-branches").replaceChildren();
  if (wtCwd) {
    invoke<string[]>("git_branches", { cwd: wtCwd })
      .then((list) => $("wt-branches").replaceChildren(...list.map((b) => Object.assign(document.createElement("option"), { value: b }))))
      .catch(() => {});
  }
}

function closeWorktreeDialog() {
  wtEl.hidden = true;
  activeTab()?.term.focus();
}

async function createWorktree() {
  const branch = wtBranchEl.value.trim();
  if (!wtCwd || !branch) return;
  wtOkEl.disabled = true;
  wtErrEl.textContent = "";
  try {
    const wt = await addWorktree(wtCwd, branch, wtBaseEl.value.trim() || null);
    wtEl.hidden = true;
    const wsId = wtWs && workspaces.has(wtWs) ? wtWs : S.activeWsId;
    if (!wsId) return;
    const cur = workspaces.get(wsId)?.activeTab;
    const tab = openWorktreeTab({ path: wt.path, wsId, after: cur && tabs.has(cur) ? cur : undefined, title: branch, copied: wt.copied, input: worktreeSetup() });
    showTab(tab.id);
  } catch (e) {
    wtErrEl.textContent = String(e);
    wtOkEl.disabled = false;
  }
}

$("wt-cancel").onclick = closeWorktreeDialog;
wtEl.addEventListener("mousedown", (e) => e.target === wtEl && closeWorktreeDialog());
wtEl.querySelector("form")!.addEventListener("submit", (e) => {
  e.preventDefault();
  createWorktree();
});
wtEl.addEventListener("keydown", (e) => {
  e.stopPropagation();
  if (e.key === "Escape") closeWorktreeDialog();
});
