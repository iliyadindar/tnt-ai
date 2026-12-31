//! The real translation models. Skipped unless TNT_MODELS names their folder.

use std::path::PathBuf;

use tnt_core::{Engine, Folder, Lang, Pair};

fn engine() -> Option<Engine> {
    let folder = std::env::var_os("TNT_MODELS").map(PathBuf::from);
    if folder.is_none() {
        eprintln!("skipped: TNT_MODELS is not set");
    }
    folder.map(|folder| Engine::new(Folder(folder)))
}

/// Tab-separated: from, to, text, translation. Questions and commands are here because some models obey them.
const CASES: &str = include_str!("translations.tsv");

#[test]
fn questions_and_commands_are_translated_in_every_direction() {
    let Some(engine) = engine() else { return };
    let mut directions = std::collections::HashSet::new();
    for line in CASES.lines() {
        let [from, to, text, want] = line.split('\t').collect::<Vec<_>>()[..] else { panic!("{line:?}") };
        let got = engine.translate(text, from.parse().unwrap(), to.parse().unwrap()).unwrap();
        assert_eq!(got, want, "{from} to {to}: {text}");
        directions.insert((from, to));
    }
    assert_eq!(directions.len(), 12);
}

#[test]
fn preparing_another_pair_keeps_translation_working() {
    let Some(engine) = engine() else { return };
    engine.prepare(Pair::new(Lang::Tr, Lang::Fa).unwrap()).unwrap();
    engine.prepare(Pair::new(Lang::En, Lang::Ar).unwrap()).unwrap();
    assert_eq!(engine.translate("Good night.", Lang::En, Lang::Tr).unwrap(), "İyi geceler.");
    assert_eq!(engine.translate("same", Lang::En, Lang::En).unwrap(), "same");
    assert_eq!(engine.translate("", Lang::Fa, Lang::Tr).unwrap(), "");
}
