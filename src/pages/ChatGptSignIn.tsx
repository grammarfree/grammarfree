import { useEffect, useState } from 'preact/hooks';
import { NOT_REVOKED, PLAN_NOT_APPROVED, SIGN_IN_HELP, SIGN_IN_LABEL, SIGN_IN_PRIVACY } from '../core/chatgpt/copy';
import { useChatGpt } from '../core/chatgpt/settings';
import type { ChatGptStatus } from '../core/chatgpt/store';
import { send, type SettingsPatch } from '../core/storage';
import type { Settings } from '../core/types';
import { Button } from '../ui/components';

/**
 * "Continue with ChatGPT": the real OAuth sign-in, run by the background worker.
 * This component only starts it and shows who is signed in; no token ever
 * reaches a page.
 */
export function ChatGptSignIn(props: {
  settings: Settings;
  update: (p: SettingsPatch) => Promise<unknown> | void;
  /** Called once a sign-in finishes with the plan usable, so the page can run its connection test. */
  onConnected: () => void;
}) {
  const { settings } = props;
  const [status, setStatus] = useState<ChatGptStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const using = settings.provider.kind === 'chatgpt' && !!settings.provider.account;

  // The worker decides who is signed in; ask again whenever the provider changes.
  useEffect(() => {
    let stale = false;
    void send({ type: 'chatgpt-status' }).then((r) => !stale && r.ok && setStatus(r.data));
    return () => { stale = true; };
  }, [settings.provider]);

  const signIn = async () => {
    setBusy(true);
    setError('');
    setNote('');
    const res = await send({ type: 'chatgpt-sign-in' });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setStatus(res.data);
    if (res.data.planEnabled) props.onConnected();
  };

  const signOut = async () => {
    setBusy(true);
    setError('');
    const res = await send({ type: 'chatgpt-sign-out' });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setStatus({ signedIn: false, planEnabled: false });
    setNote(res.data.revoked ? '' : NOT_REVOKED);
  };

  const use = async () => {
    await props.update((s) => useChatGpt(s, status?.email));
    props.onConnected();
  };

  const who = status?.email ? ` as ${status.email}` : '';
  const ready = !!status?.signedIn && status.planEnabled;
  return (
    <div class="chatgpt-signin">
      {ready && using && (
        <>
          <p class="chatgpt-who" role="status">Signed in{who}. Using your ChatGPT plan.</p>
          <div class="chatgpt-actions">
            <Button variant="quiet" disabled={busy} onClick={() => void signOut()}>{busy ? 'Signing out…' : 'Sign out'}</Button>
          </div>
        </>
      )}
      {ready && !using && (
        <>
          <p class="chatgpt-who">Signed in{who}.</p>
          <div class="chatgpt-actions">
            <Button variant="primary" disabled={busy} onClick={() => void use()}>Use your ChatGPT plan</Button>
            <Button variant="ghost" disabled={busy} onClick={() => void signOut()}>Sign out</Button>
          </div>
        </>
      )}
      {!ready && (
        <>
          {status?.signedIn && <p class="chatgpt-who">{PLAN_NOT_APPROVED}</p>}
          <div class="chatgpt-actions">
            <Button variant="primary" size="lg" disabled={busy} onClick={() => void signIn()}>
              {busy ? 'Waiting for ChatGPT…' : SIGN_IN_LABEL}
            </Button>
            {status?.signedIn && !busy && <Button variant="ghost" onClick={() => void signOut()}>Sign out</Button>}
          </div>
          <p class="desc">{busy ? 'Finish signing in on the ChatGPT tab that opened. Closing that tab cancels.' : SIGN_IN_HELP}</p>
          {!busy && <p class="desc">{SIGN_IN_PRIVACY}</p>}
        </>
      )}
      <div aria-live="polite">
        {error && <p class="error">{error}</p>}
        {note && <p class="desc">{note}</p>}
      </div>
    </div>
  );
}
