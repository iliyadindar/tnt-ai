import { Appearance, useColorScheme } from 'react-native';

import type { ThemeChoice } from './storage';

const light = {
  ground: '#E9EDF0',
  sheet: '#F7F9FA',
  ink: '#17202A',
  soft: '#55616E',
  hair: '#C9D1D8',
  red: '#C9281C',
  blue: '#1F4FD1',
  on: '#FFFFFF',
};

const dark: typeof light = {
  ground: '#202830',
  sheet: '#2B353F',
  ink: '#F3F6F8',
  soft: '#A9B5C1',
  hair: '#43505C',
  red: '#FF7D6E',
  blue: '#8FB0FF',
  on: '#17202A',
};

export type Color = keyof typeof light;
export type Wire = 'red' | 'blue';

export const useDark = () => useColorScheme() === 'dark';
export const useColors = () => (useDark() ? dark : light);

/** Also moves the system parts, such as the keyboard and the permission dialog. */
export const applyTheme = (choice: ThemeChoice) =>
  Appearance.setColorScheme(choice === 'system' ? 'auto' : choice);

/** Distances from the screen edge. */
export const WIRE_INSET = 24;
export const TEXT_INSET = 44;
/** Text stops being readable in very long lines, so wide screens keep a column. */
export const COLUMN = 680;
export const TOUCH = 48;
