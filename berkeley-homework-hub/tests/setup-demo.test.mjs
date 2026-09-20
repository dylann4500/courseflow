import test from 'node:test';
import assert from 'node:assert/strict';
import { createSetupDemo } from '../lib/setup-demo.ts';

const offline = async () => { throw new Error('The setup demo must not reach the network.'); };
const call = async (fetcher, method, path, body) => {
  const response = await fetcher(path, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json() };
};

test('the setup demo runs every step in memory without touching the network', async () => {
  const fetcher = createSetupDemo({ name: 'Oski', email: 'oski@berkeley.edu' }, offline, 'http://localhost', 0);
  const added = await call(fetcher, 'POST', '/api/courses', { catalogId: 'cs61a' });
  assert.equal(added.body.courses[0].code, 'CS 61A');
  assert.equal(added.body.assignments.length, 3);
  assert.equal((await call(fetcher, 'POST', '/api/courses', { catalogId: 'cs61a' })).status, 400);

  assert.equal((await call(fetcher, 'GET', '/api/integrations/bcourses')).body.connected, false);
  const preview = await call(fetcher, 'POST', '/api/integrations/bcourses', { action: 'preview', feedUrl: 'https://bcourses.berkeley.edu/feeds/calendars/user_demo.ics' });
  const saved = await call(fetcher, 'POST', '/api/integrations/bcourses', { action: 'save', courseKeys: [preview.body.courses[0].key] });
  assert.equal(saved.body.state.connected, true);
  assert.deepEqual(saved.body.data.courses.map(course => course.code), ['CS 61A', 'SOCIOL 1']);
  assert.match((await call(fetcher, 'POST', '/api/course-requests', { code: 'hist 7a' })).body.message, /^Demo: .*HIST 7A/);

  assert.equal((await call(fetcher, 'POST', '/api/settings', { dailyReminderEnabled: false })).body.dailyReminderEnabled, false);
  // The demo applies production's calling rules, so the preview never promises an unsupported number.
  assert.match((await call(fetcher, 'POST', '/api/settings/phone-verification/start', { phoneNumber: '+18765550101', reminderTime: '20:30' })).body.error, /US and Canadian/);
  const started = await call(fetcher, 'POST', '/api/settings/phone-verification/start', { phoneNumber: '+1 (510) 555-0101', reminderTime: '21:00' });
  assert.match(started.body.message, /no text was sent/);
  const confirmed = await call(fetcher, 'POST', '/api/settings/phone-verification/confirm', { phoneNumber: '+15105550101', code: '123456' });
  assert.equal(confirmed.body.enabled, true);
  assert.equal(confirmed.body.reminderTime, '21:00');
  assert.ok((await call(fetcher, 'POST', '/api/onboarding', { name: 'Oski', step: 3, complete: true })).body.completedAt);
});

test('the setup demo passes page navigation and other origins through untouched', async () => {
  const seen = [];
  const fetcher = createSetupDemo({ name: 'Oski', email: 'oski@berkeley.edu' }, async input => { seen.push(String(input)); return new Response('ok'); }, 'http://localhost', 0);
  await fetcher('/?_rsc=abc');
  await fetcher('https://api.example.com/api/courses', { method: 'POST' });
  assert.deepEqual(seen, ['/?_rsc=abc', 'https://api.example.com/api/courses']);
});
