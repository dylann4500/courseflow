type Env = Record<string, string | undefined>;

export function missingGoogleConfiguration(intent: 'signin' | 'calendar', env: Env = process.env) {
  const keys = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SESSION_SECRET', 'DATABASE_URL'];
  if (intent === 'calendar') keys.push('GOOGLE_TOKEN_ENCRYPTION_KEY');
  return keys.filter(key => !env[key]?.trim());
}

export function googleIdentityCredentials(env: Env = process.env) {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}
