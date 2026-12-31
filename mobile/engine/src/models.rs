//! Which model files each language needs, and how to open them. Adding a language starts with the tables here.

use crate::lang::{Lang, Pair};

pub const VOICE_DETECTOR: &str = "silero_vad.onnx";
pub const LANGUAGE_DETECTOR: &str = "tinylid.bin";

/// The recognizer for a language. One file can serve several.
pub fn recognizer(lang: Lang) -> &'static str {
    match lang {
        Lang::En | Lang::Fa => "en-fa.tzf",
        Lang::Tr => "tr-az.tzf",
        Lang::Ar => "ar.tzf",
    }
}

/// One translation model: Mozilla trains each direction to or from English.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct Hop {
    pub from: Lang,
    pub to: Lang,
}

impl Hop {
    pub fn model(self) -> String {
        format!("model.{}{}.intgemm.alphas.bin", self.from.code(), self.to.code())
    }

    pub fn vocabulary(self) -> String {
        format!("vocab.{}{}.spm", self.from.code(), self.to.code())
    }
}

/// The models a translation goes through, in order.
pub fn route(from: Lang, to: Lang) -> Vec<Hop> {
    match (from, to) {
        _ if from == to => vec![],
        (Lang::En, _) | (_, Lang::En) => vec![Hop { from, to }],
        _ => vec![Hop { from, to: Lang::En }, Hop { from: Lang::En, to }],
    }
}

/// Every model needed to translate between the two, both ways.
pub fn routes(pair: Pair) -> Vec<Hop> {
    let [red, blue] = pair.langs();
    [route(red, blue), route(blue, red)].concat()
}

/// Where the model files live: the APK on Android, a folder elsewhere.
pub trait ModelFiles: Send + Sync {
    fn open(&self, name: &str) -> Result<Box<dyn AsRef<[u8]> + '_>, String>;
}

#[cfg(not(target_os = "android"))]
pub struct Folder(pub std::path::PathBuf);

#[cfg(not(target_os = "android"))]
impl ModelFiles for Folder {
    fn open(&self, name: &str) -> Result<Box<dyn AsRef<[u8]> + '_>, String> {
        Ok(Box::new(std::fs::read(self.0.join(name)).map_err(|e| format!("{name}: {e}"))?))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn languages_other_than_english_meet_in_english() {
        let hops = |from, to| route(from, to).iter().map(|h| h.model()).collect::<Vec<_>>();
        assert_eq!(hops(Lang::Tr, Lang::En), ["model.tren.intgemm.alphas.bin"]);
        assert_eq!(hops(Lang::Tr, Lang::Fa), ["model.tren.intgemm.alphas.bin", "model.enfa.intgemm.alphas.bin"]);
        assert!(hops(Lang::Ar, Lang::Ar).is_empty());
    }
}
