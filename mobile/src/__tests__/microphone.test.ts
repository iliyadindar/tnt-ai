import type { Action } from '../conversation';
import { createMicrophone } from '../microphone';

/** An engine that counts whether the microphone is open, and opens only when told to. */
function setup({ permission = 'granted' as 'granted' | 'blocked', error = null as string | null } = {}) {
  let open = false;
  let finishOpening = () => {};
  const actions: Action[] = [];
  const engine = {
    requestMicrophone: async () => permission,
    listen: () =>
      new Promise<void>((resolve, reject) => {
        finishOpening = () => {
          if (error) return reject(Object.assign(new Error(error), { code: error }));
          open = true;
          resolve();
        };
      }),
    stop: async () => {
      open = false;
      microphone.onEvent({ type: 'stopped', reason: 'user' }, 1);
    },
    translate: jest.fn(),
  };
  const microphone = createMicrophone(engine, (action) => actions.push(action));
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  return { microphone, isOpen: () => open, opened: async () => { await settle(); finishOpening(); await settle(); }, last: () => actions.at(-1) };
}

test('letting go before the microphone is open still closes it', async () => {
  const { microphone, isOpen, opened, last } = setup();
  microphone.start(['tr', 'fa'], 's');
  await microphone.stop();
  await opened();
  expect(isOpen()).toBe(false);
  expect(last()).not.toMatchObject({ type: 'listening' });
});

test('letting go during a slow opening closes it as soon as it is open', async () => {
  const { microphone, isOpen, opened, last } = setup();
  microphone.start(['tr', 'fa'], 's');
  await new Promise((resolve) => setTimeout(resolve));
  await microphone.stop();
  await opened();
  expect(isOpen()).toBe(false);
  expect(last()).toMatchObject({ type: 'engine', event: { type: 'stopped' } });
});

test('Android reports the permission dialog as leaving the app, and listening still starts after it', async () => {
  const { microphone, isOpen, opened, last } = setup();
  microphone.start(['tr', 'fa'], 's');
  await microphone.leave();
  await opened();
  expect(isOpen()).toBe(true);
  expect(last()).toEqual({ type: 'listening' });
});

test('leaving the app closes the microphone', async () => {
  const { microphone, isOpen, opened } = setup();
  microphone.start(['tr', 'fa'], 's');
  await opened();
  await microphone.leave();
  expect(isOpen()).toBe(false);
});

test('it can be opened again after a stop', async () => {
  const { microphone, isOpen, opened } = setup();
  microphone.start(['tr', 'fa'], 'one');
  await opened();
  await microphone.stop();
  microphone.start(['tr', 'fa'], 'two');
  await opened();
  expect(isOpen()).toBe(true);
});

test.each([
  [{ permission: 'blocked' as const }, { type: 'microphone', permission: 'blocked' }],
  [{ error: 'MIC_NOT_GRANTED' }, { type: 'microphone', permission: 'denied' }],
  [{ error: 'MIC_BUSY' }, { type: 'refused', notice: 'micBusy' }],
  [{ error: 'ENGINE_FAILED' }, { type: 'refused', notice: 'failed' }],
])('says why it could not listen: %j', async (options, action) => {
  const { microphone, opened, last } = setup(options);
  microphone.start(['tr', 'fa'], 's');
  await opened();
  expect(last()).toEqual(action);
});
