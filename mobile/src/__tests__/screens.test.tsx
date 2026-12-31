import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, type AppStateStatus } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import History from '@/app/history';
import Talk from '@/app/index';
import type { ListenEvent } from '@/modules/tnt-engine';

import { BarProvider } from '../Bar';
import { saveConversation } from '../storage';
import { TalkProvider } from '../Talk';

let mockEmit = (_event: ListenEvent) => {};
const mockEngine = {
  permission: 'granted',
  prepare: jest.fn(async () => {}),
  listen: jest.fn(async () => {}),
  stop: jest.fn(async () => mockEmit({ type: 'stopped', reason: 'user' })),
  translate: jest.fn(async () => 'سلام'),
  isMicrophoneAllowed: async () => mockEngine.permission === 'granted',
  requestMicrophone: jest.fn(async (): Promise<string> => mockEngine.permission),
  onListen: (listener: (event: ListenEvent) => void) => {
    mockEmit = listener;
    return { remove: () => {} };
  },
};
jest.mock('@/modules/tnt-engine', () => ({
  get engine() {
    return mockEngine;
  },
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('expo-haptics', () => ({ impactAsync: async () => {}, ImpactFeedbackStyle: {} }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };

async function show(page: React.ReactElement) {
  await render(
    <GestureHandlerRootView>
      <SafeAreaProvider initialMetrics={metrics}>
        <BarProvider>
          <TalkProvider>{page}</TalkProvider>
        </BarProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
}
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await button(name));
const emit = (...events: ListenEvent[]) => act(async () => events.forEach((event) => mockEmit(event)));

beforeEach(async () => {
  jest.clearAllMocks();
  // React Native's stand-in answers `false`, which would take the Undo bar away at once.
  jest.spyOn(AccessibilityInfo, 'getRecommendedTimeoutMillis').mockImplementation(async (ms) => ms);
  mockEngine.permission = 'granted';
  await AsyncStorage.clear();
  await AsyncStorage.setItem('@tnt/settings', JSON.stringify({ pair: ['tr', 'fa'], theme: 'system' }));
});

test('greets both people in their own language', async () => {
  await show(<Talk />);
  expect(await screen.findByText(/Dokun ve konuş/)).toBeOnTheScreen();
  expect(screen.getByText(/بزن و حرف بزن/)).toBeOnTheScreen();
});

test('shows the words while someone speaks, then the translation', async () => {
  await show(<Talk />);
  await press('Start listening');
  expect(await screen.findByText('Listening')).toBeOnTheScreen();

  await emit({ type: 'hearing', turn: 1, lang: 'tr', text: 'Merha' });
  expect(screen.getByText(/Merha/)).toBeOnTheScreen();

  await emit({ type: 'heard', turn: 1, lang: 'tr', text: 'Merhaba.' });
  expect(await button(/Turkish: Merhaba\.\s+Translating to Persian/)).toBeOnTheScreen();

  await emit({ type: 'translated', turn: 1, text: 'سلام.' });
  expect(await button(/Turkish: Merhaba\.\s+Persian: سلام\./)).toBeOnTheScreen();

  await press('Stop listening');
  expect(await button('New')).toBeOnTheScreen();
});

test('a failed translation can be tried again', async () => {
  await show(<Talk />);
  await press('Start listening');
  await emit({ type: 'heard', turn: 1, lang: 'tr', text: 'Merhaba.' }, { type: 'translationFailed', turn: 1 });
  await press(/Try again/);
  expect(await button(/Persian: سلام/)).toBeOnTheScreen();
  expect(mockEngine.translate).toHaveBeenCalledWith('Merhaba.', 'tr', 'fa');
});

test('asks for the microphone in both languages, and points to Settings once the phone stops asking', async () => {
  mockEngine.permission = 'denied';
  await show(<Talk />);
  await press('Start listening');
  expect(await button('Allow microphone')).toBeOnTheScreen();
  expect(screen.getByText(/mikrofon gerekiyor/)).toBeOnTheScreen();
  expect(screen.getByText(/میکروفون/)).toBeOnTheScreen();

  mockEngine.permission = 'blocked';
  await press('Allow microphone');
  expect(await button('Open Settings')).toBeOnTheScreen();
  expect(mockEngine.listen).not.toHaveBeenCalled();
});

test('coming back from Settings looks at the permission without asking again', async () => {
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  });
  const comeBack = () => act(async () => [...listeners].forEach((listener) => listener('active')));

  mockEngine.permission = 'blocked';
  await show(<Talk />);
  await press('Start listening');
  await button('Open Settings');
  await comeBack();
  expect(await button('Open Settings')).toBeOnTheScreen();

  mockEngine.permission = 'granted';
  await comeBack();
  expect(await screen.findByText(/Dokun ve konuş/)).toBeOnTheScreen();
  expect(mockEngine.requestMicrophone).toHaveBeenCalledTimes(1);
});

test('history lists what was said, and a deleted conversation can be brought back', async () => {
  await saveConversation({
    id: 'a',
    pair: ['tr', 'fa'],
    startedAt: 1,
    updatedAt: 2,
    turns: [{ id: 'a.1', lang: 'tr', text: 'Kiralık ev hâlâ boş mu?', translation: { state: 'failed' }, at: 1 }],
  });
  await show(<History />);
  const row = await button(/Kiralık ev/);
  await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
  expect(await button('Undo')).toBeOnTheScreen();
  expect(screen.queryByText(/Kiralık ev/)).toBeNull();

  await press('Undo');
  expect(await screen.findByText(/Kiralık ev/)).toBeOnTheScreen();
});

test('a swipe that reports the delete twice can still be undone', async () => {
  await saveConversation({
    id: 'a',
    pair: ['tr', 'fa'],
    startedAt: 1,
    updatedAt: 2,
    turns: [{ id: 'a.1', lang: 'tr', text: 'Kiralık ev hâlâ boş mu?', translation: { state: 'failed' }, at: 1 }],
  });
  await show(<History />);
  const row = await button(/Kiralık ev/);
  const remove = row.props.onAccessibilityAction;
  await act(async () => {
    remove();
    remove();
  });

  await press('Undo');
  expect(await screen.findByText(/Kiralık ev/)).toBeOnTheScreen();
});

test('an empty history says where conversations are kept', async () => {
  await show(<History />);
  expect(await screen.findByText(/on this phone only/)).toBeOnTheScreen();
});
