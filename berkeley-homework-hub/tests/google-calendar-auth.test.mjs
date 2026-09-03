import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GOOGLE_CALENDAR_RECONNECT_CODE,
  GoogleCalendarReconnectError,
  refreshGoogleAccessToken,
} from '../lib/google-calendar-auth.ts';

const settings = { clientId: 'test-client', clientSecret: 'test-secret' };

test('a valid refresh response returns its access token', async () => {
  const request = async () => Response.json({ access_token: 'fresh-access' });
  assert.equal(await refreshGoogleAccessToken(settings, 'refresh', async () => {}, request), 'fresh-access');
});

test('invalid_grant retires the stale credential and asks the user to reconnect', async () => {
  let retired = 0;
  const request = async () => Response.json({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, { status: 400 });
  await assert.rejects(
    refreshGoogleAccessToken(settings, 'expired-refresh', async () => { retired += 1; }, request),
    error => error instanceof GoogleCalendarReconnectError
      && error.code === GOOGLE_CALENDAR_RECONNECT_CODE
      && /Reconnect Google Calendar/.test(error.message),
  );
  assert.equal(retired, 1);
});

test('temporary or configuration token failures preserve the saved credential', async () => {
  let retired = 0;
  const request = async () => Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
  await assert.rejects(
    refreshGoogleAccessToken(settings, 'still-valid-refresh', async () => { retired += 1; }, request),
    /Please try again/,
  );
  assert.equal(retired, 0);
});
