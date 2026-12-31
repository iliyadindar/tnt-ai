import { type Action, newConversation, reduce, type TalkState, type TurnEvent, withLang } from '../conversation';

const idle: TalkState = { mode: { at: 'idle', notice: null }, conversation: newConversation(['tr', 'fa'], 1) };
const play = (actions: Action[], from = idle) => actions.reduce(reduce, from);
const engine = (event: TurnEvent, at = 10): Action => ({ type: 'engine', event, at });
const listening: Action[] = [{ type: 'start', session: 's' }, { type: 'listening' }];
const heard = (turn: number, lang: 'tr' | 'fa', text: string) => engine({ type: 'heard', turn, lang, text });
const translated = (turn: number, text: string) => engine({ type: 'translated', turn, text });

const lines = ({ conversation }: TalkState) =>
  conversation.turns.map(({ lang, text, translation }) => [
    lang,
    text,
    translation.state === 'done' ? translation.text : translation.state,
  ]);
const live = ({ mode }: TalkState) => ('live' in mode ? mode.live : undefined);

test('the language of the live words can change while someone speaks', () => {
  const hearing = (lang: 'tr' | 'fa' | null, text: string) => engine({ type: 'hearing', turn: 1, lang, text });
  const unknown = play([...listening, hearing(null, 'sa')]);
  expect(live(unknown)).toMatchObject({ lang: null, text: 'sa' });

  const flipped = play([hearing('tr', 'salam'), hearing('fa', 'سلام')], unknown);
  expect(live(flipped)).toMatchObject({ lang: 'fa', text: 'سلام' });
  expect(lines(flipped)).toEqual([]);

  const done = play([heard(1, 'fa', 'سلام.')], flipped);
  expect(live(done)).toBeNull();
  expect(lines(done)).toEqual([['fa', 'سلام.', 'pending']]);
});

test('a dropped turn leaves nothing behind', () => {
  const state = play([
    ...listening,
    engine({ type: 'hearing', turn: 1, lang: 'tr', text: 'hm' }),
    engine({ type: 'dropped', turn: 1 }),
  ]);
  expect(live(state)).toBeNull();
  expect(lines(state)).toEqual([]);
});

test('a translation that arrives after the next person started lands on its own turn', () => {
  const state = play([
    ...listening,
    heard(1, 'tr', 'Merhaba.'),
    engine({ type: 'hearing', turn: 2, lang: 'fa', text: 'سل' }),
    translated(1, 'سلام.'),
  ]);
  expect(lines(state)).toEqual([['tr', 'Merhaba.', 'سلام.']]);
  expect(live(state)).toMatchObject({ lang: 'fa', text: 'سل' });
});

test('a failed translation keeps the words and can be tried again', () => {
  const failed = play([...listening, heard(1, 'tr', 'Merhaba.'), engine({ type: 'translationFailed', turn: 1 })]);
  expect(lines(failed)).toEqual([['tr', 'Merhaba.', 'failed']]);

  const { id, turns } = failed.conversation;
  const retrying = play([{ type: 'retry', turn: turns[0].id }], failed);
  expect(lines(retrying)).toEqual([['tr', 'Merhaba.', 'pending']]);

  const answer = { type: 'retried', turn: turns[0].id, at: 20 } as const;
  expect(lines(play([{ ...answer, conversation: id, text: 'سلام.' }], retrying))).toEqual([['tr', 'Merhaba.', 'سلام.']]);
  expect(lines(play([{ ...answer, conversation: id, text: null }], retrying))).toEqual([['tr', 'Merhaba.', 'failed']]);
  expect(lines(play([{ ...answer, conversation: 'another', text: 'سلام.' }], retrying))).toEqual([['tr', 'Merhaba.', 'pending']]);
});

test('turns still settle after the button was pressed to stop, until the engine says it stopped', () => {
  const stopping = play([...listening, heard(1, 'tr', 'Merhaba.'), { type: 'stop' }]);
  expect(stopping.mode.at).toBe('stopping');

  const stopped = play([translated(1, 'سلام.'), engine({ type: 'stopped', reason: 'user' })], stopping);
  expect(stopped.mode).toEqual({ at: 'idle', notice: null });
  expect(lines(stopped)).toEqual([['tr', 'Merhaba.', 'سلام.']]);
});

test('another app taking the microphone keeps what was heard and says why it stopped', () => {
  const state = play([...listening, heard(1, 'tr', 'Merhaba.'), engine({ type: 'stopped', reason: 'interrupted' })]);
  expect(state.mode).toEqual({ at: 'idle', notice: 'micBusy' });
  expect(lines(state)).toHaveLength(1);
});

test('turn numbers start again each time, without mixing up older turns', () => {
  const state = play([
    ...listening,
    heard(1, 'tr', 'Bir.'),
    engine({ type: 'stopped', reason: 'user' }),
    { type: 'start', session: 'later' },
    { type: 'listening' },
    heard(1, 'fa', 'دو.'),
    translated(1, 'İki.'),
  ]);
  expect(lines(state)).toEqual([
    ['tr', 'Bir.', 'pending'],
    ['fa', 'دو.', 'İki.'],
  ]);
});

test('an undone delete puts the turn back in its place', () => {
  const state = play([
    ...listening,
    engine({ type: 'heard', turn: 1, lang: 'tr', text: 'Bir.' }, 10),
    engine({ type: 'heard', turn: 2, lang: 'tr', text: 'İki.' }, 20),
  ]);
  const { id, turns } = state.conversation;
  const deleted = play([{ type: 'delete', turn: turns[0].id }], state);
  expect(lines(deleted).map(([, text]) => text)).toEqual(['İki.']);

  const restored = play([{ type: 'restore', conversation: id, turn: turns[0] }], deleted);
  expect(lines(restored).map(([, text]) => text)).toEqual(['Bir.', 'İki.']);
});

describe('choosing languages', () => {
  const talked = play([...listening, heard(1, 'tr', 'Merhaba.'), engine({ type: 'stopped', reason: 'user' })]);
  const choose = (pair: TalkState['conversation']['pair'], from = talked) => play([{ type: 'choosePair', pair, at: 99 }], from);

  test('swapping sides keeps the conversation', () => {
    expect(withLang(['tr', 'fa'], 0, 'fa')).toEqual(['fa', 'tr']);
    expect(lines(choose(['fa', 'tr']))).toHaveLength(1);
  });

  test('a new language starts a new conversation', () => {
    const { conversation } = choose(['tr', 'en']);
    expect(conversation).toMatchObject({ pair: ['tr', 'en'], turns: [] });
    expect(conversation.id).not.toBe(talked.conversation.id);
  });

  test('is not possible while listening', () => {
    const state = play(listening);
    expect(choose(['tr', 'en'], state)).toBe(state);
  });
});
