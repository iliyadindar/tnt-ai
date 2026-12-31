import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { createContext, type ReactNode, use, useEffect, useReducer, useState } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';
import { type SharedValue, useSharedValue } from 'react-native-reanimated';

import { engine, type Pair } from '@/modules/tnt-engine';

import { useBar } from './Bar';
import { newConversation, otherLang, reduce, type TalkState, type Turn } from './conversation';
import { createMicrophone } from './microphone';
import * as storage from './storage';
import { applyTheme } from './theme';

/** Coming back within this time continues the conversation, in case Android closed the app meanwhile. */
const RESUME_MS = 30 * 60_000;

type Talk = TalkState & {
  /** Settings and history are read, so the first real frame can be drawn. */
  booted: boolean;
  /** The voice, 0..1. A shared value, because it changes 20 times a second and React must not render for it. */
  level: SharedValue<number>;
  start: () => void;
  stop: () => Promise<void>;
  choosePair: (pair: Pair) => void;
  startNew: () => void;
  open: (id: string) => Promise<boolean>;
  retry: (turn: Turn) => void;
  deleteTurn: (turn: Turn) => void;
  /** Leaves the open conversation if it is one of these, so that saving it cannot bring it back. */
  leave: (ids: string[]) => void;
};

const TalkContext = createContext<Talk | null>(null);

export function useTalk() {
  const talk = use(TalkContext);
  if (!talk) throw new Error('useTalk outside TalkProvider');
  return talk;
}

const buzz = (style: Haptics.ImpactFeedbackStyle) => Haptics.impactAsync(style).catch(() => {});

async function loadLast() {
  await storage.migrateV1().catch(() => {});
  const { pair, theme } = await storage.loadSettings();
  const latest = (await storage.listConversations()).at(0);
  const recent = latest && Date.now() - latest.updatedAt < RESUME_MS ? await storage.loadConversation(latest.id) : null;
  return { theme, conversation: recent ?? newConversation(pair, Date.now()) };
}

export function TalkProvider({ children }: { children: ReactNode }) {
  const bar = useBar();
  const level = useSharedValue(0);
  const [booted, setBooted] = useState(false);
  const [state, dispatch] = useReducer(reduce, null, () => ({
    mode: { at: 'loading' as const },
    conversation: newConversation(['en', 'tr'], Date.now()),
  }));
  const [microphone] = useState(() => createMicrophone(engine, dispatch));
  const { mode, conversation } = state;
  const [red, blue] = conversation.pair;

  useEffect(() => {
    loadLast()
      .then(({ theme, conversation }) => {
        applyTheme(theme);
        dispatch({ type: 'open', conversation });
      })
      .catch(() => {})
      .finally(() => setBooted(true));
  }, []);

  useEffect(() => {
    if (!booted) return;
    storage.saveSettings({ pair: [red, blue] }).catch(() => {});
    // `listen` loads the models itself, so a failure here only matters while the button still waits for it.
    engine.prepare([red, blue]).then(
      () => dispatch({ type: 'ready', notice: null }),
      () => dispatch({ type: 'ready', notice: 'failed' }),
    );
  }, [booted, red, blue]);

  useEffect(() => {
    if (!booted) return;
    storage.saveConversation(conversation).catch(() => bar.show('Couldn’t save. Free some space on this phone.'));
  }, [booted, conversation, bar]);

  useEffect(() => {
    const subscription = engine.onListen((event) => {
      if (event.type === 'level') return level.set(event.value);
      microphone.onEvent(event, Date.now());
      if (event.type === 'heard') buzz(Haptics.ImpactFeedbackStyle.Light);
      if (event.type === 'translated') {
        AccessibilityInfo.announceForAccessibilityWithOptions(event.text, { queue: true });
      }
      if (event.type === 'translationFailed') {
        AccessibilityInfo.announceForAccessibilityWithOptions('Couldn’t translate this.', { queue: true });
      }
    });
    return () => {
      subscription.remove();
      microphone.stop();
    };
  }, [level, microphone]);

  const listening = mode.at === 'listening';
  useEffect(() => {
    if (!listening) return;
    buzz(Haptics.ImpactFeedbackStyle.Medium);
    activateKeepAwakeAsync().catch(() => {});
    return () => {
      buzz(Haptics.ImpactFeedbackStyle.Medium);
      deactivateKeepAwake().catch(() => {});
    };
  }, [listening]);

  const blocked = mode.at === 'needsMicrophone' && mode.blocked;
  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (next) => {
      if (next === 'background') microphone.stop();
      // Back from the Settings app. The system does not ask again when blocked, so this only reads the answer.
      if (next === 'active' && blocked) {
        dispatch({ type: 'microphone', permission: await engine.requestMicrophone() });
      }
    });
    return () => subscription.remove();
  }, [blocked, microphone]);

  const open = (next: typeof conversation) => {
    bar.clear();
    dispatch({ type: 'open', conversation: next });
  };
  const startNew = () => open(newConversation(conversation.pair, Date.now()));

  const talk: Talk = {
    ...state,
    booted,
    level,
    start: () => {
      microphone.start(conversation.pair, String(Date.now()));
    },
    stop: microphone.stop,
    choosePair: (pair) => dispatch({ type: 'choosePair', pair, at: Date.now() }),
    startNew,
    open: async (id) => {
      const saved = await storage.loadConversation(id);
      if (saved) open(saved);
      return saved !== null;
    },
    retry: (turn) => {
      dispatch({ type: 'retry', turn: turn.id });
      const answer = (text: string | null) =>
        dispatch({ type: 'retried', conversation: conversation.id, turn: turn.id, text, at: Date.now() });
      engine.translate(turn.text, turn.lang, otherLang(conversation.pair, turn.lang)).then(answer, () => answer(null));
    },
    deleteTurn: (turn) => {
      dispatch({ type: 'delete', turn: turn.id });
      bar.show('Deleted', () => dispatch({ type: 'restore', conversation: conversation.id, turn }));
    },
    leave: (ids) => {
      if (ids.includes(conversation.id)) dispatch({ type: 'open', conversation: newConversation(conversation.pair, Date.now()) });
    },
  };

  return <TalkContext value={talk}>{children}</TalkContext>;
}
