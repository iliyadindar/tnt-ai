//! The engine on real speech. Prints what it measured; run with `--nocapture --test-threads 1`.

mod common;
#[path = "common/clips.rs"]
mod clips;

use std::collections::BTreeMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use clips::{folders, read_clips, word_errors};
use common::{assert_contract, drain};
use tnt_core::listener::{CHUNK, SAMPLE_RATE};
use tnt_core::{Conversation, Engine, Event, Folder, Lang, Pair, StopReason};

fn silence(secs: f32) -> Vec<f32> {
    vec![0.0; (secs * SAMPLE_RATE as f32) as usize]
}

fn heard(events: &[Event]) -> Vec<(Lang, &str)> {
    let turn = |event| match event {
        &Event::Heard { lang, ref text, .. } => Some((lang, text.as_str())),
        _ => None,
    };
    events.iter().filter_map(turn).collect()
}

fn pairs() -> Vec<Pair> {
    let mut pairs = Vec::new();
    for (i, a) in Lang::ALL.into_iter().enumerate() {
        pairs.extend(Lang::ALL[i + 1..].iter().map(|b| Pair::new(a, *b).unwrap()));
    }
    pairs
}

/// Every clip, in every pair that has its language: right language, right words, one turn.
#[test]
fn every_clip_in_every_pair() {
    let Some((models, dir)) = folders() else { return };
    let clips = read_clips(&dir);
    let (mut turns_wanted, mut turns_split) = (0, 0);
    let mut errors: BTreeMap<&str, (usize, usize)> = BTreeMap::new();
    for pair in pairs() {
        let engine = Engine::new(Folder(models.clone()));
        engine.prepare(pair).unwrap();
        let ours: Vec<_> = clips.iter().filter(|c| pair.langs().contains(&c.lang)).collect();
        let (next, results) = (AtomicUsize::new(0), Mutex::new(BTreeMap::new()));
        std::thread::scope(|scope| {
            for _ in 0..4 {
                scope.spawn(|| {
                    while let Some(clip) = ours.get(next.fetch_add(1, Ordering::SeqCst)) {
                        let conversation = engine.listen(pair).unwrap();
                        conversation.push(&silence(0.5));
                        conversation.push(&clip.audio);
                        conversation.push(&silence(2.0));
                        conversation.stop(StopReason::User);
                        results.lock().unwrap().insert((clip.lang.code(), &clip.name), (*clip, drain(&conversation)));
                    }
                });
            }
        });
        for (clip, events) in results.into_inner().unwrap().values() {
            assert_contract(events);
            let turns = heard(events);
            let text = turns.iter().map(|t| t.1).collect::<Vec<_>>().join(" ");
            let (wrong, said) = word_errors(&clip.transcript, &text);
            println!("{:?} {} {} turns, {wrong}/{said} wrong: {turns:?}", pair.langs(), clip.name, turns.len());
            turns_wanted += 1;
            turns_split += usize::from(turns.len() != 1);
            let total = errors.entry(clip.lang.code()).or_default();
            *total = (total.0 + wrong, total.1 + said);
            assert!(turns.iter().all(|t| t.0 == clip.lang), "{} is {:?}: {turns:?}", clip.name, clip.lang);
            assert!(wrong * 4 <= said * 3, "{}: {text}\nwanted: {}", clip.name, clip.transcript);
        }
    }
    println!("== one turn per clip: {} of {turns_wanted}", turns_wanted - turns_split);
    for (lang, (wrong, said)) in errors {
        println!("== {lang}: {wrong} of {said} words wrong, {:.1}%", 100.0 * wrong as f32 / said as f32);
        assert!(wrong * 4 < said, "{lang}: too many wrong words");
    }
}

/// Plays audio at the speed a microphone would. Returns the events with the time each came.
fn play(conversation: &Conversation, audio: &[f32]) -> Vec<(Duration, Event)> {
    let start = Instant::now();
    std::thread::scope(|scope| {
        let events = scope.spawn(|| {
            std::iter::from_fn(|| conversation.next_event().map(|e| (start.elapsed(), e))).collect::<Vec<_>>()
        });
        const PIECE: usize = SAMPLE_RATE / 20;
        for (i, piece) in audio.chunks(PIECE).enumerate() {
            let due = Duration::from_millis(50) * (i as u32 + 1);
            std::thread::sleep(due.saturating_sub(start.elapsed()));
            conversation.push(piece);
        }
        conversation.stop(StopReason::User);
        events.join().unwrap()
    })
}

/// Where the last voice in the audio ends, in samples.
fn last_voice(detector: &tinyasr::Vad, audio: &[f32]) -> usize {
    let mut stream = tinyasr::VadState::new();
    let (mut speaking, mut end) = (false, 0);
    for (i, chunk) in audio.chunks_exact(CHUNK).enumerate() {
        let p = detector.chunk(&mut stream, chunk);
        speaking = p > 0.5 || (speaking && p > 0.35);
        if speaking {
            end = (i + 1) * CHUNK;
        }
    }
    end
}

/// Turkish, Persian, Turkish, with 1.5 s between them, in real time.
#[test]
fn two_people_take_turns() {
    let Some((models, dir)) = folders() else { return };
    let clips = read_clips(&dir);
    let of = |lang| clips.iter().filter(move |c| c.lang == lang);
    // the shortest ones, so the test does not take long
    let mut turkish: Vec<_> = of(Lang::Tr).collect();
    turkish.sort_by_key(|c| c.audio.len());
    let persian = of(Lang::Fa).min_by_key(|c| c.audio.len()).unwrap();
    let spoken = [turkish[0], persian, turkish[1]];

    let detector = tinyasr::Vad::from_onnx(&std::fs::read(models.join("silero_vad.onnx")).unwrap()).unwrap();
    let engine = Engine::new(Folder(models));
    let loading = Instant::now();
    let conversation = engine.listen(Pair::new(Lang::Tr, Lang::Fa).unwrap()).unwrap();
    println!("== models loaded in {} ms", loading.elapsed().as_millis());

    let (mut audio, mut ends) = (Vec::new(), Vec::new());
    for clip in spoken {
        audio.extend_from_slice(&clip.audio);
        ends.push((audio.len() - clip.audio.len() + last_voice(&detector, &clip.audio)) as f32 / SAMPLE_RATE as f32);
        audio.extend(silence(1.5));
    }
    audio.extend(silence(1.0));

    let events = play(&conversation, &audio);
    assert_contract(&events.iter().map(|(_, e)| e.clone()).collect::<Vec<_>>());
    for (at, event) in events.iter().filter(|(_, e)| !matches!(e, Event::Level { .. })) {
        println!("{:7.2} s {event:?}", at.as_secs_f32());
    }
    let events_at = |f: fn(&Event) -> bool| -> Vec<f32> {
        events.iter().filter(|(_, e)| f(e)).map(|(at, _)| at.as_secs_f32()).collect()
    };
    let heard_at = events_at(|e| matches!(e, Event::Heard { .. }));
    let translated_at = events_at(|e| matches!(e, Event::Translated { .. }));
    let all: Vec<_> = events.iter().map(|(_, e)| e.clone()).collect();
    let langs: Vec<_> = heard(&all).iter().map(|t| t.0).collect();
    assert_eq!(langs, [Lang::Tr, Lang::Fa, Lang::Tr]);
    assert_eq!(translated_at.len(), 3);
    for (i, end) in ends.iter().enumerate() {
        println!(
            "== turn {}: speech ends at {end:.2} s, heard {:.2} s later, translated {:.2} s later",
            i + 1,
            heard_at[i] - end,
            translated_at[i] - end
        );
    }
}
