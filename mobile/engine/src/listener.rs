//! Audio in, turns out. A turn is one person speaking until they pause.
//!
//! No threads and no clock: time is the audio itself, so a WAV file and a microphone behave the same.

use crate::event::Event;
use crate::lang::Lang;

pub const SAMPLE_RATE: usize = 16_000;
/// 32 ms, the step of the voice detector.
pub const CHUNK: usize = 512;

const fn ms(n: usize) -> usize {
    n * SAMPLE_RATE / 1000
}

/// Audio kept from before the voice detector woke up; it wakes a little late.
const LEAD_IN: usize = ms(480);
/// Speech after which the language is chosen, so words can show.
const FIRST_LOOK: usize = ms(1000);
/// Speech after which that choice is checked, once.
const SECOND_LOOK: usize = ms(2000);
/// A turn that ends before `SECOND_LOOK` is still checked if it has this much speech the first look did not hear.
const NEW_SPEECH: usize = ms(250);
/// Silence after which a turn shorter than `FIRST_LOOK` is judged on what there is.
const SHORT_PAUSE: usize = ms(320);
/// Silence that ends a turn when the speaker sounds finished. People reading aloud pause up to 0.7 s mid-sentence.
const PAUSE: usize = ms(1000);
/// Silence that ends any turn. The recognizer closes its sentence here too.
const LONG_PAUSE: usize = ms(1600);

/// The models, as the listener needs them.
pub trait Senses {
    type Scribe: Scribe;
    /// Whether the next `CHUNK` samples hold a voice.
    fn voiced(&mut self, chunk: &[f32]) -> bool;
    /// Which of the pair is spoken. None: no speech in there.
    fn language(&self, audio: &[f32]) -> Option<Lang>;
    fn scribe(&self, lang: Lang) -> Self::Scribe;
}

/// Writes down one turn in one language.
pub trait Scribe {
    /// `voiced`: whether this audio ends in a voice.
    fn push(&mut self, audio: &[f32], voiced: bool);
    fn text(&self) -> String;
    /// Whether the speaker sounded finished at the pause they are in.
    fn sounds_finished(&self) -> bool;
    fn finish(self) -> String;
}

struct Turn {
    id: u32,
    speech: usize,
    silence: usize,
}

impl Turn {
    fn hear(&mut self, voiced: bool) {
        if voiced {
            self.speech += CHUNK;
            self.silence = 0;
        } else {
            self.silence += CHUNK;
        }
    }
}

struct Writing<S> {
    turn: Turn,
    lang: Lang,
    scribe: S,
    shown: String,
}

impl<S: Scribe> Writing<S> {
    /// Writes a whole turn so far in `lang`.
    fn start(turn: Turn, lang: Lang, mut scribe: S, audio: &[f32], out: &mut Vec<Event>) -> Writing<S> {
        scribe.push(audio, turn.silence == 0);
        let shown = scribe.text();
        out.push(Event::Hearing { turn: turn.id, lang: Some(lang), text: shown.clone() });
        Writing { turn, lang, scribe, shown }
    }

    fn hear(&mut self, chunk: &[f32], voiced: bool, out: &mut Vec<Event>) {
        self.turn.hear(voiced);
        self.scribe.push(chunk, voiced);
        let text = self.scribe.text();
        if text != self.shown {
            out.push(Event::Hearing { turn: self.turn.id, lang: Some(self.lang), text: text.clone() });
            self.shown = text;
        }
    }

    fn is_over(&self) -> bool {
        self.turn.silence >= LONG_PAUSE || (self.turn.silence >= PAUSE && self.scribe.sounds_finished())
    }

    fn close(self, out: &mut Vec<Event>) {
        let (turn, lang) = (self.turn.id, self.lang);
        let text = self.scribe.finish();
        out.push(if text.is_empty() { Event::Dropped { turn } } else { Event::Heard { turn, lang, text } });
    }
}

enum State<S> {
    /// Nobody is speaking.
    Quiet { lead_in: Vec<f32> },
    /// Somebody is speaking, in a language not known yet.
    Unplaced { turn: Turn, audio: Vec<f32> },
    /// Writing in the likely language. The audio is kept so the turn can start over in the other one.
    Likely { writing: Writing<S>, audio: Vec<f32>, judged_on: usize },
    /// Writing in a language that will not change any more.
    Sure(Writing<S>),
}

impl<S> State<S> {
    fn quiet() -> State<S> {
        State::Quiet { lead_in: Vec::new() }
    }
}

