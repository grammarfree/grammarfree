import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { applyPatch, loadSettings, updateSettings, type SettingsPatch } from '../core/storage';
import type { Settings } from '../core/types';

/**
 * Settings kept in state and in step with changes made elsewhere (the popup, an
 * in-page card, another settings tab). Writes apply to the stored value under
 * the lock in updateSettings, so they keep changes made meanwhile.
 */
export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);

  // While our own writes are queued, a reload would briefly undo the later ones
  // on screen; the last write reloads instead.
  const reload = useCallback(() => {
    void loadSettings().then((s) => !pending.current && setSettings(s));
  }, []);

  useEffect(() => {
    reload();
    const onChange = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && changes.settings) reload();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  const update = useCallback((patch: SettingsPatch) => {
    setSettings((s) => (s ? applyPatch(s, patch) : s));
    pending.current++;
    const next = queue.current.then(() => updateSettings(patch));
    queue.current = next
      .catch(() => undefined)
      .then(() => {
        if (--pending.current === 0) reload();
      });
    return next;
  }, []);

  return { settings, update };
}

/** Props that take a subtree out of the tab order and the accessibility tree. */
export const inertIf = (on: boolean): object => (on ? { inert: true } : {});

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
