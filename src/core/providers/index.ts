import { requestJson, ProviderError } from './transport';
export { ProviderError } from './transport';
import { ChatGptError } from '../chatgpt/oauth';
import { complete as completeChatGpt, DEFAULT_CHATGPT_MODEL, listChatGptModels } from '../chatgpt/inference';
import { GEMINI_DEFAULT_MODEL } from '../storage';
import type { CompleteOptions, Provider, ProviderConfig, ProviderKind } from '../types';

export interface ProviderInfo {
  label: string;
  /** One line telling the user what this costs and where their text goes. */
  blurb: string;
  baseUrl?: string;
  model?: string;
  needsKey: boolean;
  keyUrl?: string;
  /** Connected by signing in, not by a key (ChatGPT). */
  needsSignIn?: boolean;
}

export const PROVIDERS: Record<ProviderKind, ProviderInfo> = {
  chatgpt: {
    label: 'ChatGPT',
    blurb: 'Sign in with your ChatGPT account and use your plan. No API key. Your text goes from this browser to OpenAI, and the sign-in stays in this browser.',
    model: DEFAULT_CHATGPT_MODEL,
    needsKey: false,
    needsSignIn: true,
  },
  gemini: {
    label: 'Google Gemini',
    blurb: 'Free API key, no card. Google may use free-tier text to improve its products.',
    baseUrl: 'https://generativelanguage.googleapis.com',
    model: GEMINI_DEFAULT_MODEL,
    needsKey: true,
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  'chrome-ai': {
    label: 'Chrome built-in AI',
    blurb: 'Gemini Nano running on this computer. Free and private; needs a recent desktop Chrome.',
    needsKey: false,
  },
  ollama: {
    label: 'Ollama',
    blurb: 'Models on your own machine. Start Ollama with OLLAMA_ORIGINS="chrome-extension://*".',
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2',
    needsKey: false,
  },
  lmstudio: {
    label: 'LM Studio',
    blurb: 'Models on your own machine. Turn on the local server and CORS in LM Studio.',
    baseUrl: 'http://localhost:1234/v1',
    needsKey: false,
  },
  'openai-compatible': {
    label: 'OpenAI-compatible',
    blurb: 'An OpenAI API key, or OpenRouter, Groq, Together and others. This is an API key, not a ChatGPT sign-in. OpenRouter has free models.',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-5-mini',
    needsKey: true,
  },
  anthropic: {
    label: 'Anthropic',
    blurb: 'Claude models with your Anthropic API key.',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-haiku-5-5',
    needsKey: true,
    keyUrl: 'https://console.anthropic.com/settings/keys',
  },
};

export const LOOPBACK = ['localhost', '127.0.0.1'];

/**
 * Whether a request carrying the user's key may go to this provider's address:
 * the provider's usual host, this computer, or a host the user allowed in
 * Chrome. A half-typed address in settings gets nothing.
 */
export async function mayContact(c: ProviderConfig): Promise<boolean> {
  // With no address, requests resolve inside the extension and go nowhere.
  if (!c.baseUrl) return true;
  let url: URL;
  try {
    url = new URL(c.baseUrl);
  } catch {
    return false;
  }
  const usual = PROVIDERS[c.kind].baseUrl;
  if ((usual && new URL(usual).origin === url.origin) || LOOPBACK.includes(url.hostname)) return true;
  return chrome.permissions.contains({ origins: [url.origin + '/*'] });
}

/** The error for a provider address the user hasn't allowed yet. */
export function notAllowed(c: ProviderConfig): ProviderError {
  let host = c.baseUrl ?? '';
  try {
    host = new URL(host).hostname;
  } catch {}
  return new ProviderError(`grammarfree isn't allowed to reach ${host} yet. Open settings and choose Test connection.`);
}

const trim = (u: string) => u.replace(/\/+$/, '');

/** Gemini's responseSchema is an OpenAPI subset with upper-case type names. */
export function toGeminiSchema(s: any): any {
  if (Array.isArray(s)) return s.map(toGeminiSchema);
  if (!s || typeof s !== 'object') return s;
  const out: any = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === 'additionalProperties' || k === '$schema') continue;
    out[k] = k === 'type' && typeof v === 'string' ? v.toUpperCase() : toGeminiSchema(v);
  }
  return out;
}

function openaiCompatible(c: ProviderConfig): Provider {
  return {
    async complete(system, user, opts) {
      const data = await requestJson(`${trim(c.baseUrl ?? '')}/chat/completions`, {
        method: 'POST',
        signal: opts?.signal,
        headers: { 'content-type': 'application/json', ...(c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {}) },
        body: JSON.stringify({
          model: c.model,
          temperature: 0.2,
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        }),
      });
      return data.choices?.[0]?.message?.content ?? '';
    },
  };
}

function ollama(c: ProviderConfig): Provider {
  return {
    async complete(system, user, opts) {
      const data = await requestJson(`${trim(c.baseUrl ?? '')}/api/chat`, {
        method: 'POST',
        signal: opts?.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: c.model,
          stream: false,
          ...(opts?.schema ? { format: opts.schema } : {}),
          options: { temperature: 0.2 },
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        }),
      });
      return data.message?.content ?? '';
    },
  };
}

