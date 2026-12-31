//! Real recordings with their transcripts: `<dir>/<fleurs code>/*.wav` and `dev.tsv`. They are not in the repository.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use tnt_core::Lang;

pub struct Clip {
    pub name: String,
    pub lang: Lang,
    pub audio: Vec<f32>,
    pub transcript: String,
}

/// The folders in TNT_MODELS and TNT_CLIPS, or None to skip the test.
pub fn folders() -> Option<(PathBuf, PathBuf)> {
    let folder = |name| std::env::var_os(name).map(PathBuf::from);
    let found = folder("TNT_MODELS").zip(folder("TNT_CLIPS"));
    if found.is_none() {
        eprintln!("skipped: set TNT_MODELS and TNT_CLIPS");
    }
    found
}

pub fn read_clips(dir: &Path) -> Vec<Clip> {
    let folders = [("en_us", Lang::En), ("tr_tr", Lang::Tr), ("fa_ir", Lang::Fa), ("ar_eg", Lang::Ar)];
    let mut clips = Vec::new();
    for (folder, lang) in folders {
        let folder = dir.join(folder);
        let table = std::fs::read_to_string(folder.join("dev.tsv")).unwrap();
        let transcripts: HashMap<&str, &str> = table
            .lines()
            .map(|line| {
                let mut fields = line.split('\t').skip(1);
                (fields.next().unwrap(), fields.next().unwrap())
            })
            .collect();
        let mut files: Vec<_> = std::fs::read_dir(&folder).unwrap().map(|f| f.unwrap().path()).collect();
        files.sort();
        for file in files.iter().filter(|f| f.extension().is_some_and(|e| e == "wav")) {
            let name = file.file_name().unwrap().to_str().unwrap();
            let transcript = transcripts[name].to_string();
            clips.push(Clip { name: name.into(), lang, audio: read_wav(file), transcript });
        }
    }
    assert!(!clips.is_empty(), "no clips in {}", dir.display());
    clips
}

/// 16 kHz mono 32-bit float only.
fn read_wav(path: &Path) -> Vec<f32> {
    let bytes = std::fs::read(path).unwrap();
    let size = |at: usize| u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap()) as usize;
    let mut at = 12;
    while &bytes[at..at + 4] != b"data" {
        at += 8 + size(at + 4);
    }
    bytes[at + 8..at + 8 + size(at + 4)].chunks_exact(4).map(|x| f32::from_le_bytes(x.try_into().unwrap())).collect()
}

/// Words wrong and words said, ignoring case, punctuation and Arabic vowel marks.
pub fn word_errors(said: &str, heard: &str) -> (usize, usize) {
    let words = |text: &str| -> Vec<String> {
        text.chars()
            .filter(|c| !('\u{64b}'..='\u{652}').contains(c))
            .map(|c| if c.is_alphanumeric() { c } else { ' ' })
            .collect::<String>()
            .to_lowercase()
            .split_whitespace()
            .map(str::to_string)
            .collect()
    };
    let (said, heard) = (words(said), words(heard));
    let mut row: Vec<usize> = (0..=heard.len()).collect();
    for (i, word) in said.iter().enumerate() {
        let mut diagonal = row[0];
        row[0] = i + 1;
        for (j, other) in heard.iter().enumerate() {
            let above = row[j + 1];
            row[j + 1] = (above + 1).min(row[j] + 1).min(diagonal + usize::from(word != other));
            diagonal = above;
        }
    }
    (row[heard.len()], said.len())
}
