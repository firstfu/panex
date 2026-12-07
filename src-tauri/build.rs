// Tauri build script: generates the app context (config, capabilities, icons) at compile time.
fn main() {
    copy_conpty();
    tauri_build::build()
}

/// Puts the newer ConPTY (scripts/fetch-conpty.mjs) next to the built panex.exe, so dev and test
/// builds run on the same ConPTY as the installed app. Installers get it from the bundle resources.
fn copy_conpty() {
    use std::path::PathBuf;
    let src = PathBuf::from("vendor/conpty");
    println!("cargo:rerun-if-changed=vendor/conpty");
    if std::env::var("CARGO_CFG_WINDOWS").is_err() || !src.is_dir() {
        return;
    }
    // OUT_DIR is target/<profile>/build/panex-<hash>/out; the exe goes in target/<profile>.
    let Some(profile_dir) = std::env::var_os("OUT_DIR").map(PathBuf::from).and_then(|p| p.ancestors().nth(3).map(PathBuf::from)) else {
        return;
    };
    for name in ["conpty.dll", "OpenConsole.exe"] {
        let from = src.join(name);
        let to = profile_dir.join(name);
        // A running test instance holds the old copy; it keeps working, so a failed copy is fine.
        let len = |p: &PathBuf| std::fs::metadata(p).map(|m| m.len()).ok();
        if from.is_file() && len(&to) != len(&from) {
            let _ = std::fs::copy(&from, &to);
        }
    }
}
