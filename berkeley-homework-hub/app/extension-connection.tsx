'use client';

import { useEffect, useState } from 'react';

type State = {
  tokens: { id: string; label: string; createdAt: string; lastUsedAt: string | null }[];
  imports: { provider: string; code: string; name: string; lastImportedAt: string }[];
};

export default function ExtensionConnection({ signedIn, signInPath, onClose }: { signedIn: boolean; signInPath: string; onClose: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [label, setLabel] = useState('Chrome on this device');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(signedIn ? 'loading' : '');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    void fetch('/api/integrations/extension', { signal: controller.signal }).then(async response => {
      const value = await response.json();
      if (!response.ok) throw new Error(value.error);
      setState(value);
    }).catch(issue => { if (!controller.signal.aborted) setError(issue.message || 'Could not load extension connections.'); })
      .finally(() => { if (!controller.signal.aborted) setBusy(''); });
    return () => controller.abort();
  }, [signedIn]);

  const create = async () => {
    setBusy('create'); setError(''); setMessage(''); setToken('');
    try {
      const response = await fetch('/api/integrations/extension', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label }) });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error);
      setToken(value.token);
      const refreshed = await fetch('/api/integrations/extension').then(item => item.json());
      setState(refreshed); setMessage('Key created. Paste it into the extension now—it will not be shown again.');
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not create an extension key.'); }
    finally { setBusy(''); }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(token); setMessage('Extension key copied.'); }
    catch { setMessage('Select the key and copy it manually.'); }
  };

  const revoke = async (id: string, name: string) => {
    if (!window.confirm(`Revoke “${name}”? That browser will no longer be able to import Gradescope assignments.`)) return;
    setBusy(id); setError('');
    try {
      const response = await fetch('/api/integrations/extension', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error);
      setState(value); setMessage('Extension connection revoked. Existing assignments were kept.');
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not revoke this connection.'); }
    finally { setBusy(''); }
  };

  return <section className="modal extension-modal" role="dialog" aria-modal="true" aria-labelledby="extension-title">
    <button className="modal-close" onClick={onClose} aria-label="Close extension setup">×</button>
    <span className="modal-icon">G</span><p className="section-kicker">GRADESCOPE COMPANION</p><h2 id="extension-title">Bring private deadlines into Courseflow.</h2>
    <p className="modal-lede">The Chrome extension reads the assignment list you already opened. Courseflow never receives your Gradescope password or login cookie.</p>
    {!signedIn ? <div className="bcourses-notice"><p>Sign in before connecting a browser.</p><a href={signInPath}>Sign in to Courseflow →</a></div> : <>
      {(error || message) && <p className={error ? 'bcourses-error' : 'bcourses-message'} role={error ? 'alert' : 'status'}>{error || message}</p>}
      <ol className="extension-steps">
        <li><strong>Install the extension.</strong><span>Download and unzip it, then open <code>chrome://extensions</code>, enable Developer mode, and choose Load unpacked.</span><a href="/courseflow-gradescope-extension.zip" download>Download extension ZIP ↓</a></li>
        <li><strong>Create a key for this browser.</strong><span>Give the device a recognizable name. Keys are stored hashed in Courseflow and can be revoked below.</span><div className="extension-create"><input value={label} onChange={event => setLabel(event.target.value)} maxLength={60} aria-label="Device name"/><button className="bcourses-secondary" disabled={!!busy || !label.trim()} onClick={() => void create()}>{busy === 'create' ? 'Creating…' : 'Create key'}</button></div></li>
        <li><strong>Paste it into the extension.</strong><span>Then open your Gradescope course’s assignment list and click the Courseflow extension.</span>{token && <div className="extension-token"><input readOnly value={token} onFocus={event => event.currentTarget.select()} aria-label="New extension key"/><button onClick={() => void copy()}>Copy</button></div>}</li>
      </ol>
      <div className="secure-note"><span>◇</span><p><strong>Least-privilege access.</strong> The extension sends course code, assignment title, exact deadline, type, and Gradescope link. It does not send grades, submissions, answers, passwords, or browser cookies.</p></div>
      <div className="extension-connections"><h3>Connected browsers</h3>{busy === 'loading' ? <p>Loading…</p> : !state?.tokens.length ? <p>No browser keys yet.</p> : state.tokens.map(item => <div key={item.id}><span><strong>{item.label}</strong><small>{item.lastUsedAt ? `Last used ${new Date(item.lastUsedAt).toLocaleString()}` : `Created ${new Date(item.createdAt).toLocaleDateString()}`}</small></span><button disabled={!!busy} onClick={() => void revoke(item.id, item.label)}>{busy === item.id ? 'Revoking…' : 'Revoke'}</button></div>)}</div>
      {!!state?.imports.length && <div className="extension-connections"><h3>Recent extension imports</h3>{state.imports.slice(0, 5).map((item, index) => <div key={`${item.provider}-${item.code}-${index}`}><span><strong>{item.code} · {item.name}</strong><small>Gradescope · {new Date(item.lastImportedAt).toLocaleString()}</small></span></div>)}</div>}
      <p className="bcourses-footnote">Automatic extension checks occur when a signed-in Gradescope course page is open. If Chrome or your computer is off, Courseflow keeps the last imported dates but cannot discover a new Gradescope change until the page is opened again.</p>
    </>}
  </section>;
}
