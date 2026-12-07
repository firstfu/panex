// One xterm.js terminal per tab: creating it, starting its shell over a pty, input,
// scrollback snapshots, WebGL lifetime, OSC handling (cwd reports, notifications) and the
// git branch of its cwd.

import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { invoke, Channel } from "@tauri-apps/api/core";
import { t as tr } from "./i18n";
import { createDimFilter, createDimFilterBytes, squeezeBlankRuns, validSessionId, validSshTarget } from "./sanitize";
import { type SavedTab, type Tab } from "./types";
import { termFontFamily } from "./settings";
import { $ } from "./util";
import { S, shellName, tabs } from "./state";
import { saveSessionIfPending, saveSessionSoon } from "./session";
import { agentKey, autoResume, endAgent, endRun, notify } from "./agent";
import { sweepGoneWorktrees } from "./control";
import { scheduleGit } from "./git-panel";
import { fileLinks, linkClick, linkHint, openLink } from "./links";
import { scheduleRender } from "./render";
import { refreshMem } from "./mem";
import { beginWake } from "./hibernate";
import { isTerminalReply } from "./sleep-rule";
import { keepResumeArgs } from "./resume-args";
import { inFolder } from "./groups";
import { IS_MAC } from "./platform";

// 每個終端機一個 dim 過濾器（有狀態，原因見 createDimFilter）與尚未回報給後端的已解析 bytes。
const outFilters = new WeakMap<Tab, { dim: (b: Uint8Array) => Uint8Array; unacked: number }>();
/** 累積到這麼多才回報一次（後端在約 8 MB 未回報時暫停讀取，見 output.rs 的流量控制）。 */
const ACK_EVERY = 256 * 1024;

const SNAPSHOT_DELAY_MS = 4000;
const SNAPSHOT_MAX_WAIT_MS = 30_000;
const SNAPSHOT_LINES = 1000;
const isWindows = navigator.userAgent.includes("Windows");

export const termsEl = $("terms");
let winBuild = 0;
let snapshotTimer: number | undefined;

function termTheme() {
  // Fully transparent: #terms paints the background so opacity applies once.
  return { background: "#00000000", foreground: "#e4e4e7", cursor: "#e4e4e7", selectionBackground: "#6366f180" };
}

/**
 * @param restore the tab may have a saved scrollback; it is read when the shell starts, because
 *   a restored tab nobody opens shouldn't cost a parse and a screen's worth of buffer at launch
 */
export function createTab(meta: SavedTab, wsId: string, restore = false): Tab {
  const term = new Terminal({
    allowProposedApi: true,
    allowTransparency: true,
    scrollback: S.settings.scrollback,
    cursorBlink: S.settings.cursorBlink,
    fontSize: S.settings.fontSize,
    fontFamily: termFontFamily(S.settings.fontFamily),
    // Squeezes one-cell characters drawn wider than a cell (⚠ as an emoji) back into their cell.
    rescaleOverlappingGlyphs: true,
    // 程式開了滑鼠回報（Claude Code、tmux、vim）時，macOS 上要按住 Option 才能選取；預設關著，會變成完全選不了。
    macOptionClickForcesSelection: true,
    theme: termTheme(),
    windowsPty: isWindows ? { backend: "conpty", buildNumber: winBuild } : undefined,
  });
  const fit = new FitAddon();
  const serializer = new SerializeAddon();
  term.loadAddon(fit);
  term.loadAddon(serializer);
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = "11";

  const el = document.createElement("div");
  el.className = "term";
  el.hidden = true;
  termsEl.appendChild(el);

  const tab: Tab = {
    id: meta.id,
    wsId,
    shell: meta.shell,
    ssh: meta.shell === "ssh" && meta.ssh && validSshTarget(meta.ssh) ? meta.ssh : undefined,
    cwd: meta.shell === "ssh" ? undefined : meta.cwd ?? undefined,
    customTitle: meta.title ?? undefined,
    agentSession: validSessionId(meta.agentSession) ? meta.agentSession : undefined,
    agentArgs: validSessionId(meta.agentSession) && meta.agentArgs ? keepResumeArgs(meta.agentArgs) : undefined,
    term,
    fit,
    serializer,
    el,
    opened: false,
    running: false,
    exited: false,
    dirty: false,
    status: "idle",
    restorePending: restore,
  };

  refreshBranch(tab);
  scheduleGit(tab);

  // Ctrl/⌘+click opens web links and file paths; both are matched only while the mouse is over a line.
  const hint = { hover: () => linkHint(tab, true), leave: () => linkHint(tab, false) };
  term.loadAddon(new WebLinksAddon((e, uri) => linkClick(e) && openLink("open_url", { url: uri }), hint));
  term.registerLinkProvider(fileLinks(tab));

  term.onData((d) => onInput(tab, d));
  if (IS_MAC) guardImeInput(el, term);
  term.onResize(({ cols, rows }) => {
    if (tab.running) invoke("pty_resize", { id: tab.id, cols, rows }).catch(() => {});
  });
  term.onTitleChange((t) => {
    tab.progTitle = t;
    scheduleRender();
  });
  term.onBell(() => notify(tab, "attention", tr("🔔 響鈴")));
  // OSC 9;9;<path> = cwd report (our cmd/PowerShell prompts emit it).
  // Other OSC 9 payloads are iTerm2-style notifications; "N;..." forms are ConEmu extras we ignore.
  term.parser.registerOscHandler(9, (data) => {
    if (data.startsWith("9;")) setCwd(tab, data.slice(2).replace(/^"|"$/g, ""));
    else if (!/^\d+;/.test(data)) notify(tab, "attention", data);
    return true;
  });
  // OSC 7 = file://host/path cwd report (Unix shells).
  term.parser.registerOscHandler(7, (data) => {
    try {
      let p = decodeURIComponent(new URL(data).pathname);
      if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
      setCwd(tab, p);
    } catch {}
    return true;
  });
  // OSC 777;notify;title;body (urxvt / Ghostty style).
  term.parser.registerOscHandler(777, (data) => {
    const [kind, title, body] = data.split(";");
    if (kind === "notify") notify(tab, "attention", body || title || "");
    return true;
  });

  tabs.set(tab.id, tab);
  return tab;
}

