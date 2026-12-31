import { StyleSheet } from 'react-native';

import type { Lang, Pair } from '@/modules/tnt-engine';

import { allLanguages, languages } from '../languages';
import { Check } from './glyphs';
import { Option, Sheet } from './Sheet';
import { Words } from './Words';

type Props = { pair: Pair; side: 0 | 1; onPick: (lang: Lang) => void; onClose: () => void };

export function LanguagePicker({ pair, side, onPick, onClose }: Props) {
  const wire = side ? 'blue' : 'red';
  return (
    <Sheet title={side ? 'Language on the right' : 'Language on the left'} onClose={onClose}>
      {allLanguages.map((lang) => {
        const selected = lang === pair[side];
        const swaps = lang === pair[1 - side];
        return (
          <Option
            key={lang}
            selected={selected}
            label={languages[lang].english + (swaps ? ', swaps sides' : '')}
            onPress={() => {
              if (!selected) onPick(lang);
              onClose();
            }}
          >
            <Words font="display" size={28} lang={lang} color={selected ? wire : 'ink'}>
              {languages[lang].name}
            </Words>
            <Words size={14} color="soft" style={styles.note}>
              {swaps ? 'Swaps sides' : ''}
            </Words>
            {selected && <Check color={wire} />}
          </Option>
        );
      })}
    </Sheet>
  );
}

const styles = StyleSheet.create({ note: { flex: 1, textAlign: 'right' } });
