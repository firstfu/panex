// Pure checks and text fixes, kept free of DOM/Tauri imports so `npm test` can load them in Node.

/** Mirrors ssh.rs `valid_target`: the target lands on ssh's command line. */
export const validSshTarget = (t: string) => /^[A-Za-z0-9@._:\[\]%-]{1,255}$/.test(t) && !t.startsWith("-");

/**
 * The id ends up typed into a shell after `claude --resume`, so accept only what a Claude Code
 * session id looks like; a leading "-" would turn it into another option.
 */
export function validSessionId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9A-Za-z][0-9A-Za-z-]{7,63}$/.test(id);
}

/**
 * A TUI (Claude Code) pads its screen with blank rows to park the input box at the bottom. Those rows
 * only make sense while it runs; replayed as history they become a big gap, so cap blank runs at 2.
 */
export const squeezeBlankRuns = (snapshot: string) => snapshot.replace(/(?:[ \t]*\r?\n){4,}/g, "\n\n\n");

/** dim（SGR 2）改畫成的灰色，約等於 xterm 把 #e4e4e7 淡化 50% 的結果。 */
const DIM_GRAY = "38;2;114;114;118";

/**
 * 把輸出裡的 SGR 2（dim）換成固定灰色前景、丟掉 SGR 3／23（斜體），回傳有狀態的過濾函式（每個終端機一個）。
 *
 * 為什麼：xterm 的 WebGL 渲染器在 allowTransparency 下，dim 與斜體文字的格子會多畫出黑色底塊
 * （Claude Code 的輸入提示用 dim，recap 用 dim＋斜體；2026-10-25 實機驗證純斜體也會）。
 * DOM 渲染器沒這問題，但太慢，所以在餵給 xterm 前改寫。
 * 代價：疊在彩色字上的 dim 會變灰，斜體全部變直體。
 *
 * 狀態：`dim` 記住目前的灰色是我們塞的，遇到 22 時補一個 39 還原前景；中途有人自己設了前景色
 * 就放棄還原（那個前景是對方要的）。`pending` 暫存尾端被切斷的跳脫序列，等下一塊再接。
 */
export function createDimFilter(): (chunk: string) => string {
  const bytes = createDimFilterBytes();
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  return (chunk) => dec.decode(bytes(enc.encode(chunk)), { stream: true });
}

const ESC = 0x1b;
const LBRACKET = 0x5b;
const SGR_END = 0x6d; // "m"
const COLON = 0x3a;
const SEMI = 0x3b;
const isParam = (b: number) => (b >= 0x30 && b <= 0x39) || b === SEMI || b === COLON;
const DIM_BYTES = Uint8Array.from(DIM_GRAY, (c) => c.charCodeAt(0));
const EMPTY = new Uint8Array(0);

/**
 * 同 `createDimFilter`，但直接處理 PTY 的 raw bytes（SGR 全是 ASCII，不必先解 UTF-8），
 * 沒有要改寫的 chunk 原樣回傳、不複製；xterm 收 Uint8Array 時自己解 UTF-8，跨 chunk 的多位元組字元不會壞。
 * 為什麼不用 regex：大量彩色輸出時舊版（解碼＋regex replace）只有約 45 MB/s，比 xterm 自己解析還慢。
 */
