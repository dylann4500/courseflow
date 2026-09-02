const DEFAULT_SITE = 'https://berkeley-homework-hub.vercel.app';

function normalizeSite(value) {
  const url = new URL(value || DEFAULT_SITE);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost')) throw new Error('Use the HTTPS Courseflow URL.');
  url.pathname = ''; url.search = ''; url.hash = '';
  return url.toString().replace(/\/$/, '');
}

async function settings() {
  const saved = await chrome.storage.local.get(['siteUrl', 'token', 'autoSync']);
  return { siteUrl: normalizeSite(saved.siteUrl || DEFAULT_SITE), token: saved.token || '', autoSync: saved.autoSync !== false };
}

async function call(path, options = {}) {
  const config = await settings();
  if (!config.token) throw new Error('Paste a Courseflow extension key first.');
  const response = await fetch(`${config.siteUrl}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${config.token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Courseflow returned ${response.status}.`);
  return result;
}

async function importPayload(payload, automatic = false) {
  const config = await settings();
  if (automatic && !config.autoSync) return { skipped: true };
  const fingerprint = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
  const key = `last_${payload.provider}_${payload.course.externalId}`;
  const hash = [...new Uint8Array(fingerprint)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  if (automatic && (await chrome.storage.local.get(key))[key] === hash) return { skipped: true };
  const result = await call('/api/integrations/extension/import', { method: 'POST', body: JSON.stringify(payload) });
  await chrome.storage.local.set({ [key]: hash, lastSync: { at: new Date().toISOString(), courseCode: payload.course.code, imported: result.imported, googleSync: result.googleSync } });
  return result;
}

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  (async () => {
    if (message?.type === 'SAVE_CONNECTION') {
      await chrome.storage.local.set({ siteUrl: normalizeSite(message.siteUrl), token: message.token, autoSync: message.autoSync !== false });
      return call('/api/integrations/extension/import');
    }
    if (message?.type === 'GET_STATE') return { ...(await settings()), ...(await chrome.storage.local.get(['lastSync'])) };
    if (message?.type === 'SET_AUTO_SYNC') { await chrome.storage.local.set({ autoSync: !!message.value }); return { ok: true }; }
    if (message?.type === 'DISCONNECT') { await chrome.storage.local.remove(['token', 'lastSync']); return { ok: true }; }
    if (message?.type === 'IMPORT_COURSE') return importPayload(message.payload, false);
    if (message?.type === 'PAGE_SCAN_READY') return importPayload(message.payload, true);
    throw new Error('Unknown extension request.');
  })().then(value => respond({ ok: true, value })).catch(error => respond({ ok: false, error: error instanceof Error ? error.message : 'Courseflow request failed.' }));
  return true;
});
