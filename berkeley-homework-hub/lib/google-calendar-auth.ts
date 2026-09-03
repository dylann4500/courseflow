type GoogleTokenSettings = { clientId: string; clientSecret: string };
type TokenResponse = { access_token?: string; error?: string };

export const GOOGLE_CALENDAR_RECONNECT_CODE = 'google_calendar_reconnect_required';

export class GoogleCalendarReconnectError extends Error {
  readonly code = GOOGLE_CALENDAR_RECONNECT_CODE;

  constructor() {
    super('Google Calendar access expired or was revoked. Reconnect Google Calendar to resume syncing.');
    this.name = 'GoogleCalendarReconnectError';
  }
}

export async function refreshGoogleAccessToken(
  settings: GoogleTokenSettings,
  refreshToken: string,
  onInvalidGrant: () => Promise<void> = async () => {},
  request: typeof fetch = fetch,
) {
  const response = await request('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: settings.clientId, client_secret: settings.clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(15_000),
  });
  const token = await response.json() as TokenResponse;
  if (!response.ok || !token.access_token) {
    if (token.error === 'invalid_grant') {
      await onInvalidGrant();
      throw new GoogleCalendarReconnectError();
    }
    throw new Error('Google access could not be refreshed. Please try again.');
  }
  return token.access_token;
}
