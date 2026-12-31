//! One listening session: a thread that hears, a thread that translates, and the event order the app relies on.
//!
//! This lives here and not in Kotlin and Swift so both phones run the same, tested, code.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread;

use crate::event::{Event, StopReason};
use crate::lang::Lang;
use crate::listener::{Listener, SAMPLE_RATE, Senses};

/// Levels come 20 times a second.
const LEVEL_WINDOW: usize = SAMPLE_RATE / 20;
/// The most audio heard before the stop button is looked at again.
const STEP: usize = SAMPLE_RATE / 5;

/// Work for the translation thread. It is a queue, so `Stop` is handled after every turn before it.
enum Settle {
    Turn { turn: u32, lang: Lang, text: String },
    Stop(StopReason),
}

struct Waiting {
    audio: Vec<f32>,
    stop: Option<StopReason>,
    level: Level,
    events: Sender<Event>,
}

/// Audio on its way from the microphone to the thread that hears it.
pub struct Inbox {
    waiting: Mutex<Waiting>,
    arrived: Condvar,
}

impl Inbox {
    /// Every change is a whole step, so a panic elsewhere leaves nothing half done.
    fn lock(&self) -> MutexGuard<'_, Waiting> {
        self.waiting.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Waits for audio or the end.
    fn take(&self) -> (Vec<f32>, Option<StopReason>) {
        let mut waiting = self.lock();
        while waiting.audio.is_empty() && waiting.stop.is_none() {
            waiting = self.arrived.wait(waiting).unwrap_or_else(|e| e.into_inner());
        }
        (std::mem::take(&mut waiting.audio), waiting.stop)
    }
}

pub struct Conversation {
    inbox: Arc<Inbox>,
    /// None once `Stopped` was handed out.
    events: Mutex<Option<Receiver<Event>>>,
}

impl Conversation {
    /// `hear` runs on its own thread until the inbox says stop (see [`listen`]); `translate` on another.
    pub fn start(
        hear: impl FnOnce(&Inbox, &mut dyn FnMut(Event)) -> StopReason + Send + 'static,
        translate: impl Fn(Lang, &str) -> Result<String, String> + Send + 'static,
    ) -> Conversation {
        let (events, receiver) = channel();
        let (settle, settling) = channel();
        let inbox = Arc::new(Inbox {
            waiting: Mutex::new(Waiting {
                audio: Vec::new(),
                stop: None,
                level: Level::default(),
                events: events.clone(),
            }),
            arrived: Condvar::new(),
        });

        let hearing = inbox.clone();
        let spoken = events.clone();
        spawn("tnt-listen", move || {
            let mut open_turn = None;
            let mut emit = |event: Event| {
                match &event {
                    Event::Hearing { turn, .. } => open_turn = Some(*turn),
                    Event::Heard { .. } | Event::Dropped { .. } => open_turn = None,
                    _ => {}
                }
                let job = match &event {
                    Event::Heard { turn, lang, text } => {
                        Some(Settle::Turn { turn: *turn, lang: *lang, text: text.clone() })
                    }
                    _ => None,
                };
                // Nobody reads any more: the app closed the conversation.
                let _ = spoken.send(event);
                if let Some(job) = job {
                    let _ = settle.send(job);
                }
            };
            let end = catch_unwind(AssertUnwindSafe(|| hear(&hearing, &mut emit)));
            let reason = end.unwrap_or_else(|_| {
                hearing.lock().stop.get_or_insert(StopReason::Failed);
                StopReason::Failed
            });
            if let Some(turn) = open_turn {
                let _ = spoken.send(Event::Dropped { turn });
            }
            let _ = settle.send(Settle::Stop(reason));
        });

        spawn("tnt-translate", move || {
            for job in settling {
                let event = match job {
                    Settle::Turn { turn, lang, text } => {
                        match catch_unwind(AssertUnwindSafe(|| translate(lang, &text))) {
                            Ok(Ok(text)) => Event::Translated { turn, text },
                            _ => Event::TranslationFailed { turn },
                        }
                    }
                    Settle::Stop(reason) => Event::Stopped { reason },
                };
                let _ = events.send(event);
            }
        });

        Conversation { inbox, events: Mutex::new(Some(receiver)) }
    }

    /// 16 kHz mono from the microphone. Only copies, so it can run on the thread that reads the hardware.
    pub fn push(&self, audio: &[f32]) {
        let mut waiting = self.inbox.lock();
        if waiting.stop.is_some() {
            return;
        }
        waiting.audio.extend_from_slice(audio);
        let Waiting { level, events, .. } = &mut *waiting;
        level.push(audio, |value| {
            let _ = events.send(Event::Level { value });
        });
        self.inbox.arrived.notify_one();
    }

    /// The first reason counts. `Stopped` follows once every turn is settled.
    pub fn stop(&self, reason: StopReason) {
        self.inbox.lock().stop.get_or_insert(reason);
        self.inbox.arrived.notify_one();
    }

    /// Waits for the next event. None after `Stopped`.
    pub fn next_event(&self) -> Option<Event> {
        let mut events = self.events.lock().unwrap_or_else(|e| e.into_inner());
        let event = events.as_ref()?.recv().ok();
        if matches!(event, None | Some(Event::Stopped { .. })) {
            *events = None;
        }
        event
    }
}

impl Drop for Conversation {
    fn drop(&mut self) {
        self.stop(StopReason::Interrupted);
    }
}

/// Feeds a listener from the inbox until it says stop.
pub fn listen<S: Senses>(mut listener: Listener<S>, inbox: &Inbox, emit: &mut dyn FnMut(Event)) -> StopReason {
    loop {
        let (audio, stop) = inbox.take();
        for step in audio.chunks(STEP) {
            listener.push(step).into_iter().for_each(&mut *emit);
        }
        if let Some(reason) = stop {
            listener.finish().into_iter().for_each(emit);
            return reason;
        }
    }
}

fn spawn(name: &str, body: impl FnOnce() + Send + 'static) {
    thread::Builder::new().name(name.into()).spawn(body).expect("the system can start a thread");
}

/// Loudness as the wires show it: 0 is a quiet room, 1 a raised voice near the phone.
#[derive(Default)]
struct Level {
    energy: f32,
    samples: usize,
}

impl Level {
    fn push(&mut self, audio: &[f32], mut report: impl FnMut(f32)) {
        for x in audio {
            self.energy += x * x;
            self.samples += 1;
            if self.samples == LEVEL_WINDOW {
                let decibels = 10.0 * (self.energy / LEVEL_WINDOW as f32).max(1e-10).log10();
                report(((decibels + 55.0) / 40.0).clamp(0.0, 1.0));
                *self = Level::default();
            }
        }
    }
}
