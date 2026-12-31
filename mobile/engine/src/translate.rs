use std::collections::HashMap;
use std::sync::Arc;

use offline_mt::{Translator, restore_half_spaces};

use crate::lang::Lang;
use crate::models::{Hop, ModelFiles, route};

pub type Translators = HashMap<Hop, Arc<Translator>>;

pub fn load(files: &dyn ModelFiles, hop: Hop) -> Result<Arc<Translator>, String> {
    let (name, vocabulary) = (hop.model(), hop.vocabulary());
    let (model, vocabulary) = (files.open(&name)?, files.open(&vocabulary)?);
    let translator = Translator::from_bytes((*model).as_ref(), (*vocabulary).as_ref());
    Ok(Arc::new(translator.map_err(|e| format!("{name}: {e}"))?))
}

pub fn translate(loaded: &Translators, from: Lang, to: Lang, text: &str) -> Result<String, String> {
    let mut text = text.to_string();
    for hop in route(from, to) {
        let translator = loaded.get(&hop).ok_or_else(|| format!("{} is not loaded", hop.model()))?;
        text = translator.translate(&text);
        if hop.to == Lang::Fa {
            text = restore_half_spaces(&text);
        }
    }
    Ok(text)
}
