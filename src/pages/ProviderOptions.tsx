import { PROVIDERS } from '../core/providers';
import type { ProviderKind } from '../core/types';

/** The providers other than ChatGPT sign-in, grouped by where the text goes. */
export const PROVIDER_GROUPS: { label: string; kinds: ProviderKind[] }[] = [
  { label: 'In the cloud, with your key', kinds: ['gemini', 'openai-compatible', 'anthropic'] },
  { label: 'On this computer', kinds: ['chrome-ai', 'ollama', 'lmstudio'] },
];

/** The `<optgroup>`s for a provider `<select>`. */
export function ProviderOptions() {
  return (
    <>
      {PROVIDER_GROUPS.map((g) => (
        <optgroup label={g.label}>
          {g.kinds.map((k) => (
            <option value={k}>{PROVIDERS[k].label}</option>
          ))}
        </optgroup>
      ))}
    </>
  );
}
