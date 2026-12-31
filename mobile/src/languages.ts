import type { Lang } from '@/modules/tnt-engine';

type Language = {
  name: string;
  /** For the English interface and for screen readers. */
  english: string;
  rtl: boolean;
  greeting: string;
  /** The greeting once TNT is listening. */
  talk: string;
  /** What TNT does, said to a speaker of this language, per language of the other person. */
  explains: Partial<Record<Lang, string>>;
  needsMicrophone: string;
  translating: string;
};

export const languages: Record<Lang, Language> = {
  en: {
    name: 'English',
    english: 'English',
    rtl: false,
    greeting: 'Tap and talk',
    talk: 'Talk',
    explains: {
      tr: 'TNT hears which language it is and writes it in Turkish.',
      fa: 'TNT hears which language it is and writes it in Persian.',
      ar: 'TNT hears which language it is and writes it in Arabic.',
    },
    needsMicrophone: 'TNT needs the microphone to hear you.',
    translating: 'Translating',
  },
  tr: {
    name: 'Türkçe',
    english: 'Turkish',
    rtl: false,
    greeting: 'Dokun ve konuş',
    talk: 'Konuş',
    explains: {
      en: 'TNT hangi dil olduğunu anlar, İngilizceye çevirir.',
      fa: 'TNT hangi dil olduğunu anlar, Farsçaya çevirir.',
      ar: 'TNT hangi dil olduğunu anlar, Arapçaya çevirir.',
    },
    needsMicrophone: 'TNT’nin seni duyabilmesi için mikrofon gerekiyor.',
    translating: 'Çevriliyor',
  },
  fa: {
    name: 'فارسی',
    english: 'Persian',
    rtl: true,
    greeting: 'بزن و حرف بزن',
    talk: 'حرف بزن',
    explains: {
      en: 'TNT زبان را می‌فهمد و به انگلیسی می‌نویسد.',
      tr: 'TNT زبان را می‌فهمد و به ترکی می‌نویسد.',
      ar: 'TNT زبان را می‌فهمد و به عربی می‌نویسد.',
    },
    needsMicrophone: 'TNT برای شنیدن حرفت به میکروفون نیاز دارد.',
    translating: 'در حال ترجمه',
  },
  ar: {
    name: 'العربية',
    english: 'Arabic',
    rtl: true,
    greeting: 'اضغط وتكلّم',
    talk: 'تكلّم',
    explains: {
      en: 'يتعرّف TNT على اللغة ويترجمها إلى الإنجليزية.',
      tr: 'يتعرّف TNT على اللغة ويترجمها إلى التركية.',
      fa: 'يتعرّف TNT على اللغة ويترجمها إلى الفارسية.',
    },
    needsMicrophone: 'يحتاج TNT إلى الميكروفون ليسمعك.',
    translating: 'جارٍ الترجمة',
  },
};

export const allLanguages = Object.keys(languages) as Lang[];
