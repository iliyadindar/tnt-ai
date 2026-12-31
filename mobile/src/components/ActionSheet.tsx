import type { Lang } from '@/modules/tnt-engine';

import { Option, Sheet } from './Sheet';
import { Words } from './Words';

type Props = {
  /** The words the actions are about. */
  about: string;
  lang: Lang;
  actions: { label: string; run: () => void }[];
  onClose: () => void;
};

export function ActionSheet({ about, lang, actions, onClose }: Props) {
  return (
    <Sheet title={about} lang={lang} onClose={onClose}>
      {actions.map(({ label, run }) => (
        <Option
          key={label}
          onPress={() => {
            onClose();
            run();
          }}
        >
          <Words size={16} font="medium">
            {label}
          </Words>
        </Option>
      ))}
    </Sheet>
  );
}
