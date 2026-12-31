//! Offline translation between English, Turkish, Persian and Arabic.
//!
//! [`Translator`] runs one model, for example `en -> tr`.

mod persian;
mod split;

pub use persian::restore_half_spaces;

use fxtranslate::engine::Engine;

/// One translation model, for one direction.
pub struct Translator {
    engine: Engine,
}

const _: () = {
    const fn assert_send_sync<T: Send + Sync>() {}
    assert_send_sync::<Translator>();
};

impl Translator {
    /// Copies the weights, so the bytes are not needed afterwards.
    pub fn from_bytes(model: &[u8], vocab: &[u8]) -> Result<Translator, String> {
        Ok(Translator { engine: Engine::from_bytes(model, vocab, vocab)? })
    }

    /// Translate text of any length. Sentences are translated one by one; the whitespace
    /// between them, including line breaks, is kept.
    pub fn translate(&self, text: &str) -> String {
        let text = ascii_digits(text);
        let count = |s: &str| self.engine.src_ids(s).len();
        let mut out = String::with_capacity(text.len());
        for piece in split::pieces(&text, &count) {
            match piece {
                split::Piece::Text(s) => out.push_str(drop_dialogue_dash(s, &self.sentence(s))),
                split::Piece::Space(s) => out.push_str(s),
            }
        }
        out
    }

    /// The batch call caches the cross-attention keys, which `Engine::translate` computes
    /// again for every output token. The output is the same.
    fn sentence(&self, s: &str) -> String {
        self.engine.translate_batch(&[s]).remove(0)
    }
}

/// Persian and Arabic digits are missing from the vocabularies, and the models garble long
/// numbers written with them: a phone number came out with repeated digits. ASCII digits are
/// copied through correctly.
fn ascii_digits(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '۰'..='۹' => (b'0' + (c as u32 - '۰' as u32) as u8) as char,
            '٠'..='٩' => (b'0' + (c as u32 - '٠' as u32) as u8) as char,
            _ => c,
        })
        .collect()
}

/// The models learned partly from film subtitles and sometimes open a short phrase with a
/// dialogue dash: "Good night." becomes "- İyi geceler.". Remove one the source does not have.
fn drop_dialogue_dash<'a>(source: &str, translation: &'a str) -> &'a str {
    if source.starts_with(['-', '–', '—']) {
        return translation;
    }
    translation.strip_prefix("- ").unwrap_or(translation)
}

/// The int8 kernel this CPU runs: `dotprod`, `neon`, `avx2`, `sse2` or `scalar`.
pub fn backend() -> &'static str {
    fxtranslate::gemm::backend()
}
