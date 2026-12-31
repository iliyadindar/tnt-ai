use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};

use tinyasr::{Files, Models};

use crate::conversation::{Conversation, listen};
use crate::cores;
use crate::ears::{Ears, PairModels, PairSenses};
use crate::lang::{Lang, Pair};
use crate::listener::Listener;
use crate::models::{self, Hop, ModelFiles, VOICE_DETECTOR};
use crate::translate::{Translators, translate};

/// The models in memory. A running conversation keeps its own hold on the ones it uses.
#[derive(Default)]
struct Loaded {
    ears: Option<Arc<Ears>>,
    recognizers: HashMap<&'static str, Arc<Models>>,
    translators: Translators,
}

pub struct Engine {
    files: Box<dyn ModelFiles>,
    loaded: Mutex<Loaded>,
}

impl Engine {
    /// Reads nothing yet.
    pub fn new(files: impl ModelFiles + 'static) -> Engine {
        Engine { files: Box::new(files), loaded: Mutex::default() }
    }

    /// Loads what this pair needs and frees the rest.
    pub fn prepare(&self, pair: Pair) -> Result<(), String> {
        self.load(pair).map(drop)
    }

    pub fn listen(&self, pair: Pair) -> Result<Conversation, String> {
        let (models, translators) = self.load(pair)?;
        Ok(Conversation::start(
            move |inbox, emit| {
                cores::claim_fast();
                listen(Listener::new(PairSenses::new(&models)), inbox, emit)
            },
            move |from, text| translate(&translators, from, pair.other(from), text),
        ))
    }

    pub fn translate(&self, text: &str, from: Lang, to: Lang) -> Result<String, String> {
        let hops = models::route(from, to);
        let translators = {
            let mut loaded = self.lock();
            self.load_translators(&mut loaded, &hops)?;
            loaded.translators.clone()
        };
        translate(&translators, from, to, text)
    }

    fn load(&self, pair: Pair) -> Result<(PairModels, Translators), String> {
        let hops = models::routes(pair);
        let names = pair.langs().map(models::recognizer);
        let mut loaded = self.lock();
        loaded.recognizers.retain(|name, _| names.contains(name));
        loaded.translators.retain(|hop, _| hops.contains(hop));

        let ears = match &loaded.ears {
            Some(ears) => ears.clone(),
            None => loaded.ears.insert(Arc::new(Ears::load(&*self.files)?)).clone(),
        };
        for name in names {
            if !loaded.recognizers.contains_key(name) {
                let models = self.load_recognizer(name)?;
                loaded.recognizers.insert(name, Arc::new(models));
            }
        }
        self.load_translators(&mut loaded, &hops)?;
        let recognizers = names.map(|name| loaded.recognizers[name].clone());
        Ok((PairModels { ears, pair, recognizers }, loaded.translators.clone()))
    }

    fn load_recognizer(&self, name: &str) -> Result<Models, String> {
        let (asr, vad) = (self.files.open(name)?, self.files.open(VOICE_DETECTOR)?);
        let files = Files { asr: (*asr).as_ref(), vad: (*vad).as_ref() };
        let mut models = Models::load(files).map_err(|e| format!("{name}: {e}"))?;
        models.set_threads(cores::fast_count());
        Ok(models)
    }

    fn load_translators(&self, loaded: &mut Loaded, hops: &[Hop]) -> Result<(), String> {
        for hop in hops {
            if !loaded.translators.contains_key(hop) {
                loaded.translators.insert(*hop, crate::translate::load(&*self.files, *hop)?);
            }
        }
        Ok(())
    }

    fn lock(&self) -> MutexGuard<'_, Loaded> {
        // Models go in whole, so a panic while loading one leaves the rest usable.
        self.loaded.lock().unwrap_or_else(|e| e.into_inner())
    }
}
