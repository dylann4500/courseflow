'use client';

import { useState } from 'react';
import type { DashboardData } from '../lib/types';

export default function SyncUpdates({ data, onRead }: { data: DashboardData; onRead: (notifications: NonNullable<DashboardData['notifications']>, count: number) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const notices = data.notifications ?? [];
  const shown = expanded ? notices : notices.slice(0, 3);
  const dismiss = async () => {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/notifications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: shown.map(notice => notice.id) }) });
      if (!response.ok) throw new Error();
      const result = await response.json();
      onRead(result.notifications, result.updates);
    } catch { setError('Could not mark these updates as read. Please try again.'); }
    finally { setBusy(false); }
  };
  return <section className="sync-updates" aria-label="Sync status and course updates">
    <div className="sync-updates-heading"><div><strong aria-live="polite">{data.updates ? `${data.updates} unread course update${data.updates === 1 ? '' : 's'}` : 'Your sources, checked automatically'}</strong>
      <p>{data.syncInfo?.running ? 'Checking your sources now…' : data.syncInfo?.queued ? 'Another check is queued.' : data.syncInfo?.lastCompletedAt ? `Last check: ${new Date(data.syncInfo.lastCompletedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })} PT` : 'First automatic check is starting.'}</p></div>
      <span className="sync-cadence">{data.syncInfo?.backgroundConfigured ? 'Daily background + 15 min while open' : '15 min while open · daily setup required'}</span></div>
    {data.syncInfo?.lastError && <p className="sync-warning" role="status">{data.syncInfo.lastError}</p>}
    {!!shown.length && <><ul className="sync-notices">{shown.map(notice => <li key={notice.id} className={notice.kind.endsWith('error') ? 'notice-warning' : ''}><span className="notice-code">{notice.courseCode}</span><div><strong>{notice.title}</strong><p>{notice.message}</p><time dateTime={notice.createdAt}>{new Date(notice.createdAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} PT</time></div></li>)}</ul><div className="sync-notice-actions">{notices.length > 3 && <button onClick={() => setExpanded(!expanded)}>{expanded ? 'Show fewer' : `Show ${notices.length} updates`}</button>}<button disabled={busy} onClick={() => void dismiss()}>{busy ? 'Saving…' : 'Mark shown updates as read'}</button>{data.updates > notices.length && <small>Older unread updates appear after these are cleared.</small>}</div></>}
    {error && <p className="sync-warning" role="alert">{error}</p>}
  </section>;
}