/**
 * Keeps characters typed through a macOS input method from being dropped.
 *
 * With an IME active (OpenVanilla, for one), WKWebView fires `input` before the key's
 * `keydown` (keyCode 229). xterm ignores an `insertText` input while it thinks a key is still
 * down, which is the case whenever the previous key's `keyup` arrives late; the 229 keydown
 * then diffs the textarea against a value that already holds the character, so nothing is
 * sent. The fix sends such inputs ourselves, ahead of xterm.
 *
 * Only an input that comes before its keydown is taken over. When the 229 keydown comes first
 * (Chromium's order), xterm's textarea diff sends the character, and sending here too would
 * double it. Inputs inside a composition belong to xterm's composition handling.
 *
 * @param el   the tab's container; the listeners run in its capture phase, before xterm's
 * @param term the tab's terminal, whose `input` feeds `onData` like typing does
 */
function guardImeInput(el: HTMLElement, term: Terminal) {
  let composing = false;
  let imeKeyPending = false; // a 229 keydown whose input hasn't come yet
  let inputAhead = false; // an input we sent whose 229 keydown hasn't come yet
  el.addEventListener("compositionstart", () => (composing = true), true);
  // xterm reads the textarea a tick after compositionend; stay out until then.
  el.addEventListener("compositionend", () => setTimeout(() => (composing = false)), true);
  // 空白與大寫字母在 WebKit 走 keydown → keypress（xterm 已在 keypress 送出），隨後還會補一個
  // `input`；不擋掉的話守衛會再送一次，一個空白變兩個（zsh 的 autosuggestion 因此對不上歷史）。
  let keyPressed = false;
  el.addEventListener("keypress", () => (keyPressed = true), true);
  el.addEventListener(
    "keydown",
    (e) => {
      keyPressed = false;
      if (e.keyCode !== 229) return;
      if (inputAhead) inputAhead = false;
      else imeKeyPending = true;
    },
    true,
  );
  el.addEventListener(
    "input",
    (e) => {
      const ev = e as InputEvent;
      if (keyPressed) {
        keyPressed = false;
        return;
      }
      if (ev.inputType !== "insertText" || !ev.data || ev.isComposing || composing) return;
      if (imeKeyPending) {
        imeKeyPending = false;
        return;
      }
      inputAhead = true;
      ev.stopPropagation();
      term.input(ev.data, true);
    },
    true,
  );
}

export function onInput(tab: Tab, data: string) {
  const reply = isTerminalReply(data);
  if (tab.wake && !reply) {
    tab.wake.keys.push(data); // the shell would get them; they're meant for Claude Code
    return;
  }
  if (!reply) tab.typedAt = Date.now();
  // Replies go through: ConPTY's opening cursor query needs its answer before pty_spawn returns.
  if (tab.earlyKeys && !reply) {
    tab.earlyKeys.push(data);
    return;
  }
  agentKey(tab, data);
  if (tab.running) {
    invoke("pty_write", { id: tab.id, data }).catch(() => {});
  } else if (tab.exited && data === "\r") {
    tab.exited = false;
    spawn(tab);
  }
}

