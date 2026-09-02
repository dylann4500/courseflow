const $ = id => document.getElementById(id);
let scanned = null;

function send(message) {
  return chrome.runtime.sendMessage(message).then(result => {
    if (!result?.ok) throw new Error(result?.error || 'The extension could not finish that request.');
    return result.value;
  });
}

function message(text, error = false) {
  $('status').textContent = text;
  $('status').className = error ? 'error' : '';
}

function due(value) {
  return new Date(value).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PT';
}

function renderScan(result) {
  const state = $('scan-state');
  if (!result || result.error) {
    state.hidden = false; state.className = 'notice error'; state.textContent = result?.error || 'Gradescope did not respond. Refresh the course page and try again.';
    $('preview').hidden = true; return;
  }
  scanned = result;
  state.hidden = true; $('preview').hidden = false;
  $('course-code').value = result.course.code;
  $('course-name').value = result.course.name;
  $('assignment-count').textContent = `${result.assignments.length} dated assignment${result.assignments.length === 1 ? '' : 's'} found`;
  $('skipped-count').textContent = result.page?.skipped ? `${result.page.skipped} undated/unreadable skipped` : result.page?.candidates ? 'Exact deadlines' : 'No assignment rows recognized';
  const list = $('assignments'); list.replaceChildren();
  result.assignments.slice(0, 12).forEach(item => {
    const row = document.createElement('li'); const title = document.createElement('strong'); const date = document.createElement('span');
    title.textContent = item.title; date.textContent = due(item.dueAt); row.append(title, date); list.append(row);
  });
  if (result.assignments.length > 12) { const row = document.createElement('li'); row.textContent = `and ${result.assignments.length - 12} more…`; list.append(row); }
  $('sync').disabled = !result.assignments.length;
  if (!result.assignments.length) {
    state.hidden = false; state.className = 'notice error';
    state.textContent = result.page?.candidates
      ? `Found ${result.page.candidates} assignment row${result.page.candidates === 1 ? '' : 's'}, but no exact due date could be read. Refresh Gradescope after reloading the extension.`
      : 'No assignment rows were recognized on this page. Refresh Gradescope after reloading the extension.';
  }
}

async function scanTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https:\/\/(?:www\.)?gradescope\.com\/courses\//.test(tab.url || '')) return renderScan({ error: 'Open a Gradescope course assignments page first.' });
  try { renderScan(await chrome.tabs.sendMessage(tab.id, { type: 'SCAN_COURSE' })); }
  catch { renderScan({ error: 'Refresh this Gradescope page once after installing the extension, then reopen Courseflow.' }); }
}

async function initialize() {
  const state = await send({ type: 'GET_STATE' });
  $('site').value = state.siteUrl;
  $('auto-sync').checked = state.autoSync;
  const connected = !!state.token;
  $('connection').hidden = connected; $('import').hidden = !connected;
  if (state.lastSync) $('last-sync').textContent = `${state.lastSync.courseCode}: ${state.lastSync.imported} imported · ${new Date(state.lastSync.at).toLocaleString()}`;
  if (connected) await scanTab();
}

$('connect').addEventListener('click', async () => {
  const button = $('connect'); button.disabled = true; message('');
  try {
    const site = new URL($('site').value.trim());
    const origin = `${site.origin}/*`;
    if (!await chrome.permissions.request({ origins: [origin] })) throw new Error('Allow access to your Courseflow site to connect.');
    await send({ type: 'SAVE_CONNECTION', siteUrl: site.origin, token: $('token').value.trim(), autoSync: true });
    message('Browser connected.'); await initialize();
  } catch (error) { message(error.message, true); }
  finally { button.disabled = false; }
});

$('sync').addEventListener('click', async () => {
  if (!scanned) return;
  const code = $('course-code').value.trim().toUpperCase();
  const name = $('course-name').value.trim();
  if (!code || !name) return message('Check the course code and name first.', true);
  const button = $('sync'); button.disabled = true; button.textContent = 'Sending and updating calendar…'; message('');
  try {
    const result = await send({ type: 'IMPORT_COURSE', payload: { ...scanned, course: { ...scanned.course, code, name }, page: undefined } });
    const calendar = result.googleSync === 'synced' ? ' Google Calendar updated.' : result.googleSync === 'failed' ? ' Saved, but Google Calendar needs a manual retry.' : ' Connect Google Calendar in Courseflow to add these deadlines there.';
    message(`${result.imported} assignment${result.imported === 1 ? '' : 's'} imported.${calendar}`); await initialize();
  } catch (error) { message(error.message, true); }
  finally { button.disabled = false; button.textContent = 'Send to Courseflow'; }
});

$('auto-sync').addEventListener('change', () => void send({ type: 'SET_AUTO_SYNC', value: $('auto-sync').checked }));
$('disconnect').addEventListener('click', async () => { await send({ type: 'DISCONNECT' }); $('token').value = ''; message('This browser forgot its key. Revoke the key in Courseflow too if the device was lost.'); await initialize(); });
$('open-courseflow').addEventListener('click', () => chrome.tabs.create({ url: `${$('site').value.replace(/\/$/, '')}/?panel=extension` }));
initialize().catch(error => message(error.message, true));
