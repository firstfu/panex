//! Hands PTY output to the webview in batches. Every send crosses three processes (panex, the
//! webview's browser process, its renderer) and wakes the terminal's parser, so the cost is per
//! chunk, not per byte, and a stream of small chunks was most of what a busy tab cost.
//!
//! The first output after a pause goes out at once, so typing feels the same and a program's
//! terminal query is answered without delay. Only what follows within the gap waits, briefly on
//! the visible tab and longer on the others. Nothing runs while there is no output: the flusher
//! thread sleeps on a condvar until a batch has something waiting.
//!
//! Flow control: the webview acks what its terminal has parsed (`pty_ack`). When too much is sent
//! but not yet parsed, the tab's reader stops reading, so the pty pushes back on the program instead
//! of xterm.js piling up a backlog (past 50 MB it throws output away, and Ctrl+C waits behind it).

use std::sync::{Arc, Condvar, Mutex, OnceLock, Weak};
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};

/// One frame: the terminal can't show more often than this anyway.
const VISIBLE_GAP: Duration = Duration::from_millis(16);
/// Nobody is watching. Long enough to merge a stream, short enough for a notification or a bell.
const HIDDEN_GAP: Duration = Duration::from_millis(250);
/// Past this a batch goes out early, so a flood doesn't grow one huge buffer.
const MAX_PENDING: usize = 1 << 20;
/// Sent but not yet parsed by the terminal: past this the reader waits for acks.
const HIGH_WATER: u64 = 8 << 20;
/// A webview that stops acking (hung, or throttled while hidden) must not freeze the shell for good:
/// with no ack this long, reading goes on as it did before flow control.
const ACK_STALL: Duration = Duration::from_secs(2);

/// When output is sent. Separate from the channel and the clock so it can be tested alone.
struct Batch {
    pending: Vec<u8>,
    last_sent: Option<Instant>,
}

impl Batch {
    fn new() -> Self {
        Batch { pending: Vec::new(), last_sent: None }
    }

    /// Takes new output. Returns what to send now, if anything.
    fn offer(&mut self, data: &[u8], now: Instant, gap: Duration) -> Option<Vec<u8>> {
        self.pending.extend_from_slice(data);
        let paused = self.last_sent.is_none_or(|t| now.duration_since(t) >= gap);
        if paused || self.pending.len() >= MAX_PENDING {
            return self.take(now);
        }
        None
    }

    /// When the waiting output is due; None when nothing waits.
    fn due(&self, gap: Duration, now: Instant) -> Option<Instant> {
        if self.pending.is_empty() {
            return None;
        }
        Some(self.last_sent.map_or(now, |t| t + gap))
    }

    fn take(&mut self, now: Instant) -> Option<Vec<u8>> {
        if self.pending.is_empty() {
            return None;
        }
        self.last_sent = Some(now);
        Some(std::mem::take(&mut self.pending))
    }
}

struct State {
    channel: Channel<InvokeResponseBody>,
    batch: Batch,
}

impl State {
    /// Returns how many bytes reached the webview, which then owes an ack for them.
    fn send(&self, data: Vec<u8>) -> u64 {
        let n = data.len() as u64;
        // A send error means the webview is gone (reload/crash); the reader keeps draining.
        if self.channel.send(InvokeResponseBody::Raw(data)).is_ok() { n } else { 0 }
    }
}

/// Bytes sent to the webview that its terminal hasn't parsed yet.
#[derive(Default)]
struct Flow {
    state: Mutex<FlowState>,
    acked: Condvar,
}

#[derive(Default)]
struct FlowState {
    unacked: u64,
    /// Acks stopped coming: don't hold the reader again until one arrives.
    stalled: bool,
}

impl Flow {
    fn sent(&self, n: u64) {
        if n > 0 {
            self.state.lock().unwrap().unacked += n;
        }
    }

    fn ack(&self, n: u64) {
        let mut f = self.state.lock().unwrap();
        f.unacked = f.unacked.saturating_sub(n);
        f.stalled = false;
        self.acked.notify_all();
    }

    fn reset(&self) {
        *self.state.lock().unwrap() = FlowState::default();
        self.acked.notify_all();
    }

    /// Blocks while the terminal is too far behind, unless acks stop coming.
    fn wait_for_room(&self) {
        let mut f = self.state.lock().unwrap();
        while f.unacked > HIGH_WATER && !f.stalled {
            let before = f.unacked;
            let (g, timeout) = self.acked.wait_timeout(f, ACK_STALL).unwrap();
            f = g;
            if timeout.timed_out() && f.unacked >= before {
                f.stalled = true;
            }
        }
    }
}

/// One tab's way to the webview.
pub struct Outlet {
    id: String,
    state: Mutex<State>,
    flow: Flow,
}

#[derive(Default)]
struct Shared {
    outlets: Vec<Weak<Outlet>>,
    visible: Option<String>,
}

impl Shared {
    fn gap(&self, id: &str) -> Duration {
        if self.visible.as_deref() == Some(id) { VISIBLE_GAP } else { HIDDEN_GAP }
    }
}

#[derive(Default)]
struct Flusher {
    shared: Mutex<Shared>,
    wake: Condvar,
}

fn flusher() -> &'static Flusher {
    static FLUSHER: OnceLock<&'static Flusher> = OnceLock::new();
    FLUSHER.get_or_init(|| {
        let f: &'static Flusher = Box::leak(Box::default());
        std::thread::spawn(move || f.run());
        f
    })
}

