import { NativeModule, requireNativeModule } from 'expo';

import type { Lang, ListenEvent, MicPermission, Pair } from './src/TntEngine.types';

export * from './src/TntEngine.types';

type Events = { onListen: (event: ListenEvent) => void };

declare class TntEngineModule extends NativeModule<Events> {
  /** Loads the models for this pair and frees the rest. Safe to call again; `listen` calls it itself. */
  prepare(red: Lang, blue: Lang): Promise<void>;
  /** Opens the microphone. Resolves once audio is flowing. */
  listen(red: Lang, blue: Lang): Promise<void>;
  /** Ends the current turn and closes the microphone. Resolves after the `stopped` event. No-op when not listening. */
  stop(): Promise<void>;
  translate(text: string, from: Lang, to: Lang): Promise<string>;
  /** Only looks, never asks. */
  isMicrophoneAllowed(): Promise<boolean>;
  requestMicrophone(): Promise<MicPermission>;
}

const native = requireNativeModule<TntEngineModule>('TntEngine');

export const engine = {
  prepare: ([red, blue]: Pair) => native.prepare(red, blue),
  listen: ([red, blue]: Pair) => native.listen(red, blue),
  stop: () => native.stop(),
  translate: (text: string, from: Lang, to: Lang) => native.translate(text, from, to),
  isMicrophoneAllowed: () => native.isMicrophoneAllowed(),
  requestMicrophone: () => native.requestMicrophone(),
  onListen: (handler: (event: ListenEvent) => void) => native.addListener('onListen', handler),
};
