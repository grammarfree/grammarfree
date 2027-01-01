import { ChatGptError, RESOURCE } from './oauth';
import { getAccessToken, type SessionDeps } from './session';
import { loadState } from './store';

/*
  Inference on the user's ChatGPT plan: the Responses API with the OAuth access
  token as the bearer. The flow requires store:false and stream:true, rejects
  system-role messages (the system prompt goes in `instructions`) and rejects
  sampling settings, so none are sent.
  https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference
*/

export const DEFAULT_CHATGPT_MODEL = 'gpt-6.1-sol';

/** Maps a failed response to the error the user sees. Bodies are sometimes `{detail}` rather than an error object. */
export function responseError(status: number, body: unknown, retryAfter?: string | null): ChatGptError {
  const b = (body && typeof body === 'object' ? body : {}) as { error?: { code?: string; message?: string; param?: string }; detail?: unknown };
  const code = b.error?.code ?? '';
  const retry = Number(retryAfter) || undefined;
  switch (code) {
    case 'subscription_sharing_user_not_eligible':
      return new ChatGptError('not-eligible', "Your ChatGPT plan can't be used here. Plan usage isn't available for this account or workspace. Use an API key under Other ways to connect.", status);
    case 'subscription_sharing_usage_limit_exceeded':
      return new ChatGptError('usage-limit', 'Your ChatGPT plan has reached its usage limit. Manage usage in ChatGPT settings, or wait and try again.', status, retry ?? 300);
    case 'subscription_sharing_usage_unavailable':
    case 'subscription_sharing_user_unavailable':
      return new ChatGptError('unavailable', "ChatGPT couldn't check plan availability right now. Try again soon.", status);
    case 'subscription_sharing_unsupported_capability':
      return new ChatGptError('unsupported', `ChatGPT plan usage doesn't support part of this request${b.error?.param ? ` (${b.error.param})` : ''}.`, status);
    case 'subscription_sharing_route_not_supported':
    case 'chatpass_v2_scope_not_authorized':
    case 'chatpass_v2_invalid_authorization_context':
      return new ChatGptError('failed', 'OpenAI rejected this app’s ChatGPT plan access. Continue with ChatGPT again; if it keeps failing, use an API key.', status);
    case 'subscription_sharing_invalid_user':
      return new ChatGptError('rejected', 'ChatGPT did not accept the signed-in account. Sign in again.', status);
  }
  if (status === 401) return new ChatGptError('rejected', 'ChatGPT did not accept the sign-in. Sign in again in grammarfree settings.', status);
  if (status === 403) return new ChatGptError('failed', "ChatGPT plan usage isn't permitted here (for example in this region).", status);
  if (status === 429) return new ChatGptError('usage-limit', 'ChatGPT is rate limiting requests. Checking resumes soon.', status, retry ?? 30);
  if (status === 503) return new ChatGptError('unavailable', 'ChatGPT plan usage is unavailable right now. Try again soon.', status);
  return new ChatGptError('failed', `ChatGPT returned ${status}${typeof b.error?.message === 'string' ? `: ${b.error.message.slice(0, 200)}` : ''}.`, status);
}

async function failure(res: Response): Promise<ChatGptError> {
  const text = await res.text().catch(() => '');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = { detail: text.slice(0, 200) };
  }
  return responseError(res.status, body, res.headers.get('retry-after'));
}

/** Server-sent events: the parsed `data:` JSON of each event, as they arrive. */
async function* events(res: Response): AsyncGenerator<any> {
  const reader = res.body?.getReader();
  if (!reader) throw new ChatGptError('failed', 'ChatGPT sent no response body.');
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let at: number;
    while ((at = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const block = buffer.slice(0, at);
      buffer = buffer.slice(at).replace(/^\r?\n\r?\n/, '');
      const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
      if (!data || data === '[DONE]') continue;
      try {
        yield JSON.parse(data);
      } catch {
        /* ignore a malformed event */
      }
    }
    if (done) return;
  }
}

/** Collects the streamed text. Only `response.completed` counts as success. */
export async function readResponse(res: Response): Promise<string> {
  let text = '';
  let completed = false;
  for await (const ev of events(res)) {
    switch (ev?.type) {
      case 'response.output_text.delta':
        if (typeof ev.delta === 'string') text += ev.delta;
        break;
      case 'response.completed':
        completed = true;
        break;
      case 'response.failed':
        throw responseError(res.status === 200 ? statusForCode(ev.response?.error?.code) : res.status, { error: ev.response?.error });
      case 'response.incomplete':
        throw new ChatGptError('failed', 'ChatGPT stopped before finishing the reply. Try again.');
      case 'error':
        throw responseError(statusForCode(ev.code ?? ev.error?.code), { error: ev.error ?? ev });
    }
  }
  if (!completed) throw new ChatGptError('failed', 'The ChatGPT reply ended early. Try again.');
  return text;
}

const statusForCode = (code?: string) => (code === 'subscription_sharing_usage_limit_exceeded' ? 429 : code === 'subscription_sharing_user_not_eligible' ? 403 : 500);

export async function complete(
  model: string | undefined,
  system: string,
  user: string,
  /** `confirm` throws if the request may no longer go out. Renewing the sign-in first can take seconds. */
  opts: { signal?: AbortSignal; confirm?: () => Promise<void> } = {},
  deps: SessionDeps = {},
): Promise<string> {
  const f = deps.fetch ?? fetch;
  opts.signal?.throwIfAborted();
  // Not cancelled with the request: the refresh token rotates, so a refresh cut short
  // could end the sign-in. It has its own time limit.
  const token = await getAccessToken(deps);
  await opts.confirm?.();
  opts.signal?.throwIfAborted();
  let res: Response;
  try {
    res = await f(`${RESOURCE}/responses`, {
      method: 'POST',
      signal: opts.signal,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: model || DEFAULT_CHATGPT_MODEL,
        instructions: system,
        input: [{ role: 'user', content: user }],
        store: false,
        stream: true,
      }),
    });
  } catch (e) {
    opts.signal?.throwIfAborted();
    throw new ChatGptError('network', "grammarfree couldn't reach ChatGPT.");
  }
  if (!res.ok) throw await failure(res);
  return readResponse(res);
}

/** Models this account can use (`visibility: "list"`), as slugs. */
export async function listChatGptModels(deps: SessionDeps = {}): Promise<string[]> {
  const f = deps.fetch ?? fetch;
  const deadline = AbortSignal.timeout(15_000);
  const signal = deps.signal ? AbortSignal.any([deadline, deps.signal]) : deadline;
  const token = await getAccessToken({ ...deps, signal });
  // Renewing the sign-in can take seconds. Signed out or erased since: the token goes nowhere.
  if (!(await loadState(deps.kv)).tokens) throw new ChatGptError('not-signed-in', 'Sign in with ChatGPT in grammarfree settings.');
  signal.throwIfAborted();
  const res = await f(`${RESOURCE}/models`, { signal, headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw await failure(res);
  const data = (await res.json()) as { models?: { slug?: string; visibility?: string }[] };
  return (data.models ?? []).filter((m) => m.visibility === 'list' && typeof m.slug === 'string').map((m) => m.slug!);
}

/** The model to use after sign-in: the current one if the account has it, else the default, else the first listed. */
export function pickModel(available: string[], current?: string): string {
  if (!available.length) return current || DEFAULT_CHATGPT_MODEL;
  if (current && available.includes(current)) return current;
  return available.includes(DEFAULT_CHATGPT_MODEL) ? DEFAULT_CHATGPT_MODEL : available[0]!;
}
