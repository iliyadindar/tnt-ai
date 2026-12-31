import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Lang, Pair } from '@/modules/tnt-engine';

import type { Conversation } from './conversation';
import { importV1 } from './v1';

/** What History shows, so that listing never loads whole conversations. */
export type Summary = {
  id: string;
  pair: Pair;
  firstWords: string;
  firstLang: Lang;
  /** Who spoke, in order: 0 is red, 1 is blue. */
  ticks: (0 | 1)[];
  turnCount: number;
  updatedAt: number;
};

export type ThemeChoice = 'system' | 'light' | 'dark';
export type Settings = { pair: Pair; theme: ThemeChoice };

const INDEX = '@tnt/index';
const SETTINGS = '@tnt/settings';
const CONVERSATION = '@tnt/conversation/';
const V1_SESSIONS = '@tnt_ai_sessions';
const V1_ACTIVE = '@tnt_ai_active_session';

const MAX_TICKS = 40;
const defaults: Settings = { pair: ['en', 'tr'], theme: 'system' };

// The index is read, changed and written back, so every change waits for the one before it.
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task, task);
  queue = result.catch(() => {});
  return result;
}

function parse<T>(json: string | null): T | null {
  try {
    return json === null ? null : (JSON.parse(json) as T);
  } catch {
    return null;
  }
}

const summarize = ({ id, pair, turns, updatedAt }: Conversation): Summary => ({
  id,
  pair,
  firstWords: turns[0].text.slice(0, 160),
  firstLang: turns[0].lang,
  ticks: turns.slice(0, MAX_TICKS).map((turn) => (turn.lang === pair[0] ? 0 : 1)),
  turnCount: turns.length,
  updatedAt,
});

async function loadMany(ids: string[]): Promise<Conversation[]> {
  const rows = await AsyncStorage.multiGet(ids.map((id) => CONVERSATION + id));
  return rows.flatMap(([, json]) => {
    const conversation = parse<Conversation>(json);
    if (!conversation) return [];
    // A pending translation on disk means the app was closed in the middle of it.
    const turns = conversation.turns.map((turn) =>
      turn.translation.state === 'pending' ? { ...turn, translation: { state: 'failed' } as const } : turn,
    );
    return [{ ...conversation, turns }];
  });
}

async function readIndex(): Promise<Summary[]> {
  const index = parse<Summary[]>(await AsyncStorage.getItem(INDEX));
  if (Array.isArray(index)) return index;
  const keys = await AsyncStorage.getAllKeys();
  const ids = keys.filter((key) => key.startsWith(CONVERSATION)).map((key) => key.slice(CONVERSATION.length));
  return (await loadMany(ids)).map(summarize);
}

async function write(conversations: Conversation[]) {
  const ids = new Set(conversations.map(({ id }) => id));
  const index = [...(await readIndex()).filter(({ id }) => !ids.has(id)), ...conversations.map(summarize)];
  index.sort((a, b) => b.updatedAt - a.updatedAt);
  await AsyncStorage.multiSet([
    ...conversations.map((c): [string, string] => [CONVERSATION + c.id, JSON.stringify(c)]),
    [INDEX, JSON.stringify(index)],
  ]);
}

async function erase(ids: string[]) {
  const index = await readIndex();
  await AsyncStorage.setItem(INDEX, JSON.stringify(index.filter(({ id }) => !ids.includes(id))));
  await AsyncStorage.multiRemove(ids.map((id) => CONVERSATION + id));
}

export const listConversations = () => inOrder(readIndex);

export const loadConversation = (id: string) => inOrder(async () => (await loadMany([id])).at(0) ?? null);

/** A conversation that lost its last turn is removed, so History never shows an empty row. */
export const saveConversation = (conversation: Conversation) =>
  inOrder(() => (conversation.turns.length ? write([conversation]) : erase([conversation.id])));

/** Returns what was deleted, so that Undo can put it back with `restoreConversations`. */
export const deleteConversations = (ids: string[]) =>
  inOrder(async () => {
    const deleted = await loadMany(ids);
    await erase(ids);
    return deleted;
  });

export const restoreConversations = (conversations: Conversation[]) => inOrder(() => write(conversations));

export const loadSettings = async (): Promise<Settings> => ({
  ...defaults,
  ...parse<Partial<Settings>>(await AsyncStorage.getItem(SETTINGS)),
});

export const saveSettings = (change: Partial<Settings>) =>
  inOrder(async () => AsyncStorage.setItem(SETTINGS, JSON.stringify({ ...(await loadSettings()), ...change })));

/** Moves v1 history over. The old key goes only after the new ones are stored; unreadable data is left alone. */
export const migrateV1 = () =>
  inOrder(async () => {
    const sessions = parse<unknown>(await AsyncStorage.getItem(V1_SESSIONS));
    if (!Array.isArray(sessions)) return;
    // After an interrupted import, a conversation that is already here may have been continued since.
    const existing = new Set((await readIndex()).map(({ id }) => id));
    const conversations = importV1(sessions).filter(({ id }) => !existing.has(id));
    if (conversations.length) await write(conversations);
    await AsyncStorage.multiRemove([V1_SESSIONS, V1_ACTIVE]);
  });