function anthropic(c: ProviderConfig): Provider {
  return {
    async complete(system, user, opts) {
      const data = await requestJson(`${trim(c.baseUrl ?? '')}/v1/messages`, {
        method: 'POST',
        signal: opts?.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': c.apiKey ?? '',
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({ model: c.model, max_tokens: 4096, temperature: 0.2, system, messages: [{ role: 'user', content: user }] }),
      });
      return (data.content ?? []).map((b: { text?: string }) => b.text ?? '').join('');
    },
  };
}

/** Gemini 1.x and 2.x, which still take sampling settings. */
export const legacyGemini = (model = '') => /^gemini-[12](\.|-)/.test(model);

function gemini(c: ProviderConfig): Provider {
  return {
    async complete(system, user, opts) {
      const data = await requestJson(`${trim(c.baseUrl ?? '')}/v1beta/models/${c.model}:generateContent`, {
        method: 'POST',
        signal: opts?.signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': c.apiKey ?? '' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: {
            // Gemini 3.5 and later ignore temperature and Google says later
            // generations will reject it, so only older models are sent one.
            ...(legacyGemini(c.model) ? { temperature: 0.2 } : {}),
            ...(opts?.schema ? { responseMimeType: 'application/json', responseSchema: toGeminiSchema(opts.schema) } : {}),
          },
        }),
      });
      return (data.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
    },
  };
}

function chatgpt(c: ProviderConfig): Provider {
  return {
    async complete(system, user, opts) {
      try {
        // The plan flow takes no response-format setting, so the schema goes in the instructions.
        const instructions = opts?.schema
          ? `${system}\n\nReply with only a JSON value that matches this JSON Schema, and nothing else:\n${JSON.stringify(opts.schema)}`
          : system;
        return await completeChatGpt(c.model, instructions, user, { signal: opts?.signal });
      } catch (e) {
        if (e instanceof ChatGptError) throw new ProviderError(e.message, e.status, e.retryAfterSec);
        throw e;
      }
    },
  };
}

function chromeAi(): Provider {
  return {
    async complete(system, user, opts) {
      const LM = (globalThis as any).LanguageModel;
      if (!LM) throw new ProviderError('Chrome built-in AI is not available in this browser. Choose another provider in settings.');
      // Chrome warns on every call that doesn't name its languages.
      const languages = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
      if ((await LM.availability(languages)) === 'unavailable') throw new ProviderError('Chrome built-in AI is unavailable on this device.');
      const session = await LM.create({ ...languages, initialPrompts: [{ role: 'system', content: system }], signal: opts?.signal });
      try {
        return await session.prompt(user, { signal: opts?.signal, ...(opts?.schema ? { responseConstraint: opts.schema } : {}) });
      } finally {
        session.destroy?.();
      }
    },
  };
}

export function createProvider(c: ProviderConfig): Provider {
  switch (c.kind) {
    case 'chatgpt': return chatgpt(c);
    case 'chrome-ai': return chromeAi();
    case 'ollama': return reaching(c, ollama(c));
    case 'lmstudio':
    case 'openai-compatible': return reaching(c, openaiCompatible(c));
    case 'anthropic': return reaching(c, anthropic(c));
    case 'gemini': return reaching(c, gemini(c));
  }
}

/** fetch reports an unreachable server as "Failed to fetch"; people see which provider it was instead. */
function reaching(c: ProviderConfig, p: Provider): Provider {
  return {
    async complete(system, user, opts) {
      try {
        return await p.complete(system, user, opts);
      } catch (e) {
        if (e instanceof TypeError && /fetch|network/i.test(e.message)) {
          throw new ProviderError(`grammarfree couldn't reach ${PROVIDERS[c.kind].label}.`);
        }
        throw e;
      }
    },
  };
}

/** Models the user can pick from, straight from the provider. */
export async function listModels(c: ProviderConfig): Promise<string[]> {
  const base = trim(c.baseUrl ?? '');
  switch (c.kind) {
    case 'chatgpt':
      try {
        return await listChatGptModels();
      } catch (e) {
        throw e instanceof ChatGptError ? new ProviderError(e.message, e.status, e.retryAfterSec) : e;
      }
    case 'chrome-ai':
      return [];
    case 'gemini': {
      const data = await requestJson(`${base}/v1beta/models?pageSize=200`, { headers: { 'x-goog-api-key': c.apiKey ?? '' } });
      return (data.models ?? [])
        .filter((m: any) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
        .map((m: any) => String(m.name).replace(/^models\//, ''));
    }
    case 'ollama': {
      const data = await requestJson(`${base}/api/tags`);
      return (data.models ?? []).map((m: any) => m.name);
    }
    case 'anthropic': {
      const data = await requestJson(`${base}/v1/models`, {
        headers: { 'x-api-key': c.apiKey ?? '', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      });
      return (data.data ?? []).map((m: any) => m.id);
    }
    case 'lmstudio':
    case 'openai-compatible': {
      const data = await requestJson(`${base}/models`, { headers: c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {} });
      return (data.data ?? []).map((m: any) => m.id).sort();
    }
  }
}
