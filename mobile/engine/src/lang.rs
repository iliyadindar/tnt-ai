use std::str::FromStr;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Lang {
    En,
    Tr,
    Fa,
    Ar,
}

impl Lang {
    pub const ALL: [Lang; 4] = [Lang::En, Lang::Tr, Lang::Fa, Lang::Ar];

    /// The code the app, tinyasr and tinylid all use.
    pub fn code(self) -> &'static str {
        match self {
            Lang::En => "en",
            Lang::Tr => "tr",
            Lang::Fa => "fa",
            Lang::Ar => "ar",
        }
    }
}

impl FromStr for Lang {
    type Err = String;

    fn from_str(code: &str) -> Result<Lang, String> {
        Lang::ALL.into_iter().find(|l| l.code() == code).ok_or_else(|| format!("unknown language {code:?}"))
    }
}

/// The red wire and the blue wire: two different languages.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Pair([Lang; 2]);

impl Pair {
    pub fn new(red: Lang, blue: Lang) -> Result<Pair, String> {
        if red == blue { Err(format!("both sides speak {}", red.code())) } else { Ok(Pair([red, blue])) }
    }

    pub fn langs(self) -> [Lang; 2] {
        self.0
    }

    pub fn other(self, lang: Lang) -> Lang {
        if self.0[0] == lang { self.0[1] } else { self.0[0] }
    }
}
