import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { applyPatch, changeSettings, loadSettings, updateSettings, warmLocks, type SettingsPatch } from '../core/storage';
import type { Settings } from '../core/types';

/**
 * Settings kept in state and in step with changes made elsewhere (the popup, an
 * in-page card, another settings tab). A change applies to the stored value, so it
 * keeps changes made meanwhile, and it survives this page closing at once (see
 * changeSettings).
 *
 * Each erase gives a new `update`, and the one before it saves nothing more and answers false. A part of
 * a page that holds unsaved input takes `settings.erased` as its key, so an erase starts it afresh, and
 * whatever the old one still had to save (a draft, a timer, an Undo) goes through its old `update`.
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
    void warmLocks().then(reload);
    const onChange = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && changes.settings) reload();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  const erased = settings?.erased;
  const update = useCallback(async (patch: SettingsPatch): Promise<unknown> => {
    const before = shown.current;
    if (!before) return updateSettings(patch);
    if (before.erased !== erased) return false;
    show(applyPatch(before, patch));
    pending.current++;
    try {
      await changeSettings(before, patch);
    } finally {
      if (--pending.current === 0) reload();
    }
  }, [erased]);

  return { settings, update };
}

/** Props that take a subtree out of the tab order and the accessibility tree. */
export const inertIf = (on: boolean): object => (on ? { inert: true } : {});

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
