//! Turns and event order, with scripted senses instead of models: a sample's value says what it is.

mod common;

use std::sync::mpsc::channel;
use std::time::Duration;

use common::{assert_contract, drain};
use tnt_core::listener::{CHUNK, Listener, SAMPLE_RATE, Scribe, Senses};
use tnt_core::{Conversation, Event, Lang, StopReason, listen};

const SILENCE: f32 = 0.0;
const TURKISH: f32 = 0.1;
const PERSIAN: f32 = 0.2;
/// Turkish that ends in the middle of a sentence.
const TRAILING_OFF: f32 = 0.3;
const COUGH: f32 = 0.9;

struct Scripted;

fn is(sample: f32, kind: f32) -> bool {
    (sample - kind).abs() < 0.01
}

impl Senses for Scripted {
    type Scribe = Notes;

    fn voiced(&mut self, chunk: &[f32]) -> bool {
        !is(chunk[0], SILENCE)
    }

    /// The language there is more of.
    fn language(&self, audio: &[f32]) -> Option<Lang> {
        let count = |kind| audio.iter().filter(|x| is(**x, kind)).count();
        let (turkish, persian) = (count(TURKISH) + count(TRAILING_OFF), count(PERSIAN));
        (turkish + persian > 0).then_some(if persian > turkish { Lang::Fa } else { Lang::Tr })
    }

    fn scribe(&self, lang: Lang) -> Notes {
        Notes { lang, heard: 0, last: SILENCE }
    }
}

/// Writes one word per 0.32 s of speech.
struct Notes {
    lang: Lang,
    heard: usize,
    last: f32,
}

impl Scribe for Notes {
    fn push(&mut self, audio: &[f32], voiced: bool) {
        let mut speech = audio.iter().filter(|x| !is(**x, SILENCE));
        self.heard += speech.clone().count();
        if voiced {
            self.last = *speech.next_back().unwrap_or(&self.last);
        }
    }

    fn text(&self) -> String {
        vec![self.lang.code(); self.heard / (10 * CHUNK)].join(" ")
    }

    fn sounds_finished(&self) -> bool {
        !is(self.last, TRAILING_OFF)
    }

    fn finish(self) -> String {
        self.text()
    }
}

fn audio(parts: &[(f32, f32)]) -> Vec<f32> {
    parts.iter().flat_map(|&(kind, secs)| vec![kind; (secs * SAMPLE_RATE as f32) as usize]).collect()
}

/// Every event of a listener fed `parts`, in microphone-sized pieces.
fn events(parts: &[(f32, f32)]) -> Vec<Event> {
    let mut listener = Listener::new(Scripted);
    let mut events: Vec<Event> = audio(parts).chunks(800).flat_map(|piece| listener.push(piece)).collect();
    events.extend(listener.finish());
    events
}

/// (turn, language) of every turn with words, and None for the dropped ones.
fn turns(events: &[Event]) -> Vec<(u32, Option<Lang>)> {
    let settled = |event: &Event| match event {
        Event::Heard { turn, lang, .. } => Some((*turn, Some(*lang))),
        Event::Dropped { turn } => Some((*turn, None)),
        _ => None,
    };
    events.iter().filter_map(settled).collect()
}

fn languages_shown(events: &[Event]) -> Vec<Option<Lang>> {
    let mut shown = Vec::new();
    for event in events {
        if let Event::Hearing { lang, .. } = event
            && shown.last() != Some(lang)
        {
            shown.push(*lang);
        }
    }
    shown
}

#[test]
fn a_finished_speaker_needs_one_second_of_silence() {
    let two = events(&[(TURKISH, 3.0), (SILENCE, 1.2), (PERSIAN, 3.0), (SILENCE, 1.2)]);
    assert_eq!(turns(&two), [(1, Some(Lang::Tr)), (2, Some(Lang::Fa))]);
    let one = events(&[(TURKISH, 3.0), (SILENCE, 0.8), (TURKISH, 3.0)]);
    assert_eq!(turns(&one), [(1, Some(Lang::Tr))]);
}

#[test]
fn an_unfinished_speaker_gets_longer_to_think() {
    let one = events(&[(TRAILING_OFF, 3.0), (SILENCE, 1.5), (TURKISH, 2.0)]);
    assert_eq!(turns(&one), [(1, Some(Lang::Tr))]);
    let two = events(&[(TRAILING_OFF, 3.0), (SILENCE, 2.0), (TURKISH, 2.0)]);
    assert_eq!(turns(&two), [(1, Some(Lang::Tr)), (2, Some(Lang::Tr))]);
}

#[test]
fn language_is_null_until_known_and_then_stays() {
    assert_eq!(languages_shown(&events(&[(PERSIAN, 4.0)])), [None, Some(Lang::Fa)]);
}

#[test]
fn a_wrong_first_guess_is_corrected_once_with_all_its_words() {
    let events = events(&[(TURKISH, 0.7), (PERSIAN, 5.0), (SILENCE, 2.0)]);
    assert_eq!(languages_shown(&events), [None, Some(Lang::Tr), Some(Lang::Fa)]);
    let Some(Event::Heard { lang: Lang::Fa, text, .. }) = events.last() else { panic!("{events:?}") };
    // 5.7 s of speech: the words from before the correction are there too
    assert_eq!(text.split(' ').count(), 17);
}

#[test]
fn a_short_turn_is_corrected_when_it_ends() {
    let events = events(&[(TURKISH, 0.7), (PERSIAN, 1.0), (SILENCE, 2.0)]);
    assert_eq!(turns(&events), [(1, Some(Lang::Fa))]);
}

