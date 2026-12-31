use std::collections::BTreeMap;

use tnt_core::{Conversation, Event};

pub fn drain(conversation: &Conversation) -> Vec<Event> {
    std::iter::from_fn(|| conversation.next_event()).collect()
}

/// The ordering promises in TntEngine.types.ts, on a whole conversation from `listen` to `stopped`.
pub fn assert_contract(events: &[Event]) {
    #[derive(PartialEq, Debug)]
    enum Phase {
        Hearing,
        Heard,
        Settled,
    }
    let mut turns: BTreeMap<u32, (Phase, Vec<tnt_core::Lang>)> = BTreeMap::new();
    for (i, event) in events.iter().enumerate() {
        match event {
            Event::Level { value } => assert!((0.0..=1.0).contains(value), "{event:?}"),
            Event::Hearing { turn, lang, .. } => {
                let (phase, langs) = turns.entry(*turn).or_insert((Phase::Hearing, vec![]));
                assert_eq!(*phase, Phase::Hearing, "{event:?} after its turn ended");
                match lang {
                    None => assert!(langs.is_empty(), "turn {turn} forgot its language"),
                    Some(lang) if langs.last() != Some(lang) => langs.push(*lang),
                    Some(_) => {}
                }
                assert!(langs.len() <= 2, "turn {turn} changed language more than once: {langs:?}");
            }
            Event::Heard { turn, lang, text } => {
                let (phase, langs) = turns.get_mut(turn).expect("hearing comes before heard");
                assert_eq!(*phase, Phase::Hearing, "{event:?}");
                assert_eq!(langs.last(), Some(lang), "{event:?}");
                assert!(!text.trim().is_empty());
                *phase = Phase::Heard;
            }
            Event::Dropped { turn } => {
                let phase = &mut turns.get_mut(turn).expect("hearing comes before dropped").0;
                assert_eq!(*phase, Phase::Hearing, "{event:?}");
                *phase = Phase::Settled;
            }
            Event::Translated { turn, .. } | Event::TranslationFailed { turn } => {
                let phase = &mut turns.get_mut(turn).expect("heard comes before translated").0;
                assert_eq!(*phase, Phase::Heard, "{event:?}");
                *phase = Phase::Settled;
            }
            Event::Stopped { .. } => assert_eq!(i, events.len() - 1, "stopped is not last"),
        }
    }
    assert!(matches!(events.last(), Some(Event::Stopped { .. })), "no stopped event");
    for (turn, (phase, _)) in turns {
        assert_eq!(phase, Phase::Settled, "turn {turn} was left open");
    }
}