/**
 * Starts a tab's shell without showing it, like on first view. `panex-cli send` and the tab
 * overview's start button.
 * @returns false when the shell was already running
 */
export async function startInBackground(tab: Tab) {
  if (tab.running) return false;
  tab.exited = false;
  await spawn(tab);
  if (!tab.running) throw "the shell did not start";
  refreshMem();
  scheduleRender();
  return true;
}

/**
 * Writes the saved scrollback into a restored tab, once, before anything else reaches its terminal.
 * The terminal stays invisible and ignores the mouse until then: the screen is still scrolling, and
 * a drag on it would select across rows.
 */
async function restoreScrollback(tab: Tab) {
  if (!tab.restorePending) return;
  tab.restorePending = false;
  tab.el.classList.add("restoring");
  try {
    const saved = await invoke<string>("scrollback_load", { id: tab.id }).catch(() => "");
    if (!saved || !tabs.has(tab.id)) return;
    const term = tab.term;
    await new Promise<void>((done) => {
      term.write(createDimFilter()(squeezeBlankRuns(saved)), () => {
        // The snapshot leaves the cursor wherever the program had it (TUIs park it mid-screen),
        // so move below the last non-empty line before printing the marker.
        const b = term.buffer.active;
        let last = b.length - 1;
        while (last > 0 && !b.getLine(last)?.translateToString(true).trim()) last--;
        const row = Math.max(1, last - b.baseY + 1);
        const time = new Date().toLocaleString("zh-TW", { hour12: false });
        term.write(`\x1b[0m\x1b[?25h\x1b[${row};1H\r\n\x1b[90m${tr("── 已還原工作階段（{time}）──", { time })}\x1b[0m\r\n`, done);
      });
    });
  } finally {
    tab.el.classList.remove("restoring");
  }
}

export async function spawn(tab: Tab) {
  autoResume(tab);
  if (tab.hibernated) beginWake(tab);
  const onData = new Channel<ArrayBuffer>();
  onData.onmessage = (buf) => {
    let f = outFilters.get(tab);
    if (!f) outFilters.set(tab, (f = { dim: createDimFilterBytes(), unacked: 0 }));
    const filter = f;
    const n = buf.byteLength;
    // 直接交 bytes：xterm 自己解 UTF-8，被切在 chunk 邊界的多位元組字元會留到下一塊
    tab.term.write(filter.dim(new Uint8Array(buf)), () => {
      filter.unacked += n;
      if (filter.unacked < ACK_EVERY) return;
      invoke("pty_ack", { id: tab.id, bytes: filter.unacked }).catch(() => {});
      filter.unacked = 0;
    });
    tab.outAt = Date.now();
    markDirty(tab);
  };
  // Set before the call: ConPTY asks for the cursor position right away and
  // xterm's answer must reach the shell, or the console waits forever.
  tab.running = true;
  if (tab.restorePending) tab.earlyKeys = [];
  try {
    await restoreScrollback(tab);
    await invoke("pty_spawn", {
      id: tab.id,
      shell: tab.shell,
      ssh: tab.ssh ?? null,
      cwd: tab.cwd ?? null,
      cols: tab.term.cols,
      rows: tab.term.rows,
      onData,
    });
    if (tab.initialInput) {
      // The pty queues input until the shell starts reading, so no need to wait for the prompt.
      invoke("pty_write", { id: tab.id, data: `${tab.initialInput}\r` }).catch(() => {});
      tab.initialInput = undefined;
    }
    const early = tab.earlyKeys?.join("");
    tab.earlyKeys = undefined;
    if (early) invoke("pty_write", { id: tab.id, data: early }).catch(() => {});
  } catch (e) {
    tab.earlyKeys = undefined;
    tab.running = false;
    tab.exited = true;
    tab.term.write(`\r\n\x1b[31m${tr("無法啟動 {shell}：{e}", { shell: tab.ssh ? `ssh ${tab.ssh}` : shellName(tab.shell), e: String(e) })}\x1b[0m\r\n`);
  }
}