export function createDimFilterBytes(): (chunk: Uint8Array) => Uint8Array {
  let dim = false;
  let pending: Uint8Array = EMPTY;
  // 重複使用的暫存：參數切成 token 的起訖、改寫後的參數、整塊輸出。
  let tokA = new Int32Array(16);
  let tokB = new Int32Array(16);
  let seq = new Uint8Array(64);
  let s = 0; // seq 已用長度
  let out = new Uint8Array(0);
  let o = 0; // out 已用長度

  const seqPut = (src: Uint8Array, a: number, b: number) => {
    const need = s + (s ? 1 : 0) + (b - a);
    if (need > seq.length) {
      const n = new Uint8Array(need * 2);
      n.set(seq.subarray(0, s));
      seq = n;
    }
    if (s) seq[s++] = SEMI;
    seq.set(src.subarray(a, b), s);
    s += b - a;
  };
  const outPut = (src: Uint8Array, a: number, b: number) => {
    if (o + (b - a) > out.length) {
      const n = new Uint8Array(Math.max(out.length * 2, o + (b - a), 4096));
      n.set(out.subarray(0, o));
      out = n;
    }
    out.set(src.subarray(a, b), o);
    o += b - a;
  };
  const num = (buf: Uint8Array, a: number, b: number) => {
    let n = 0;
    for (let i = a; i < b; i++) n = n * 10 + buf[i] - 0x30;
    return n;
  };

  /** 改寫一段 SGR 的參數 buf[from..to)：結果放 seq；回傳 0＝原樣保留，1＝用 seq，2＝整段不輸出。 */
  const rewrite = (buf: Uint8Array, from: number, to: number): number => {
    let count = 0;
    let a = from;
    for (let i = from; i <= to; i++) {
      if (i === to || buf[i] === SEMI) {
        if (count === tokA.length) {
          const na = new Int32Array(count * 2), nb = new Int32Array(count * 2);
          na.set(tokA);
          nb.set(tokB);
          tokA = na;
          tokB = nb;
        }
        tokA[count] = a;
        tokB[count++] = i;
        a = i + 1;
      } else if (buf[i] === COLON) {
        return 0; // 子參數寫法不處理，原樣放行
      }
    }
    s = 0;
    let wrote = false;
    let changed = from === to; // \x1b[m 依舊版行為寫成 \x1b[0m
    for (let t = 0; t < count; t++) {
      const n = num(buf, tokA[t], tokB[t]);
      if (n === 38 || n === 48 || n === 58) {
        // 擴充色：吃掉後面的 5;n 或 2;r;g;b，其中的 2 不是 dim
        const len = t + 1 < count && tokB[t + 1] - tokA[t + 1] === 1 && buf[tokA[t + 1]] === 0x32 ? 5 : 3;
        const last = Math.min(t + len, count);
        // 連續幾個 token 在 buf 裡本來就相連，一次複製
        seqPut(buf, tokA[t], tokB[last - 1]);
        wrote = true;
        t += len - 1;
        if (n === 38) dim = false;
      } else if (n === 3 || n === 23) {
        changed = true; // 斜體整個丟掉
      } else if (n === 2) {
        seqPut(DIM_BYTES, 0, DIM_BYTES.length);
        wrote = true;
        dim = true;
        changed = true;
      } else if (n === 22) {
        if (dim) {
          seqPut(RESET_DIM, 0, RESET_DIM.length);
          changed = true;
        } else seqPut(buf, tokA[t], tokB[t]);
        wrote = true;
        dim = false;
      } else {
        if (n === 0 || n === 39 || (n >= 30 && n <= 37) || (n >= 90 && n <= 97)) dim = false;
        // 整段沒有參數（\x1b[m）依舊版寫成 0；列表中的空參數原樣保留
        if (from === to) seqPut(ZERO, 0, 1);
        else seqPut(buf, tokA[t], tokB[t]);
        wrote = true;
      }
    }
    // 參數全被丟光（例如只有 3）就整段不輸出，免得變成 \x1b[m 把屬性重設
    if (!wrote) return 2;
    return changed ? 1 : 0;
  };

  return (chunk) => {
    let buf = chunk;
    if (pending.length) {
      buf = new Uint8Array(pending.length + chunk.length);
      buf.set(pending);
      buf.set(chunk, pending.length);
      pending = EMPTY;
    }
    // 尾端被切斷的跳脫序列（\x1b、\x1b[、\x1b[12;3）留到下一塊，最多 32 bytes
    let end = buf.length;
    let k = end;
    while (k > 0 && end - k < 32 && isParam(buf[k - 1])) k--;
    if (k >= 2 && buf[k - 1] === LBRACKET && buf[k - 2] === ESC && end - (k - 2) <= 32) end = k - 2;
    else if (k === buf.length && k > 0 && buf[k - 1] === ESC) end = k - 1;
    if (end < buf.length) pending = buf.slice(end);

    o = 0;
    let rewritten = false;
    let copied = 0; // buf[0..copied) 已放進 out
    let i = buf.indexOf(ESC);
    while (i !== -1 && i < end) {
      let q = i + 1;
      if (q < end && buf[q] === LBRACKET) {
        q++;
        const from = q;
        while (q < end && isParam(buf[q])) q++;
        if (q < end && buf[q] === SGR_END) {
          const r = rewrite(buf, from, q);
          if (r) {
            rewritten = true;
            outPut(buf, copied, i);
            if (r === 1) {
              outPut(CSI, 0, 2);
              outPut(seq, 0, s);
              outPut(M, 0, 1);
            }
            copied = q + 1;
          }
          q++;
        }
      }
      i = buf.indexOf(ESC, q);
    }
    if (!rewritten) return end === buf.length ? buf : buf.subarray(0, end);
    outPut(buf, copied, end);
    // 呼叫端（xterm.write）會排隊稍後才讀，所以交出去的要是自己的一份
    return out.slice(0, o);
  };
}

const RESET_DIM = Uint8Array.from("22;39", (c) => c.charCodeAt(0));
const ZERO = Uint8Array.of(0x30);
const CSI = Uint8Array.of(ESC, LBRACKET);
const M = Uint8Array.of(SGR_END);
