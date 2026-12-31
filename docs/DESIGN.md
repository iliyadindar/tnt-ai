# TNT 2 design

TNT is a phone lying between two people who do not share a language. Each of them has to understand it without instructions.

## The idea: two wires

A detonator has two wires. TNT has two languages. The red wire is one, the blue wire is the other, and both plug into the button.

- Each wire starts at its language name at the top, runs down its side of the screen, and curves into the button.
- While TNT listens, the wire vibrates with the voice. It is the level meter.
- Until TNT knows the language, both wires vibrate. When it knows, the other wire goes slack and dims. That is the whole detection UI.
- A turn hangs off the wire of the person who spoke, joined by a short branch. Red turns sit left, blue turns sit right.

Everything else stays quiet: no cards, no shadows, no gradients, no blur.

## Tokens

| Token | Light | Dark | Use |
| - | - | - | - |
| ground | `#E9EDF0` | `#202830` | screen |
| sheet | `#F7F9FA` | `#2B353F` | sheets, rows |
| ink | `#17202A` | `#F3F6F8` | translations, idle button |
| soft | `#55616E` | `#A9B5C1` | secondary text |
| hair | `#C9D1D8` | `#43505C` | separators |
| red | `#C9281C` | `#FF7D6E` | first language |
| blue | `#1F4FD1` | `#8FB0FF` | second language |
| on | `#FFFFFF` | `#17202A` | text on red, blue |

Text pairs must reach 4.5:1. Red and blue are never the only signal: side, name and branch say the same thing.

**Type.** Lalezar (display: language names, first-run words, the Show screen) and Vazirmatn 400/500/600 (everything else). Both were drawn for Persian and Latin together, so neither script looks like a fallback. Both are OFL and bundled.
Sizes: 34 names, 48 first-run, 58 Show (shrinks to fit), 24 translation, 27 live, 16 original, 14 captions. Line height 1.5 for Vazirmatn, 1.35 for Lalezar in Arabic script. Respect the system text size.

**Space.** 4-point grid. Wires sit 24 from the edge. Text starts 44 from the edge, so a wire vibrating by 8 never touches it. Touch targets are at least 48.

**Direction.** The app layout never mirrors: red is always left. Each block of text takes the direction of its own language.

## Screens

### Talk (home)

```
 Türkçe                فارسی     tap a name to change that language
 |                         |
 |- Merhaba, ... (soft)    |     original
 |  سلام، ... (ink, large) |     translation
 |                         |
 |        ... (soft) دو   -|
 |        İki sokak ...    |
  \                       /
   ------- ( mic ) -------
 History                 New
```

- Before the first turn, each half greets one person in their own language: "Dokun ve konuş" on red, "بزن و حرف بزن" on blue, with one line saying what TNT does.
- One tap starts listening. TNT splits turns by itself, so two people can talk back and forth without touching the phone. One tap stops.
- The live turn shows its words as they arrive, in the wire's colour. When the turn ends the words settle to `soft` and the translation appears in `ink`.
- While listening, History and New are hidden and the stop button takes the live wire's colour. The caption under it says "Listening".
- Tapping a turn opens Show. Long-pressing a turn offers Copy original, Copy translation, Delete.
- New starts a fresh conversation. The old one is already saved, so there is nothing to confirm.

### Show

The translation, as large as fits, on a full screen of the reader's colour. Actions: Speak (only if the phone has an offline voice for that language), Copy, Flip (turns the text 180° for someone across the table), Close.

### History

One row per conversation: its first words, the date, and a strip of red and blue ticks in the order people spoke. Swipe to delete, with Undo for five seconds. No "are you sure?".

### Language picker

A bottom sheet with the four languages in their own names. Choosing the other wire's language swaps the two.

### On this phone

Reached from History. Says that everything runs on the phone, and that the Android app has no internet permission. Theme: System, Light, Dark. Delete all conversations. Licences.

## States

| State | What the person sees |
| - | - |
| Models loading (first second or two) | Wires draw themselves from the names down to the button. The button works once they arrive. |
| Microphone not granted | On red and blue ground text: "TNT needs the microphone to hear you." Button: "Allow microphone", or "Open Settings" when blocked. |
| Microphone taken (call, other app) | Caption: "Another app is using the microphone." The conversation is kept. |
| Turn without words | Nothing. The live turn fades out. |
| Translation failed | The original stays, with "Couldn't translate this. Try again" as a button. |

## Motion

One rule: things move along the wire. Wires draw in once at launch, vibrate with the voice, and go slack when the other language is chosen. New turns grow out of their branch in 200 ms. With Reduce Motion on, the wire changes thickness instead of vibrating and nothing travels.

## Words

Sentence case, plain verbs. The same action keeps its name everywhere: "Delete" gives "Deleted".
