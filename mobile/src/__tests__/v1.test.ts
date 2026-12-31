import { importV1 } from '../v1';

const message = (over: object) => ({ id: 'm', type: 'user', targetLanguage: 'English', timestamp: 5, ...over });
const texts = (sessions: unknown) => importV1(sessions).map(({ pair, turns }) => [pair, turns.map((turn) => turn.text)]);

test('reads language names and codes, and guesses the language from the script when v1 did not know it', () => {
  const [conversation] = importV1([
    {
      createdAt: 1,
      messages: [
        message({ transcript: 'Merhaba', translation: 'Hello', detectedLanguage: 'Turkish' }),
        message({ transcript: 'Good morning', translation: 'Günaydın', detectedLanguage: 'en', targetLanguage: 'Turkish' }),
        message({ transcript: 'Teşekkürler', translation: 'Thanks', detectedLanguage: 'unknown' }),
      ],
    },
  ]);
  expect(conversation.pair).toEqual(['tr', 'en']);
  expect(conversation.turns.map((turn) => [turn.lang, turn.translation])).toEqual([
    ['tr', { state: 'done', text: 'Hello' }],
    ['en', { state: 'done', text: 'Günaydın' }],
    ['tr', { state: 'done', text: 'Thanks' }],
  ]);
});

test('starts another conversation where the languages changed', () => {
  expect(
    texts([
      {
        messages: [
          message({ transcript: 'Merhaba', detectedLanguage: 'Turkish' }),
          message({ transcript: 'سلام', detectedLanguage: 'Persian', targetLanguage: 'Arabic' }),
        ],
      },
    ]),
  ).toEqual([
    [['tr', 'en'], ['Merhaba']],
    [['fa', 'ar'], ['سلام']],
  ]);
});

test('keeps every readable message from a damaged history and skips the rest', () => {
  expect(
    texts([
      null,
      'text',
      { messages: 'no list' },
      {
        messages: [
          null,
          message({ transcript: '   ' }),
          message({ transcript: 42 }),
          message({ transcript: 'Hello', detectedLanguage: undefined, targetLanguage: null, timestamp: 'soon' }),
          message({ translation: 'Only a translation' }),
        ],
      },
    ]),
  ).toEqual([[['en', 'tr'], ['Hello', 'Only a translation']]]);
  expect(importV1({ not: 'a list' })).toEqual([]);
});
