// Puts Microsoft's current ConPTY (conpty.dll + OpenConsole.exe, MIT, from the
// Microsoft.Windows.Console.ConPTY NuGet package) in src-tauri/vendor/conpty/, where the Windows
// bundle picks them up and places them next to panex.exe. portable-pty loads a conpty.dll found
// there in place of the one built into Windows, which re-renders output far more slowly
// (2026-12-07, 100 MB through a tab: 36-47 s with the built-in one, 5.5-8.4 s with this one).
//
// Runs before every build (beforeBuildCommand). Does nothing off Windows or when the files are
// already there; the package is pinned by version and SHA-256. Without the files panex still
// works, on the built-in ConPTY.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, copyFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const VERSION = "1.25.261109001";
const SHA256 = "3d77f535df848e44225c2a8912ac844fecb23f3057732b639f3034b587496f09";
const URL = `https://www.nuget.org/api/v2/package/Microsoft.Windows.Console.ConPTY/${VERSION}`;
const OUT = join(import.meta.dirname, "..", "src-tauri", "vendor", "conpty");
const FILES = [
  ["runtimes/win-x64/native/conpty.dll", "conpty.dll"],
  ["build/native/runtimes/x64/OpenConsole.exe", "OpenConsole.exe"],
];

if (process.platform !== "win32") process.exit(0);
const stamp = join(OUT, `version-${VERSION}`);
if (existsSync(stamp) && FILES.every(([, name]) => existsSync(join(OUT, name)))) process.exit(0);

const res = await fetch(URL);
if (!res.ok) throw new Error(`ConPTY download failed: ${res.status} ${URL}`);
const zip = Buffer.from(await res.arrayBuffer());
const hash = createHash("sha256").update(zip).digest("hex");
if (hash !== SHA256) throw new Error(`ConPTY package hash mismatch: got ${hash}`);

const tmp = mkdtempSync(join(tmpdir(), "panex-conpty-"));
try {
  writeFileSync(join(tmp, "pkg.zip"), zip);
  // Windows' own tar (bsdtar) reads zip; Git Bash's GNU tar, which may come first on PATH, doesn't.
  const tar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  execFileSync(tar, ["-xf", "pkg.zip", ...FILES.map(([from]) => from)], { cwd: tmp, stdio: "inherit" });
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  for (const [from, name] of FILES) copyFileSync(join(tmp, from), join(OUT, name));
  writeFileSync(
    join(OUT, "LICENSE-conpty.txt"),
    `conpty.dll and OpenConsole.exe: Microsoft.Windows.Console.ConPTY ${VERSION}
https://github.com/microsoft/terminal

MIT License

Copyright (c) Microsoft Corporation. All rights reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`,
  );
  writeFileSync(stamp, "");
  console.log(`ConPTY ${VERSION} -> ${OUT}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