#[test]
fn one_word_is_a_turn_and_a_cough_is_not() {
    let events = events(&[(PERSIAN, 0.4), (SILENCE, 1.5), (COUGH, 0.3), (SILENCE, 1.0), (TURKISH, 0.5)]);
    assert_eq!(turns(&events), [(1, Some(Lang::Fa)), (2, None), (3, Some(Lang::Tr))]);
}

#[test]
fn silence_says_nothing() {
    assert!(events(&[(SILENCE, 10.0)]).is_empty());
}

fn converse(
    parts: &[(f32, f32)],
    translate: impl Fn(Lang, &str) -> Result<String, String> + Send + 'static,
) -> Conversation {
    let conversation =
        Conversation::start(|inbox, emit| listen(Listener::new(Scripted), inbox, emit), translate);
    for piece in audio(parts).chunks(800) {
        conversation.push(piece);
    }
    conversation
}

#[test]
fn stop_waits_for_slow_translations_and_keeps_their_order() {
    let parts = [(TURKISH, 2.0), (SILENCE, 1.1), (PERSIAN, 2.0), (SILENCE, 1.1), (TURKISH, 2.0)];
    let conversation = converse(&parts, |from, _| {
        std::thread::sleep(Duration::from_millis(150));
        Ok(format!("from {}", from.code()))
    });
    conversation.stop(StopReason::User);
    conversation.stop(StopReason::Interrupted);
    let events = drain(&conversation);
    assert_contract(&events);
    let translated: Vec<_> = events.iter().filter(|e| matches!(e, Event::Translated { .. })).cloned().collect();
    let expected = |turn, text: &str| Event::Translated { turn, text: text.into() };
    assert_eq!(translated, [expected(1, "from tr"), expected(2, "from fa"), expected(3, "from tr")]);
    assert_eq!(events.last(), Some(&Event::Stopped { reason: StopReason::User }));
    let levels = events.iter().filter(|e| matches!(e, Event::Level { .. })).count();
    assert_eq!(levels, 164, "20 a second for 8.2 s");
    assert_eq!(conversation.next_event(), None);
}

#[test]
fn a_new_turn_does_not_wait_for_a_translation() {
    let (release, wait) = channel::<()>();
    let wait = std::sync::Mutex::new(wait);
    let conversation = converse(&[(TURKISH, 2.0), (SILENCE, 1.1), (PERSIAN, 2.0)], move |_, _| {
        wait.lock().unwrap().recv().map_err(|e| e.to_string())?;
        Ok("done".into())
    });
    let mut events = Vec::new();
    while !matches!(events.last(), Some(Event::Hearing { turn: 2, .. })) {
        events.push(conversation.next_event().unwrap());
    }
    assert!(!events.iter().any(|e| matches!(e, Event::Translated { .. })));
    release.send(()).unwrap();
    release.send(()).unwrap();
    conversation.stop(StopReason::User);
    events.extend(drain(&conversation));
    assert_contract(&events);
}

#[test]
fn a_failed_or_crashed_translation_fails_only_its_turn() {
    let parts = [(TURKISH, 2.0), (SILENCE, 1.1), (PERSIAN, 2.0), (SILENCE, 1.1), (TURKISH, 2.0)];
    let turn = std::sync::atomic::AtomicU32::new(0);
    let conversation = converse(&parts, move |_, _| match turn.fetch_add(1, std::sync::atomic::Ordering::SeqCst) {
        0 => Err("no".into()),
        1 => panic!("this panic is part of the test"),
        _ => Ok("fine".into()),
    });
    conversation.stop(StopReason::User);
    let events = drain(&conversation);
    assert_contract(&events);
    let count = |e: &Event| events.iter().filter(|x| *x == e).count();
    assert_eq!(count(&Event::TranslationFailed { turn: 1 }) + count(&Event::TranslationFailed { turn: 2 }), 2);
    assert_eq!(count(&Event::Translated { turn: 3, text: "fine".into() }), 1);
}

#[test]
fn a_crash_while_hearing_still_settles_the_turn() {
    let conversation = Conversation::start(
        |inbox, emit| {
            let mut pieces = 0;
            listen(Listener::new(Scripted), inbox, &mut |event| {
                pieces += 1;
                assert!(pieces < 3, "this panic is part of the test");
                emit(event);
            })
        },
        |_, text| Ok(text.into()),
    );
    conversation.push(&audio(&[(TURKISH, 5.0)]));
    let events = drain(&conversation);
    assert_contract(&events);
    assert_eq!(events.last(), Some(&Event::Stopped { reason: StopReason::Failed }));
    assert!(events.contains(&Event::Dropped { turn: 1 }));
}

#[test]
fn events_look_like_the_typescript_contract() {
    let json = |event: Event| event.to_json();
    assert_eq!(json(Event::Level { value: 0.5 }), r#"{"type":"level","value":0.5}"#);
    let hearing = Event::Hearing { turn: 1, lang: None, text: "a \"b\"\n".into() };
    assert_eq!(json(hearing), r#"{"type":"hearing","turn":1,"lang":null,"text":"a \"b\"\u000a"}"#);
    let heard = Event::Heard { turn: 1, lang: Lang::Fa, text: "سلام".into() };
    assert_eq!(json(heard), r#"{"type":"heard","turn":1,"lang":"fa","text":"سلام"}"#);
    assert_eq!(json(Event::Dropped { turn: 2 }), r#"{"type":"dropped","turn":2}"#);
    assert_eq!(json(Event::Translated { turn: 1, text: "Hi".into() }), r#"{"type":"translated","turn":1,"text":"Hi"}"#);
    assert_eq!(json(Event::TranslationFailed { turn: 1 }), r#"{"type":"translationFailed","turn":1}"#);
    assert_eq!(
        json(Event::Stopped { reason: StopReason::Interrupted }),
        r#"{"type":"stopped","reason":"interrupted"}"#
    );
}
