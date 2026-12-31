import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Conversation } from '../conversation';
import * as storage from '../storage';

const conversation = (id: string, updatedAt: number, over: Partial<Conversation> = {}): Conversation => ({
  id,
  pair: ['tr', 'fa'],
  startedAt: 1,
  updatedAt,
  turns: [
    { id: `${id}.1`, lang: 'tr', text: `Merhaba ${id}`, translation: { state: 'done', text: 'سلام' }, at: 1 },
    { id: `${id}.2`, lang: 'fa', text: 'سلام', translation: { state: 'done', text: 'Merhaba' }, at: 2 },
  ],
  ...over,
});
const ids = async () => (await storage.listConversations()).map(({ id }) => id);
const v1 = [{ messages: [{ transcript: 'Merhaba', translation: 'Hello', detectedLanguage: 'Turkish', targetLanguage: 'English', timestamp: 7 }] }];

beforeEach(() => AsyncStorage.clear());
afterEach(() => jest.restoreAllMocks());

test('what is saved comes back, newest first', async () => {
  const saved = [conversation('a', 10), conversation('b', 30), conversation('c', 20)];
  await Promise.all(saved.map(storage.saveConversation));
  expect(await ids()).toEqual(['b', 'c', 'a']);
  expect(await storage.loadConversation('a')).toEqual(saved[0]);
  expect((await storage.listConversations())[0]).toMatchObject({ firstWords: 'Merhaba b', ticks: [0, 1], turnCount: 2 });
});

test('a translation cut short by closing the app can be tried again', async () => {
  const [first, second] = conversation('a', 1).turns;
  await storage.saveConversation(conversation('a', 1, { turns: [first, { ...second, translation: { state: 'pending' } }] }));
  expect((await storage.loadConversation('a'))?.turns[1].translation).toEqual({ state: 'failed' });
});

test('deleted conversations can be put back', async () => {
  const kept = conversation('a', 1);
  await storage.saveConversation(kept);
  const deleted = await storage.deleteConversations(['a']);
  expect(await ids()).toEqual([]);
  expect(await storage.loadConversation('a')).toBeNull();
  await storage.restoreConversations(deleted);
  expect(await storage.loadConversation('a')).toEqual(kept);
});

test('a conversation whose last turn was deleted is not listed', async () => {
  await storage.saveConversation(conversation('a', 1));
  await storage.saveConversation(conversation('a', 1, { turns: [] }));
  expect(await ids()).toEqual([]);
});

test.each(['not json', '{}'])('a damaged index (%s) is rebuilt from the conversations', async (damaged) => {
  await storage.saveConversation(conversation('a', 1));
  await AsyncStorage.setItem('@tnt/index', damaged);
  expect(await ids()).toEqual(['a']);
});

test('settings keep what was not changed', async () => {
  await storage.saveSettings({ theme: 'dark' });
  await storage.saveSettings({ pair: ['fa', 'ar'] });
  expect(await storage.loadSettings()).toEqual({ theme: 'dark', pair: ['fa', 'ar'] });
});

describe('v1 history', () => {
  test('moves over once', async () => {
    await AsyncStorage.setItem('@tnt_ai_sessions', JSON.stringify(v1));
    await storage.migrateV1();
    const [{ id }] = await storage.listConversations();
    expect((await storage.loadConversation(id))?.turns[0].text).toBe('Merhaba');
    expect(await AsyncStorage.getItem('@tnt_ai_sessions')).toBeNull();
  });

  test('stays when the import could not be stored', async () => {
    await AsyncStorage.setItem('@tnt_ai_sessions', JSON.stringify(v1));
    jest.spyOn(AsyncStorage, 'multiSet').mockRejectedValueOnce(new Error('full'));
    await expect(storage.migrateV1()).rejects.toThrow('full');
    expect(await AsyncStorage.getItem('@tnt_ai_sessions')).not.toBeNull();
    await storage.migrateV1();
    expect(await ids()).toHaveLength(1);
  });

  test('stays when it cannot be read', async () => {
    await AsyncStorage.setItem('@tnt_ai_sessions', '[{"messages":');
    await storage.migrateV1();
    expect(await AsyncStorage.getItem('@tnt_ai_sessions')).toBe('[{"messages":');
  });

  test('an import that was cut short does not overwrite what was said since', async () => {
    await AsyncStorage.setItem('@tnt_ai_sessions', JSON.stringify(v1));
    jest.spyOn(AsyncStorage, 'multiRemove').mockRejectedValueOnce(new Error('closed'));
    await storage.migrateV1().catch(() => {});
    const [{ id }] = await storage.listConversations();
    await storage.saveConversation(conversation(id, 50));
    await storage.migrateV1();
    expect((await storage.loadConversation(id))?.turns).toHaveLength(2);
  });
});
