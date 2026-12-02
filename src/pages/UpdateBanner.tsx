import { useEffect, useState } from 'preact/hooks';
import { send } from '../core/storage';
import type { UpdateInfo, UpdateStatus } from '../core/updates';
import { Button } from '../ui/components';

/**
 * Quiet update notice for manual GitHub Release installs.
 * Renders nothing for Chrome Web Store installs or when already up to date.
 */
export function UpdateBanner({ compact = false }: { compact?: boolean }) {
  const [update, setUpdate] = useState<UpdateInfo | null>(null);

  useEffect(() => {
    void send({ type: 'update-status' }).then((r) => {
      if (r.ok) setUpdate(r.data.update);
    });
  }, []);

  if (!update) return null;

  const open = () => {
    void chrome.tabs.create({ url: update.url });
    if (compact) window.close();
  };

  const dismiss = () => {
    const version = update.version;
    setUpdate(null);
    void send({ type: 'dismiss-update', version });
  };

  return (
    <div class={`update-banner${compact ? ' is-compact' : ''}`} role="status" aria-live="polite">
      <div class="update-copy">
        <p class="update-title">grammarfree v{update.version} is available</p>
        {!compact && <p class="desc">Download the latest zip from GitHub Releases and reload grammarfree in chrome://extensions.</p>}
      </div>
      <div class="update-actions">
        <Button size="sm" variant="primary" onClick={open}>Download</Button>
        <Button size="sm" variant="ghost" onClick={dismiss}>Dismiss</Button>
      </div>
    </div>
  );
}

/** Small version & manual check row for the Settings sidebar or data section. */
export function VersionStatus() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    void send({ type: 'update-status' }).then((r) => {
      if (r.ok) setStatus(r.data);
    });
  }, []);

  const check = async () => {
    setChecking(true);
    setChecked(false);
    const r = await send({ type: 'check-update' });
    setChecking(false);
    if (r.ok) {
      setStatus(r.data);
      setChecked(true);
    }
  };

  if (!status) return null;

  return (
    <div class="version-box">
      <p class="note">grammarfree v{status.current}</p>
      {status.storeManaged ? (
        <p class="note">Updates through the Chrome Web Store.</p>
      ) : status.update ? (
        <p class="note">
          <a href={status.update.url} target="_blank" rel="noreferrer">Download v{status.update.version}</a>
        </p>
      ) : (
        <p class="note">
          {checked ? 'Up to date. ' : null}
          <button type="button" class="link" disabled={checking} onClick={check}>
            {checking ? 'Checking…' : 'Check for updates'}
          </button>
        </p>
      )}
    </div>
  );
}
