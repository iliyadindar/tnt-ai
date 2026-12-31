import type { Lang, ListenEvent, MicPermission, Pair } from '@/modules/tnt-engine';

export type Translation = { state: 'pending' } | { state: 'done'; text: string } | { state: 'failed' };

export type Turn = { id: string; lang: Lang; text: string; translation: Translation; at: number };

export type Conversation = {
  id: string;
  pair: Pair;
  turns: readonly Turn[];
  startedAt: number;
  updatedAt: number;
};

/** The words of the person speaking right now. It becomes a Turn with the same id once heard. */
export type Live = { id: string; lang: Lang | null; text: string };

export type Notice = 'micBusy' | 'failed';

export type Mode =
  | { at: 'loading' }
  | { at: 'needsMicrophone'; blocked: boolean }
  | { at: 'idle'; notice: Notice | null }
  | ActiveMode;

/** From the press of the button until the engine has closed the microphone and settled every turn. */
export type ActiveMode = { at: 'starting' | 'listening' | 'stopping'; session: string; live: Live | null };

export type TalkState = { mode: Mode; conversation: Conversation };

export type TurnEvent = Exclude<ListenEvent, { type: 'level' }>;

export type Action =
  | { type: 'ready'; notice: Notice | null }
  | { type: 'open'; conversation: Conversation }
  | { type: 'choosePair'; pair: Pair; at: number }
  | { type: 'start'; session: string }
  | { type: 'listening' }
  | { type: 'stop' }
  | { type: 'refused'; notice: Notice }
  | { type: 'microphone'; permission: MicPermission }
  | { type: 'engine'; event: TurnEvent; at: number }
  | { type: 'retry'; turn: string }
  | { type: 'retried'; conversation: string; turn: string; text: string | null; at: number }
  | { type: 'delete'; turn: string }
  | { type: 'restore'; conversation: string; turn: Turn };

export const newConversation = (pair: Pair, at: number): Conversation => ({
  id: String(at),
  pair,
  turns: [],
  startedAt: at,
  updatedAt: at,
});

export const isActive = (mode: Mode): mode is ActiveMode =>
  mode.at === 'starting' || mode.at === 'listening' || mode.at === 'stopping';

export const otherLang = (pair: Pair, lang: Lang): Lang => (lang === pair[0] ? pair[1] : pair[0]);

/** Picking a language for one wire. Picking the other wire's language swaps the two. */
export function withLang([red, blue]: Pair, side: 0 | 1, lang: Lang): Pair {
  if (side === 0) return [lang, lang === blue ? red : blue];
  return [lang === red ? blue : red, lang];
}

const setTurns = (state: TalkState, turns: readonly Turn[], at = state.conversation.updatedAt): TalkState => ({
  ...state,
  conversation: { ...state.conversation, turns, updatedAt: at },
});

const setTranslation = (state: TalkState, id: string, translation: Translation, at?: number) =>
  state.conversation.turns.some((turn) => turn.id === id)
    ? setTurns(state, state.conversation.turns.map((turn) => (turn.id === id ? { ...turn, translation } : turn)), at)
    : state;

function onEngine(state: TalkState, event: TurnEvent, at: number): TalkState {
  const { mode, conversation } = state;
  if (!isActive(mode)) return state;

  if (event.type === 'stopped') {
    const notice = event.reason === 'interrupted' ? 'micBusy' : event.reason === 'failed' ? 'failed' : null;
    return { ...state, mode: { at: 'idle', notice } };
  }

  // The engine counts turns from the start of a session, so the session keeps ids unique.
  const id = `${mode.session}.${event.turn}`;
  const withoutLive = { ...state, mode: mode.live?.id === id ? { ...mode, live: null } : mode };

  switch (event.type) {
    case 'hearing':
      return { ...state, mode: { ...mode, live: { id, lang: event.lang, text: event.text } } };
    case 'heard':
      return setTurns(
        withoutLive,
        [...conversation.turns, { id, lang: event.lang, text: event.text, translation: { state: 'pending' }, at }],
        at,
      );
    case 'dropped':
      return withoutLive;
    case 'translated':
      return setTranslation(state, id, { state: 'done', text: event.text }, at);
    case 'translationFailed':
      return setTranslation(state, id, { state: 'failed' }, at);
  }
}

export function reduce(state: TalkState, action: Action): TalkState {
  const { mode, conversation } = state;
  switch (action.type) {
    case 'ready':
      return mode.at === 'loading' ? { ...state, mode: { at: 'idle', notice: action.notice } } : state;
    case 'open':
      return isActive(mode) ? state : { ...state, conversation: action.conversation };
    case 'choosePair': {
      if (isActive(mode)) return state;
      const [red, blue] = action.pair;
      const sameTwo = conversation.pair.includes(red) && conversation.pair.includes(blue);
      return {
        ...state,
        conversation:
          sameTwo || conversation.turns.length === 0
            ? { ...conversation, pair: action.pair }
            : newConversation(action.pair, action.at),
      };
    }
    case 'start':
      return isActive(mode) ? state : { ...state, mode: { at: 'starting', session: action.session, live: null } };
    case 'listening':
      return mode.at === 'starting' ? { ...state, mode: { ...mode, at: 'listening' } } : state;
    case 'stop':
      return mode.at === 'starting' || mode.at === 'listening'
        ? { ...state, mode: { ...mode, at: 'stopping' } }
        : state;
    case 'refused':
      return { ...state, mode: { at: 'idle', notice: action.notice } };
    case 'microphone':
      return {
        ...state,
        mode:
          action.permission === 'granted'
            ? { at: 'idle', notice: null }
            : { at: 'needsMicrophone', blocked: action.permission === 'blocked' },
      };
    case 'engine':
      return onEngine(state, action.event, action.at);
    case 'retry':
      return setTranslation(state, action.turn, { state: 'pending' });
    case 'retried':
      if (action.conversation !== conversation.id) return state;
      return setTranslation(
        state,
        action.turn,
        action.text === null ? { state: 'failed' } : { state: 'done', text: action.text },
        action.at,
      );
    case 'delete':
      return setTurns(state, conversation.turns.filter((turn) => turn.id !== action.turn));
    case 'restore':
      if (action.conversation !== conversation.id) return state;
      return setTurns(state, [...conversation.turns, action.turn].sort((a, b) => a.at - b.at));
  }
}
