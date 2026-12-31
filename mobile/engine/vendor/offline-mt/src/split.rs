//! Cuts text into units the model can take: single sentences of at most [`MAX_TOKENS`].

/// The models were trained on 128-token inputs. Past that the decoder stops early and drops
/// the rest of the sentence.
const MAX_TOKENS: usize = 120;

#[derive(Debug, PartialEq)]
pub enum Piece<'a> {
    Text(&'a str),
    /// Whitespace between two texts, copied to the output as it is.
    Space(&'a str),
}

/// `count` returns the number of tokens in a string.
pub fn pieces<'a>(text: &'a str, count: &dyn Fn(&str) -> usize) -> Vec<Piece<'a>> {
    let mut out = Vec::new();
    let mut start = 0;
    for end in sentence_ends(text) {
        push_trimmed(&text[start..end], count, &mut out);
        start = end;
    }
    push_trimmed(&text[start..], count, &mut out);
    out
}

fn push_trimmed<'a>(raw: &'a str, count: &dyn Fn(&str) -> usize, out: &mut Vec<Piece<'a>>) {
    let body = raw.trim();
    if body.is_empty() {
        if !raw.is_empty() {
            out.push(Piece::Space(raw));
        }
        return;
    }
    let lead = raw.len() - raw.trim_start().len();
    if lead > 0 {
        out.push(Piece::Space(&raw[..lead]));
    }
    push_fitting(body, count, out);
    if lead + body.len() < raw.len() {
        out.push(Piece::Space(&raw[lead + body.len()..]));
    }
}

/// Halve an overlong sentence until every part fits: at the clause mark nearest the middle,
/// else at the nearest space, else, inside one enormous word, right there.
fn push_fitting<'a>(s: &'a str, count: &dyn Fn(&str) -> usize, out: &mut Vec<Piece<'a>>) {
    if count(s) <= MAX_TOKENS {
        out.push(Piece::Text(s));
        return;
    }
    let middle = s.len() / 2;
    let nearest = |clause_only: bool| {
        s.char_indices()
            .filter(|&(i, c)| c.is_whitespace() && (!clause_only || s[..i].ends_with(is_clause_mark)))
            .map(|(i, _)| i)
            .min_by_key(|i| i.abs_diff(middle))
    };
    let clause = nearest(true).filter(|i| i.abs_diff(middle) < s.len() / 4);
    match clause.or_else(|| nearest(false)) {
        Some(at) => {
            push_fitting(s[..at].trim_end(), count, out);
            out.push(Piece::Space(" "));
            push_fitting(s[at..].trim_start(), count, out);
        }
        None => {
            let at = (middle..s.len()).find(|&i| s.is_char_boundary(i)).unwrap_or(s.len());
            if at == s.len() {
                out.push(Piece::Text(s));
                return;
            }
            push_fitting(&s[..at], count, out);
            push_fitting(&s[at..], count, out);
        }
    }
}

fn is_clause_mark(c: char) -> bool {
    matches!(c, ',' | ';' | ':' | '،' | '؛' | '–' | '—')
}

/// Byte offsets just past each sentence, not counting the end of the text.
fn sentence_ends(text: &str) -> Vec<usize> {
    let mut ends = Vec::new();
    let mut chars = text.char_indices().peekable();
    while let Some((i, c)) = chars.next() {
        let after = i + c.len_utf8();
        let next = chars.peek().map(|&(_, n)| n);
        let ends_here = match c {
            '\n' => true,
            '!' | '?' | '؟' | '۔' | '…' => next.is_some_and(char::is_whitespace),
            '.' => next.is_some_and(char::is_whitespace) && !is_abbreviation(text, i),
            _ => false,
        };
        if ends_here {
            ends.push(after);
        }
    }
    ends
}

/// Whether the dot at byte `dot` closes an abbreviation or an ordinal rather than a sentence.
fn is_abbreviation(text: &str, dot: usize) -> bool {
    const TITLES: [&str; 10] = ["dr", "mr", "mrs", "ms", "prof", "st", "vs", "av", "sn", "doç"];
    let word = text[..dot].rsplit(char::is_whitespace).next().unwrap_or("");
    let next = text[dot + 1..].trim_start().chars().next();
    next.is_some_and(char::is_lowercase)
        || word.chars().count() == 1 && word.chars().all(char::is_uppercase)
        || TITLES.contains(&word.to_lowercase().as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(s: &str) -> usize {
        s.split_whitespace().count()
    }

    fn texts(s: &str) -> Vec<&str> {
        pieces(s, &words)
            .into_iter()
            .filter_map(|p| match p {
                Piece::Text(t) => Some(t),
                Piece::Space(_) => None,
            })
            .collect()
    }

    #[test]
    fn splits_sentences_in_every_language() {
        assert_eq!(texts("Hi there. How are you? Fine!"), ["Hi there.", "How are you?", "Fine!"]);
        assert_eq!(texts("حالت چطوره؟ من خوبم."), ["حالت چطوره؟", "من خوبم."]);
        assert_eq!(texts("كيف حالك؟ أنا بخير."), ["كيف حالك؟", "أنا بخير."]);
        assert_eq!(texts("Nasılsın? İyiyim."), ["Nasılsın?", "İyiyim."]);
    }

    #[test]
    fn keeps_numbers_titles_and_ordinals_whole() {
        for s in ["It costs 3.50 today", "Dr. Smith is here", "J. Smith is here", "Bu 3. bölüm"] {
            assert_eq!(texts(s), [s]);
        }
    }

    #[test]
    fn pieces_add_up_to_the_input() {
        let s = "  One.  Two?\n\n Three\n";
        let joined: String = pieces(s, &words)
            .iter()
            .map(|p| match p {
                Piece::Text(t) | Piece::Space(t) => *t,
            })
            .collect();
        assert_eq!(joined, s);
    }

    #[test]
    fn cuts_an_overlong_sentence_without_losing_words() {
        let s = vec!["word"; 500].join(" ");
        let parts = texts(&s);
        assert!(parts.iter().all(|p| words(p) <= MAX_TOKENS));
        assert_eq!(parts.iter().map(|p| words(p)).sum::<usize>(), 500);
    }

    #[test]
    fn cuts_one_enormous_word() {
        let s = "é".repeat(1000);
        let parts: Vec<Piece> = pieces(&s, &|t| t.chars().count());
        assert!(parts.iter().all(|p| matches!(p, Piece::Text(t) if t.chars().count() <= MAX_TOKENS)));
    }

    #[test]
    fn empty_and_blank_text_have_no_sentences() {
        assert!(texts("").is_empty());
        assert!(texts(" \n ").is_empty());
    }
}
