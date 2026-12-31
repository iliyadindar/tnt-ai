import { Platform, Text, type TextProps } from 'react-native';

import type { Lang } from '@/modules/tnt-engine';

import { languages } from '../languages';
import { type Color, useColors } from '../theme';

const fonts = {
  display: 'Lalezar-Regular',
  regular: 'Vazirmatn-Regular',
  medium: 'Vazirmatn-Medium',
  strong: 'Vazirmatn-SemiBold',
};

type Props = Omit<TextProps, 'children'> & {
  children: string;
  size: number;
  font?: keyof typeof fonts;
  color?: Color;
  /** Sets the direction. Leave it out for the English interface. */
  lang?: Lang;
  align?: 'center';
};

/** All text in the app. Each block runs in the direction of its own language, whatever the phone's language is. */
export function Words({ children, size, font = 'regular', color = 'ink', lang = 'en', align, style, ...rest }: Props) {
  const colors = useColors();
  const { rtl } = languages[lang];
  const height = font === 'display' ? (rtl ? 1.35 : 1.15) : 1.5;
  // Android ignores writingDirection and goes by the first letter, which can be the "TNT" in a Persian sentence.
  const mark = Platform.OS === 'android' ? (rtl ? '\u200F' : '\u200E') : '';
  return (
    <Text
      {...rest}
      style={[
        {
          fontFamily: fonts[font],
          fontSize: size,
          lineHeight: Math.round(size * height),
          color: colors[color],
          textAlign: align ?? (rtl ? 'right' : 'left'),
          writingDirection: rtl ? 'rtl' : 'ltr',
        },
        style,
      ]}
    >
      {mark + children}
    </Text>
  );
}
