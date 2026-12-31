/** The four languages TNT has always supported. Adding one means adding a model file, see mobile/engine/README.md. */
export type Lang = 'en' | 'tr' | 'fa' | 'ar';

/** The two languages on the table: the red wire and the blue wire. Always two different languages. */
export type Pair = readonly [red: Lang, blue: Lang];

/** `blocked`: the system will not ask again, only the Settings app can grant it. */
export type MicPermission = 'granted' | 'denied' | 'blocked';

/**
 * What happens between `listen` and `stopped`. A turn is one person speaking until they pause.
 * For each turn id: any number of `hearing`, then exactly one of `heard` or `dropped`.
 * Every `heard` is followed by exactly one `translated` or `translationFailed`, possibly after the next turn started.
 * `stopped` comes last, after every turn is settled.
 */
export type ListenEvent =
  /** Voice level 0..1, about 20 times a second. */
  | { type: 'level'; value: number }
  /** Live text, replacing the previous text of this turn. `lang` is null until known and can still change once. */
  | { type: 'hearing'; turn: number; lang: Lang | null; text: string }
  /** The final words of a turn. */
  | { type: 'heard'; turn: number; lang: Lang; text: string }
  /** The turn held no words (a cough, a door). */
  | { type: 'dropped'; turn: number }
  | { type: 'translated'; turn: number; text: string }
  | { type: 'translationFailed'; turn: number }
  /** `user`: `stop` was called or the person left the app. `interrupted`: a call or another app took the microphone. */
  | { type: 'stopped'; reason: 'user' | 'interrupted' | 'failed' };

/** Codes on errors thrown by the engine. */
export type EngineErrorCode = 'MIC_NOT_GRANTED' | 'MIC_BUSY' | 'MODEL_FAILED' | 'ALREADY_LISTENING';
