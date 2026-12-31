import type { engine as nativeEngine, EngineErrorCode, ListenEvent, Pair } from '@/modules/tnt-engine';

import type { Action, Notice } from './conversation';

type Engine = Pick<typeof nativeEngine, 'listen' | 'stop' | 'requestMicrophone'>;

const codeOf = (error: unknown) => (error as { code?: EngineErrorCode } | null)?.code;

/**
 * Opens and closes the microphone. Opening takes a moment, so a stop can arrive before the engine
 * is ready; it is then carried out as soon as the engine opens. The microphone never outlives the wish for it.
 */
export function createMicrophone(engine: Engine, dispatch: (action: Action) => void) {
  let session: { wanted: boolean; open: boolean } | null = null;

  const end = (action: Action) => {
    session = null;
    dispatch(action);
  };
  const refuse = (notice: Notice) => end({ type: 'refused', notice });
  const close = () => engine.stop().catch(() => refuse('failed'));

  return {
    async start(pair: Pair, id: string) {
      if (session) return;
      const mine = { wanted: true, open: false };
      session = mine;
      dispatch({ type: 'start', session: id });
      try {
        const permission = await engine.requestMicrophone();
        if (permission !== 'granted') return end({ type: 'microphone', permission });
        if (!mine.wanted) return end({ type: 'microphone', permission });

        await engine.listen(pair);
        if (session !== mine) return;
        mine.open = true;
        if (mine.wanted) dispatch({ type: 'listening' });
        else await close();
      } catch (error) {
        if (session !== mine) return;
        const code = codeOf(error);
        if (code === 'MIC_NOT_GRANTED') end({ type: 'microphone', permission: 'denied' });
        else refuse(code === 'MIC_BUSY' ? 'micBusy' : 'failed');
      }
    },

    async stop() {
      if (!session?.wanted) return;
      session.wanted = false;
      dispatch({ type: 'stop' });
      if (session.open) await close();
    },

    onEvent(event: Exclude<ListenEvent, { type: 'level' }>, at: number) {
      if (event.type === 'stopped') session = null;
      dispatch({ type: 'engine', event, at });
    },
  };
}