function armSnapshot() {
  // Only armed while output is flowing; an idle app runs no timers.
  snapshotTimer ??= window.setTimeout(() => {
    snapshotTimer = undefined;
    flushSnapshots(false);
    for (const tab of tabs.values()) if (tab.dirty) return armSnapshot();
  }, SNAPSHOT_DELAY_MS);
}

function markDirty(tab: Tab) {
  tab.dirty = true;
  armSnapshot();
}

/**
 * Saves the scrollback of tabs that changed. Serializing is real work, so a tab still producing
 * output waits for a pause, up to SNAPSHOT_MAX_WAIT_MS; only a crash can lose that much.
 * @param all save every changed tab now (the window is closing)
 */
function flushSnapshots(all = true) {
  const jobs: Promise<unknown>[] = [];
  const now = Date.now();
  for (const tab of tabs.values()) {
    if (!tab.dirty) continue;
    const quiet = now - (tab.outAt ?? 0) >= SNAPSHOT_DELAY_MS;
    if (!all && !quiet && now - (tab.savedAt ?? 0) < SNAPSHOT_MAX_WAIT_MS) continue;
    tab.savedAt = now;
    tab.dirty = false;
    const data = tab.serializer.serialize({ scrollback: SNAPSHOT_LINES, excludeAltBuffer: true, excludeModes: true });
    jobs.push(invoke("scrollback_save", { id: tab.id, data }).catch(() => {}));
  }
  return Promise.all(jobs);
}

/**
 * Every scroll makes xterm re-apply the selection to its renderer, and its pause for hidden
 * terminals doesn't cover that path: a hidden tab with output rebuilt its whole DOM screen on
 * each frame. xterm keeps the selection state either way and hands it to the next renderer,
 * which `attachWebgl` creates when the tab is shown, so nothing is lost by skipping the draw.
 */
export function skipHiddenSelectionDraws(tab: Tab) {
  const service = (tab.term as unknown as { _core?: { _renderService?: RenderServiceInternals } })._core?._renderService;
  const draw = service?.handleSelectionChanged;
  if (!service || !draw) return; // xterm renamed its internals: only the optimization is lost
  service.handleSelectionChanged = function (this: RenderServiceInternals, start, end, column) {
    if (!tab.el.hidden) return draw.call(this, start, end, column);
    Object.assign(this._selectionState, { start, end, columnSelectMode: column });
  };
}

interface RenderServiceInternals {
  handleSelectionChanged(start: unknown, end: unknown, column: boolean): void;
  _selectionState: { start: unknown; end: unknown; columnSelectMode: boolean };
}

/**
 * Takes the WebGL renderer off a tab. xterm's dispose leaves the context for the garbage collector,
 * and until that runs the GPU process keeps its textures, so the context is given up here.
 */
export function releaseWebgl(tab: Tab) {
  const webgl = tab.webgl;
  if (!webgl) return;
  tab.webgl = undefined;
  const canvases = [...tab.el.querySelectorAll("canvas")];
  webgl.dispose();
  // Only the canvases the renderer just took away: getContext would add a context to any other.
  for (const c of canvases) if (!c.isConnected) c.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
}

export function attachWebgl(tab: Tab) {
  if (tab.webgl) return;
  try {
    const webgl = new WebglAddon();
    webgl.onContextLoss(() => {
      webgl.dispose();
      tab.webgl = undefined;
    });
    tab.term.loadAddon(webgl);
    tab.webgl = webgl;
  } catch {
    // No WebGL: xterm falls back to its DOM renderer.
  }
}

/**
 * 強制 xterm 重量字元格大小。格子尺寸若是在隱藏、換渲染器或字型還沒載完時量的，會與畫面差一點，
 * 滑鼠選取就會落在隔壁行；改一下 fontSize 再改回來，會重量並重算滑鼠座標。隱藏中的 tab 量不準，所以略過。
 */
export function remeasureTab(tab: Tab) {
  if (!tab.opened || tab.el.hidden) return;
  const size = tab.term.options.fontSize;
  if (size === undefined) return;
  tab.term.options.fontSize = size + 1;
  tab.term.options.fontSize = size;
  tab.fit.fit();
}

/**
 * remeasureTab after a tab switch, only when the cell size is really off: it makes xterm build a
 * glyph atlas for the other font size, which cost more GPU memory than the rest of the switch.
 */
