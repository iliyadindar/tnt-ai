/// <reference types="jest" />
import 'react-native-gesture-handler/jestSetup';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'));
// Reanimated 4.7 connects to its native half while loading, even for its own mock, and there is none here.
jest.mock('react-native-reanimated/src/initializers', () => ({ initializeReanimatedModule: () => {} }));
jest.mock('react-native-reanimated', () => {
  const mock = require('react-native-reanimated/mock');
  // The mock makes a new value on every render, a phone keeps one. Gesture Handler also listens to it.
  const make = (init: unknown) => {
    let value = init;
    return {
      get: () => value,
      set: (next: unknown) => {
        value = typeof next === 'function' ? next(value) : next;
      },
      addListener: () => {},
      removeListener: () => {},
    };
  };
  return { ...mock, useSharedValue: (init: unknown) => require('react').useState(() => make(init))[0] };
});
