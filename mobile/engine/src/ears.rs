//! The listener's senses, made of tinyasr's models.

use std::sync::Arc;

use tinyasr::{Models, Options, Session, Vad, VadState, Word, lid};

use crate::lang::{Lang, Pair};
use crate::listener::{Scribe, Senses};
use crate::models::{LANGUAGE_DETECTOR, ModelFiles, VOICE_DETECTOR};

/// Silero's own hysteresis: a voice starts above the first and lasts until the second.
const VOICE_ON: f32 = 0.5;
const VOICE_OFF: f32 = 0.35;

/// What hears a voice and tells its language, whatever the pair.
pub struct Ears {
    vad: Vad,
    lid: lid::Model,
}

impl Ears {
    pub fn load(files: &dyn ModelFiles) -> Result<Ears, String> {
        let vad = files.open(VOICE_DETECTOR)?;
        let mut lid = lid::Model::from_bytes((*files.open(LANGUAGE_DETECTOR)?).as_ref())?;
        lid.set_vad((*vad).as_ref())?;
        Ok(Ears { vad: Vad::from_onnx((*vad).as_ref())?, lid })
    }
}

/// The models for one pair, shared with the engine that loaded them.
#[derive(Clone)]
pub struct PairModels {
    pub ears: Arc<Ears>,
    pub pair: Pair,
    /// In the order of `pair.langs()`.
    pub recognizers: [Arc<Models>; 2],
}

pub struct PairSenses<'m> {
    models: &'m PairModels,
    stream: VadState,
    speaking: bool,
}

impl<'m> PairSenses<'m> {
    pub fn new(models: &'m PairModels) -> PairSenses<'m> {
        PairSenses { models, stream: VadState::new(), speaking: false }
    }
}

impl<'m> Senses for PairSenses<'m> {
    type Scribe = SessionScribe<'m>;

    fn voiced(&mut self, chunk: &[f32]) -> bool {
        let p = self.models.ears.vad.chunk(&mut self.stream, chunk);
        self.speaking = p > VOICE_ON || (self.speaking && p > VOICE_OFF);
        self.speaking
    }

    fn language(&self, audio: &[f32]) -> Option<Lang> {
        let langs = self.models.pair.langs();
        let (code, _) = self.models.ears.lid.detect(audio, &langs.map(Lang::code))?;
        langs.into_iter().find(|l| l.code() == code)
    }

    fn scribe(&self, lang: Lang) -> SessionScribe<'m> {
        let side = self.models.pair.langs().iter().position(|l| *l == lang).expect("a language of the pair");
        let session = Session::new(&self.models.recognizers[side], lang.code(), Options::default())
            .expect("the engine loads a recognizer that has this language");
        SessionScribe { session, said: String::new(), open: String::new(), settled: false }
    }
}

pub struct SessionScribe<'m> {
    session: Session<'m>,
    /// Words that will not change.
    said: String,
    /// Words that still can.
    open: String,
    /// Nothing was said since the last words in `said`.
    settled: bool,
}

impl SessionScribe<'_> {
    fn take(&mut self, events: Vec<tinyasr::Event>) {
        for event in events {
            match event {
                tinyasr::Event::Commit(words) => {
                    append(&mut self.said, &words);
                    self.settled = true;
                }
                tinyasr::Event::Partial { open, tail } => {
                    self.open.clear();
                    append(&mut self.open, &open);
                    append(&mut self.open, &tail);
                }
                // Replace needs tinyasr's paragraph model and Eou its end-of-turn head. We ship neither.
                tinyasr::Event::Replace(_) | tinyasr::Event::Eou { .. } => {}
            }
        }
    }
}

impl Scribe for SessionScribe<'_> {
    fn push(&mut self, audio: &[f32], voiced: bool) {
        let events = self.session.push(audio);
        self.take(events);
        if voiced {
            self.settled = false;
        }
    }

    fn text(&self) -> String {
        match (self.said.is_empty(), self.open.is_empty()) {
            (_, true) => self.said.clone(),
            (true, _) => self.open.clone(),
            _ => format!("{} {}", self.said, self.open),
        }
    }

    /// The recognizer rereads the sentence at every pause and ends it with a mark when it sounds complete. It did at
    /// all 20 sentence ends measured, and left the mark out at a third of the places a sentence was cut short.
    fn sounds_finished(&self) -> bool {
        let text = if self.open.is_empty() { &self.said } else { &self.open };
        text.ends_with(['.', '!', '?', '؟']) && !text.ends_with("...")
    }

    fn finish(mut self) -> String {
        // With only silence left to read, the recognizer sometimes hears words in it.
        if !(self.settled && self.open.is_empty()) {
            let events = self.session.finish();
            self.take(events);
        }
        self.said
    }
}

fn append(text: &mut String, words: &[Word]) {
    for word in words {
        if !text.is_empty() && !word.join {
            text.push(' ');
        }
        text.push_str(&word.text);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_are_spaced_unless_joined() {
        let word = |text: &str, join| Word { text: text.into(), start: 0.0, end: 0.0, join };
        let mut text = String::new();
        append(&mut text, &[word("Hello", false), word("there", false)]);
        append(&mut text, &[word(".", true), word("Hi", false)]);
        assert_eq!(text, "Hello there. Hi");
    }
}
