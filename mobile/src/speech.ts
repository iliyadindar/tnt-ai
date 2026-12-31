import * as Speech from 'expo-speech';
import { useEffect, useState } from 'react';

import type { Lang } from '@/modules/tnt-engine';

/**
 * A voice that is on the phone, or null. Android also lists Google's cloud voices, named "...-network",
 * and those would need the internet permission the app does not have.
 */
export function useVoice(lang: Lang): string | null {
  const [voice, setVoice] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    Speech.getAvailableVoicesAsync()
      .then((voices) => {
        const match = voices.find(
          ({ language, identifier }) => language.toLowerCase().split(/[-_]/)[0] === lang && !/network/i.test(identifier),
        );
        if (current) setVoice(match?.identifier ?? null);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [lang]);
  return voice;
}
