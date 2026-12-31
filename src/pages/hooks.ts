import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { applyPatch, changeSettings, loadSettings, updateSettings, type SettingsPatch } from '../core/storage';
import type { Settings } from '../core/types';

/**
 * Settings kept in state and in step with changes made elsewhere (the popup, an
 * in-page card, another settings tab). A change is merged into what is stored
 * then, so it keeps changes made meanwhile, and it survives this page closing at
 * once (see changeSettings).
 */
export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  /** What the page shows, known before the next render, so a second change starts from the first. */
  const shown = useRef<Settings | null>(null);
  const pending = useRef(0);
  const show = (s: Settings) => setSettings((shown.current = s));

  // While our own writes are under way, a reload would briefly undo the later ones
  // on screen; the last write reloads instead.
  const reload = useCallback(() => {
    void loadSettings().then((s) => !pending.current && show(s));
  }, []);

  useEffect(() => {
    reload();
    const onChange = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && changes.settings) reload();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  const update = useCallback(async (patch: SettingsPatch): Promise<unknown> => {
    const before = shown.current;
    if (!before) return updateSettings(patch);
    const after = applyPatch(before, patch);
    show(after);
    pending.current++;
    try {
      await changeSettings(before, after);
    } finally {
      if (--pending.current === 0) reload();
    }
  }, []);

  return { settings, update };
}

/** Props that take a subtree out of the tab order and the accessibility tree. */
export const inertIf = (on: boolean): object => (on ? { inert: true } : {});

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