pub struct Listener<S: Senses> {
    senses: S,
    state: State<S::Scribe>,
    /// Less than a `CHUNK`, waiting for the rest.
    pending: Vec<f32>,
    turns: u32,
}

impl<S: Senses> Listener<S> {
    pub fn new(senses: S) -> Listener<S> {
        Listener { senses, state: State::quiet(), pending: Vec::new(), turns: 0 }
    }

    pub fn push(&mut self, audio: &[f32]) -> Vec<Event> {
        let mut out = Vec::new();
        self.pending.extend_from_slice(audio);
        let whole = self.pending.len() / CHUNK * CHUNK;
        let ready: Vec<f32> = self.pending.drain(..whole).collect();
        for chunk in ready.chunks_exact(CHUNK) {
            self.step(chunk, &mut out);
        }
        out
    }

    /// No more audio: settles the turn in progress.
    pub fn finish(mut self) -> Vec<Event> {
        let mut out = Vec::new();
        if !self.pending.is_empty() {
            let mut last = std::mem::take(&mut self.pending);
            last.resize(CHUNK, 0.0);
            self.step(&last, &mut out);
        }
        match std::mem::replace(&mut self.state, State::quiet()) {
            State::Quiet { .. } => {}
            State::Unplaced { turn, audio } => match self.senses.language(&audio) {
                Some(lang) => {
                    Writing::start(turn, lang, self.senses.scribe(lang), &audio, &mut out).close(&mut out);
                }
                None => out.push(Event::Dropped { turn: turn.id }),
            },
            State::Likely { writing, audio, judged_on } => {
                self.settle_language(writing, &audio, judged_on, &mut out).close(&mut out);
            }
            State::Sure(writing) => writing.close(&mut out),
        }
        out
    }

    fn step(&mut self, chunk: &[f32], out: &mut Vec<Event>) {
        let voiced = self.senses.voiced(chunk);
        self.state = match std::mem::replace(&mut self.state, State::quiet()) {
            State::Quiet { mut lead_in } => {
                lead_in.extend_from_slice(chunk);
                if voiced {
                    self.turns += 1;
                    let turn = Turn { id: self.turns, speech: CHUNK, silence: 0 };
                    out.push(Event::Hearing { turn: turn.id, lang: None, text: String::new() });
                    State::Unplaced { turn, audio: lead_in }
                } else {
                    State::Quiet { lead_in: tail(lead_in) }
                }
            }
            State::Unplaced { mut turn, mut audio } => {
                turn.hear(voiced);
                audio.extend_from_slice(chunk);
                let paused = turn.silence >= SHORT_PAUSE;
                if turn.speech < FIRST_LOOK && !paused {
                    State::Unplaced { turn, audio }
                } else if let Some(lang) = self.senses.language(&audio) {
                    let judged_on = turn.speech;
                    let writing = Writing::start(turn, lang, self.senses.scribe(lang), &audio, out);
                    State::Likely { writing, audio, judged_on }
                } else if paused {
                    out.push(Event::Dropped { turn: turn.id });
                    State::Quiet { lead_in: tail(audio) }
                } else {
                    State::Unplaced { turn, audio }
                }
            }
            State::Likely { mut writing, mut audio, judged_on } => {
                audio.extend_from_slice(chunk);
                writing.hear(chunk, voiced, out);
                let over = writing.is_over();
                if over || writing.turn.speech >= SECOND_LOOK {
                    let writing = self.settle_language(writing, &audio, judged_on, out);
                    if over { close(writing, out) } else { State::Sure(writing) }
                } else {
                    State::Likely { writing, audio, judged_on }
                }
            }
            State::Sure(mut writing) => {
                writing.hear(chunk, voiced, out);
                if writing.is_over() { close(writing, out) } else { State::Sure(writing) }
            }
        };
    }

    /// The second look: starts the turn over if it was in the other language after all.
    fn settle_language(
        &self,
        writing: Writing<S::Scribe>,
        audio: &[f32],
        judged_on: usize,
        out: &mut Vec<Event>,
    ) -> Writing<S::Scribe> {
        if writing.turn.speech < judged_on + NEW_SPEECH {
            return writing;
        }
        match self.senses.language(audio) {
            Some(lang) if lang != writing.lang => {
                Writing::start(writing.turn, lang, self.senses.scribe(lang), audio, out)
            }
            _ => writing,
        }
    }
}

fn close<S: Scribe>(writing: Writing<S>, out: &mut Vec<Event>) -> State<S> {
    writing.close(out);
    State::quiet()
}

fn tail(mut audio: Vec<f32>) -> Vec<f32> {
    audio.drain(..audio.len().saturating_sub(LEAD_IN));
    audio
}
