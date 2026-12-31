import type { Lang, Pair } from '@/modules/tnt-engine';

import type { Conversation, Turn } from './conversation';
import { allLanguages, languages } from './languages';

/** A partner with the same writing direction, for v1 messages that name only one language. */
const nearest: Record<Lang, Lang> = { en: 'tr', tr: 'en', fa: 'ar', ar: 'fa' };

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const words = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const time = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** v1 stored English names, the server sometimes sent codes. */
function parseLang(value: unknown): Lang | null {
  const name = words(value).toLowerCase();
  return allLanguages.find((lang) => lang === name || languages[lang].english.toLowerCase() === name) ?? null;
}

function guessLang(text: string): Lang {
  if (/[پچژگکی]/.test(text)) return 'fa';
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  return /[çğıöşüİ]/i.test(text) ? 'tr' : 'en';
}

type Line = Omit<Turn, 'id'> & { other: Lang | null };

function parseMessage(value: unknown, fallbackTime: number): Line | null {
  const message = record(value);
  const transcript = words(message.transcript);
  const translation = words(message.translation);
  const at = time(message.timestamp) ?? fallbackTime;
  const target = parseLang(message.targetLanguage);

  if (!transcript) {
    if (!translation) return null;
    return { lang: target ?? guessLang(translation), other: null, text: translation, translation: { state: 'failed' }, at };
  }

  const lang = parseLang(message.detectedLanguage) ?? guessLang(transcript);
  return {
    lang,
    other: target === lang ? null : target,
    text: transcript,
    translation: translation ? { state: 'done', text: translation } : { state: 'failed' },
    at,
  };
}

/**
 * v1 let the target language change inside a session, but a conversation has exactly two languages,
 * so a session becomes one conversation per run of messages that share a pair.
 */
function parseSession(value: unknown, sessionId: string): Conversation[] {
  const session = record(value);
  const startedAt = time(session.createdAt) ?? time(session.updatedAt) ?? 0;
  const conversations: (Omit<Conversation, 'turns'> & { turns: Turn[] })[] = [];

  for (const message of list(session.messages)) {
    const line = parseMessage(message, startedAt);
    if (!line) continue;
    const { other, ...turn } = line;

    let current = conversations.at(-1);
    if (!current?.pair.includes(turn.lang) || (other && !current.pair.includes(other))) {
      const pair: Pair = [turn.lang, other ?? nearest[turn.lang]];
      const id = conversations.length ? `${sessionId}-${conversations.length}` : sessionId;
      current = { id, pair, turns: [], startedAt: turn.at, updatedAt: turn.at };
      conversations.push(current);
    }
    current.turns.push({ ...turn, id: `${current.id}.${current.turns.length}` });
    current.updatedAt = Math.max(current.updatedAt, turn.at);
  }
  return conversations;
}

/** Everything readable in a v1 history. Ids depend only on the input, so running it twice is harmless. */
export function importV1(sessions: unknown): Conversation[] {
  return list(sessions).flatMap((session, index) => parseSession(session, `v1-${index}`));
}
