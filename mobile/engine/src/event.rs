use std::fmt::Write;
use std::str::FromStr;

use crate::lang::Lang;

/// `ListenEvent` in mobile/modules/tnt-engine/src/TntEngine.types.ts, which also documents the order they come in.
#[derive(Clone, PartialEq, Debug)]
pub enum Event {
    Level { value: f32 },
    Hearing { turn: u32, lang: Option<Lang>, text: String },
    Heard { turn: u32, lang: Lang, text: String },
    Dropped { turn: u32 },
    Translated { turn: u32, text: String },
    TranslationFailed { turn: u32 },
    Stopped { reason: StopReason },
}

impl Event {
    pub fn to_json(&self) -> String {
        match self {
            Event::Level { value } => format!(r#"{{"type":"level","value":{value}}}"#),
            Event::Hearing { turn, lang, text } => {
                let lang = lang.map_or("null".into(), |lang| quoted(lang.code()));
                format!(r#"{{"type":"hearing","turn":{turn},"lang":{lang},"text":{}}}"#, quoted(text))
            }
            Event::Heard { turn, lang, text } => {
                format!(r#"{{"type":"heard","turn":{turn},"lang":{},"text":{}}}"#, quoted(lang.code()), quoted(text))
            }
            Event::Dropped { turn } => format!(r#"{{"type":"dropped","turn":{turn}}}"#),
            Event::Translated { turn, text } => {
                format!(r#"{{"type":"translated","turn":{turn},"text":{}}}"#, quoted(text))
            }
            Event::TranslationFailed { turn } => format!(r#"{{"type":"translationFailed","turn":{turn}}}"#),
            Event::Stopped { reason } => format!(r#"{{"type":"stopped","reason":{}}}"#, quoted(reason.code())),
        }
    }
}

fn quoted(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    out.push('"');
    for c in text.chars() {
        match c {
            '"' | '\\' => out.extend(['\\', c]),
            c if c < ' ' => write!(out, "\\u{:04x}", c as u32).expect("a String takes any text"),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum StopReason {
    User,
    Interrupted,
    Failed,
}

impl StopReason {
    const ALL: [StopReason; 3] = [StopReason::User, StopReason::Interrupted, StopReason::Failed];

    fn code(self) -> &'static str {
        match self {
            StopReason::User => "user",
            StopReason::Interrupted => "interrupted",
            StopReason::Failed => "failed",
        }
    }
}

impl FromStr for StopReason {
    type Err = String;

    fn from_str(code: &str) -> Result<StopReason, String> {
        StopReason::ALL.into_iter().find(|r| r.code() == code).ok_or_else(|| format!("unknown reason {code:?}"))
    }
}
