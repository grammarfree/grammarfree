import { useEffect, useState } from 'preact/hooks';
import { clearReports, eraseAll, loadReports } from '../../src/core/storage';
import type { FalsePositive } from '../../src/core/types';
import { datedName, download } from '../../src/pages/files';
import { Button, CATEGORY_LABEL } from '../../src/ui/components';

const SHOWN = 5;

/** Suggestions the user marked wrong, kept in this browser only so they can send them on if they want. */
function Reports() {
  const [reports, setReports] = useState<FalsePositive[] | null>(null);
  useEffect(() => {
    void loadReports().then(setReports);
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && 'reports' in changes) void loadReports().then(setReports);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  if (!reports) return null;
  const recent = reports.slice(-SHOWN).reverse();

  return (
    <div class="group">
      <h3>Suggestions you reported</h3>
      <p class="desc">
        “Report as wrong” in a card's menu saves the suggestion here, in this browser only. Nothing is sent. Export the list to share it in a bug report.
      </p>
      {reports.length === 0 ? (
        <p class="desc empty">No reports yet.</p>
      ) : (
        <>
          <ul class="report-list" aria-label="Latest reports">
            {recent.map((r) => (
              <li>
                <span class="report-change"><s>{r.original}</s>{r.replacement ? <> → {r.replacement}</> : ' (remove)'}</span>
                <span class="desc">{CATEGORY_LABEL[r.category]}: {r.title}, on {r.host || 'a page'}</span>
              </li>
            ))}
          </ul>
          <div class="file-actions">
            <span class="desc">{reports.length} {reports.length === 1 ? 'report' : 'reports'}</span>
            <Button variant="ghost" size="sm" onClick={() => download(datedName('grammarfree-reports', 'json'), JSON.stringify(reports, null, 2))}>
              Export reports
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void clearReports().then(() => setReports([]))}>Clear reports</Button>
          </div>
        </>
      )}
    </div>
  );
}

export function Privacy() {
  const erase = async () => {
    if (!confirm('Erase all grammarfree data? This removes your settings, API keys, ChatGPT sign-in, styles, dictionary, stats, dismissed words and suggestions, and reports from this browser.')) return;
    await eraseAll();
    location.reload();
  };
  return (
    <>
      <div class="prose">
        <p>Your settings and API keys stay in this browser's extension storage. They aren't synced or uploaded anywhere.</p>
        <p>Only the text of the field you're editing is sent, and only after you pause typing. It goes to the provider you chose and, if that request fails, to backups you added.</p>
        <p>Google may use text sent on Gemini's free tier to improve its products. For private writing, use a paid key or a local model.</p>
      </div>
      <Button variant="quiet" onClick={erase}>Erase all grammarfree data</Button>
      <Reports />
    </>
  );
}