export function remeasureIfStale(tab: Tab) {
  if (!tab.opened || tab.el.hidden) return;
  const core = (tab.term as unknown as { _core?: TerminalInternals })._core;
  const chars = core?._charSizeService;
  const cell = core?._renderService?.dimensions?.css?.cell;
  if (!chars?.measure || !cell) return remeasureTab(tab); // xterm renamed its internals: pay the old way
  chars.measure();
  const lineHeight = tab.term.options.lineHeight ?? 1;
  if (Math.abs(cell.width - chars.width) > 1 || Math.abs(cell.height - chars.height * lineHeight) > 1) remeasureTab(tab);
}

interface TerminalInternals {
  _charSizeService?: { measure(): void; width: number; height: number };
  _renderService?: { dimensions?: { css?: { cell?: { width: number; height: number } } } };
}

export function disposeTab(tab: Tab) {
  clearTimeout(tab.gitTimer);
  releaseWebgl(tab);
  tab.term.dispose();
  tab.el.remove();
  tabs.delete(tab.id);
  if (S.visibleTabId === tab.id) S.visibleTabId = undefined;
  if (S.renaming?.id === tab.id) S.renaming = undefined;
}

/**
 * 讓 shell 切到 `dir` 的指令。
 * @param shell 分頁的 shell id（cmd、PowerShell 類、或 macOS/Linux 的 default）
 * @param dir 目標資料夾（絕對路徑）
 * @returns 一行指令，不含換行
 */
function cdCommand(shell: string, dir: string) {
  if (shell === "cmd") return `cd /d "${dir}"`;
  if (shell === "default") return `cd -- '${dir.replace(/'/g, `'\\''`)}'`;
  return `Set-Location -LiteralPath '${dir.replace(/'/g, "''")}'`;
}

function setCwd(tab: Tab, cwd: string) {
  // A remote path means nothing locally (git branch, a new tab's folder), so SSH tabs keep none.
  if (!cwd || tab.ssh) return;
  // A shell prompt means Claude Code has exited. ConPTY can report one prompt twice within
  // a millisecond, so reports that close together count as one.
  const now = performance.now();
  const duplicate = tab.promptAt !== undefined && now - tab.promptAt < 50;
  tab.promptAt = now;
  if (tab.agentLive && !duplicate) {
    if (tab.skipPrompt) tab.skipPrompt = false;
    else {
      endAgent(tab);
      endRun(tab);
    }
  }
  // 所在的 worktree 被刪了（Claude 的 WorktreeRemove）：shell 還留在已刪的資料夾裡才帶它回主 checkout。
  if (tab.leaveDir && !duplicate) {
    const { from, to } = tab.leaveDir;
    tab.leaveDir = undefined;
    if (inFolder(cwd, from)) {
      invoke("pty_write", { id: tab.id, data: `${cdCommand(tab.shell, to)}\r` }).catch(() => {});
      return;
    }
  }
  // Every prompt reports the cwd, so this also catches `git checkout` in place.
  refreshBranch(tab, cwd);
  // A prompt also ends whatever command might have changed files or commits.
  if (!duplicate) scheduleGit(tab);
  // ...and a `git worktree remove` typed here deletes a worktree another workspace is open in.
  if (!duplicate) sweepGoneWorktrees();
  if (cwd === tab.cwd) return;
  tab.cwd = cwd;
  saveSessionSoon();
  scheduleRender();
}

export function refreshBranch(tab: Tab, cwd = tab.cwd) {
  if (!cwd) return;
  const now = Date.now();
  if (cwd === tab.cwd && tab.branchAt && now - tab.branchAt < 1000) return;
  tab.branchAt = now;
  invoke<{ branch: string; repo: string; worktree: boolean } | null>("git_branch", { cwd })
    .then((h) => {
      if (h?.branch === tab.branch && h?.repo === tab.repo && h?.worktree === tab.worktree) return;
      tab.branch = h?.branch;
      tab.repo = h?.repo;
      tab.worktree = h?.worktree;
      scheduleRender();
    })
    .catch(() => {});
}

export async function detectWindowsBuild() {
  if (!isWindows) return;
  // Chromium reports platformVersion >= 13 on Windows 11 (build >= 22000). xterm only
  // needs to know whether ConPTY is new enough (>= 21376) to handle reflow itself.
  try {
    const ua = (navigator as any).userAgentData;
    const v = await ua?.getHighEntropyValues(["platformVersion"]);
    winBuild = parseInt(v?.platformVersion ?? "0", 10) >= 13 ? 22000 : 19041;
  } catch {
    winBuild = 19041;
  }
}

/** Final save before the window goes away; crashes rely on the periodic snapshots. */
export function flushForClose() {
  clearTimeout(snapshotTimer);
  return Promise.all([flushSnapshots(), saveSessionIfPending()]);
}