impl Flusher {
    fn run(&self) {
        let mut shared = self.shared.lock().unwrap();
        loop {
            shared.outlets.retain(|o| o.strong_count() > 0);
            let now = Instant::now();
            let mut next: Option<Instant> = None;
            for outlet in shared.outlets.iter().filter_map(Weak::upgrade) {
                let mut state = outlet.state.lock().unwrap();
                let Some(due) = state.batch.due(shared.gap(&outlet.id), now) else { continue };
                if due > now {
                    next = Some(next.map_or(due, |n| n.min(due)));
                } else if let Some(data) = state.batch.take(now) {
                    outlet.flow.sent(state.send(data));
                }
            }
            shared = match next {
                Some(at) => self.wake.wait_timeout(shared, at.saturating_duration_since(now)).unwrap().0,
                None => self.wake.wait(shared).unwrap(),
            };
        }
    }

    /// Under the lock the flusher holds while it looks, so it can't miss what was just added.
    fn notify(&self) {
        let _shared = self.shared.lock().unwrap();
        self.wake.notify_one();
    }
}

impl Outlet {
    pub fn new(id: String, channel: Channel<InvokeResponseBody>) -> Arc<Self> {
        let outlet = Arc::new(Outlet {
            id,
            state: Mutex::new(State { channel, batch: Batch::new() }),
            flow: Flow::default(),
        });
        flusher().shared.lock().unwrap().outlets.push(Arc::downgrade(&outlet));
        outlet
    }

    /// The webview reloaded and handed a new channel for the running shell.
    /// The new page starts with nothing owed, so a reader waiting on the old one goes on.
    pub fn replace_channel(&self, channel: Channel<InvokeResponseBody>) {
        self.state.lock().unwrap().channel = channel;
        self.flow.reset();
    }

    /// Called by the reader after each write: holds it while the terminal is far behind.
    pub fn wait_for_room(&self) {
        self.flow.wait_for_room();
    }

    pub fn write(&self, data: &[u8]) {
        let flusher = flusher();
        let gap = flusher.shared.lock().unwrap().gap(&self.id);
        let mut state = self.state.lock().unwrap();
        match state.batch.offer(data, Instant::now(), gap) {
            Some(out) => self.flow.sent(state.send(out)),
            None => {
                drop(state);
                flusher.notify();
            }
        }
    }

    /// Sends what's waiting now: the shell ended, or the tab came on screen.
    pub fn flush(&self) {
        let mut state = self.state.lock().unwrap();
        if let Some(data) = state.batch.take(Instant::now()) {
            self.flow.sent(state.send(data));
        }
    }
}

/// The webview's terminal parsed this many bytes of the tab's output.
#[tauri::command]
pub fn pty_ack(id: String, bytes: u64) {
    let outlet = flusher().shared.lock().unwrap().outlets.iter().filter_map(Weak::upgrade).find(|o| o.id == id);
    if let Some(outlet) = outlet {
        outlet.flow.ack(bytes);
    }
}

/// The tab on screen gets its output sooner. Whatever it had waiting goes out right away.
#[tauri::command]
pub fn pty_set_visible(id: Option<String>) {
    let flusher = flusher();
    let outlet = {
        let mut shared = flusher.shared.lock().unwrap();
        shared.visible.clone_from(&id);
        id.and_then(|id| shared.outlets.iter().filter_map(Weak::upgrade).find(|o| o.id == id))
    };
    if let Some(outlet) = outlet {
        outlet.flush();
    }
    flusher.notify();
}

#[cfg(test)]
mod tests {
    use super::*;

    const GAP: Duration = Duration::from_millis(100);

    #[test]
    fn output_after_a_pause_goes_out_at_once() {
        let mut b = Batch::new();
        let t = Instant::now();
        assert_eq!(b.offer(b"a", t, GAP).as_deref(), Some(&b"a"[..]));
        assert_eq!(b.offer(b"b", t + GAP * 2, GAP).as_deref(), Some(&b"b"[..]));
    }

    #[test]
    fn a_stream_waits_for_the_gap_and_keeps_its_order() {
        let mut b = Batch::new();
        let t = Instant::now();
        b.offer(b"a", t, GAP);
        assert_eq!(b.offer(b"b", t + GAP / 4, GAP), None);
        assert_eq!(b.offer(b"c", t + GAP / 2, GAP), None);
        assert_eq!(b.due(GAP, t + GAP / 2), Some(t + GAP));
        assert_eq!(b.take(t + GAP).as_deref(), Some(&b"bc"[..]));
        assert_eq!(b.due(GAP, t + GAP), None);
    }

    #[test]
    fn the_reader_waits_for_acks_and_gives_up_on_a_silent_webview() {
        let flow = Arc::new(Flow::default());
        flow.sent(HIGH_WATER + 1);
        let f = flow.clone();
        let t = Instant::now();
        let h = std::thread::spawn(move || f.wait_for_room());
        std::thread::sleep(Duration::from_millis(50));
        flow.ack(2);
        h.join().unwrap();
        assert!(t.elapsed() < ACK_STALL);
        flow.sent(10);
        flow.sent(HIGH_WATER);
        let t = Instant::now();
        flow.wait_for_room();
        // Windows can end a timed condvar wait a timer tick early.
        assert!(t.elapsed() >= ACK_STALL - Duration::from_millis(100));
        // Stalled: no more waiting until the webview acks again.
        let t = Instant::now();
        flow.wait_for_room();
        assert!(t.elapsed() < ACK_STALL);
    }

    #[test]
    fn a_flood_goes_out_before_the_gap() {
        let mut b = Batch::new();
        let t = Instant::now();
        b.offer(b"a", t, GAP);
        let big = vec![0u8; MAX_PENDING];
        assert_eq!(b.offer(&big, t, GAP).map(|d| d.len()), Some(MAX_PENDING));
    }
}
