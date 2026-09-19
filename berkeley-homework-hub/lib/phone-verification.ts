import type { database } from './database';

type DB = ReturnType<typeof database>;
type RequestRow = {
  phoneNumber: string;
  reminderTime: string;
  requestedAt: string;
  windowStartedAt: string;
  requestCount: number;
  codeAttempts: number;
};

const RESEND_SECONDS = 60;
const REQUEST_WINDOW_HOURS = 24;
const MAX_REQUESTS_PER_WINDOW = 5;
const CODE_LIFETIME_MINUTES = 15;
const MAX_CODE_ATTEMPTS = 5;

export function normalizePhoneNumber(value: unknown) {
  const phoneNumber = typeof value === 'string' ? value.replace(/[\s().-]/g, '') : '';
  if (!/^\+[1-9]\d{7,14}$/.test(phoneNumber)) {
    throw new Error('Enter a phone number with country code, such as +15105551234.');
  }
  return phoneNumber;
}

export function normalizeVoiceReminderTime(value: unknown) {
  if (typeof value !== 'string' || !['20:00', '20:30', '21:00'].includes(value)) {
    throw new Error('Choose 8:00, 8:30, or 9:00 PM Pacific.');
  }
  return value;
}

export async function readSmallJson(request: Request, maxBytes = 1024) {
  if (!request.body) throw new Error('Send a valid request.');
  const reader = request.body.getReader();
  try {
    const chunks: Uint8Array[] = []; let size = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) throw new Error('Verification request is too large.');
      chunks.push(chunk.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } finally { await reader.cancel(); }
}

function telnyxApiKey() {
  const apiKey = process.env.TELNYX_API_KEY?.trim();
  if (!apiKey) throw new Error('Phone verification is not configured yet.');
  return apiKey;
}

async function telnyxError(response: Response) {
  const result = await response.json().catch(() => ({})) as {
    errors?: Array<{ detail?: string; title?: string }>;
    detail?: string | Array<{ msg?: string }>;
  };
  const validation = Array.isArray(result.detail)
    ? result.detail.map(item => item.msg).filter(Boolean).join('; ')
    : result.detail;
  return result.errors?.map(error => error.detail || error.title).filter(Boolean).join('; ')
    || validation || `Telnyx returned ${response.status}.`;
}

async function telnyxNumberIsVerified(phoneNumber: string, request: typeof fetch) {
  const response = await request(`https://api.telnyx.com/v2/verified_numbers/${encodeURIComponent(phoneNumber)}`, {
    headers: { authorization: `Bearer ${telnyxApiKey()}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (response.ok) return true;
  if (response.status === 404) return false;
  throw new Error(await telnyxError(response));
}

async function startTelnyxVerification(phoneNumber: string, request: typeof fetch) {
  if (await telnyxNumberIsVerified(phoneNumber, request)) return true;
  const response = await request('https://api.telnyx.com/v2/verified_numbers', {
    method: 'POST',
    headers: { authorization: `Bearer ${telnyxApiKey()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ phone_number: phoneNumber, verification_method: 'sms' }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(await telnyxError(response));
  return false;
}

async function confirmTelnyxVerification(phoneNumber: string, code: string, request: typeof fetch) {
  const response = await request(`https://api.telnyx.com/v2/verified_numbers/${encodeURIComponent(phoneNumber)}/actions/verify`, {
    method: 'POST',
    headers: { authorization: `Bearer ${telnyxApiKey()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ verification_code: code }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(await telnyxError(response));
}

export function createPhoneVerificationService(db: DB, request: typeof fetch = fetch) {
  async function ensure() {
    await db.prepare(`CREATE TABLE IF NOT EXISTS phone_verification_requests (
      user_id TEXT PRIMARY KEY,phone_number_e164 TEXT NOT NULL,reminder_time TEXT NOT NULL,
      requested_at TIMESTAMPTZ NOT NULL,window_started_at TIMESTAMPTZ NOT NULL,
      request_count INTEGER NOT NULL DEFAULT 1,code_attempts INTEGER NOT NULL DEFAULT 0
    )`).run();
  }

  async function enableVerifiedNumber(userId: string, phoneNumber: string, reminderTime: string) {
    const row = await db.prepare(`UPDATE user_profiles SET phone_number_e164=?,phone_verified_at=NOW(),
      voice_reminder_time=?,voice_reminder_enabled=TRUE,updated_at=NOW() WHERE user_id=? RETURNING user_id`)
      .bind(phoneNumber, reminderTime, userId).first<{ userId: string }>();
    if (!row) throw new Error('Sign in again to enable calls.');
    await db.prepare('DELETE FROM phone_verification_requests WHERE user_id=?').bind(userId).run();
  }

  async function start(userId: string, rawPhoneNumber: unknown, rawReminderTime: unknown, now = new Date()) {
    await ensure();
    const phoneNumber = normalizePhoneNumber(rawPhoneNumber);
    const reminderTime = normalizeVoiceReminderTime(rawReminderTime);
    const profile = await db.prepare(`SELECT COALESCE(phone_number_e164,'') AS phoneNumber,
      (phone_verified_at IS NOT NULL) AS phoneVerified FROM user_profiles WHERE user_id=?`)
      .bind(userId).first<{ phoneNumber: string; phoneVerified: boolean }>();
    if (profile?.phoneVerified && profile.phoneNumber === phoneNumber) {
      await enableVerifiedNumber(userId, phoneNumber, reminderTime);
      return { phoneNumber, reminderTime, verified: true };
    }
    const owner = await db.prepare(`SELECT user_id AS userId FROM user_profiles WHERE user_id<>?
      AND phone_number_e164=? AND phone_verified_at IS NOT NULL LIMIT 1`)
      .bind(userId, phoneNumber).first<{ userId: string }>();
    if (owner) throw new Error('This number is already verified for another Courseflow account.');
    const existing = await db.prepare(`SELECT phone_number_e164 AS phoneNumber,reminder_time AS reminderTime,
      requested_at AS requestedAt,window_started_at AS windowStartedAt,request_count AS requestCount,
      code_attempts AS codeAttempts FROM phone_verification_requests WHERE user_id=?`)
      .bind(userId).first<RequestRow>();
    if (existing) {
      const requestedAt = new Date(existing.requestedAt);
      if (now.getTime() - requestedAt.getTime() < RESEND_SECONDS * 1000) {
        throw new Error('A code was just sent. Wait one minute before requesting another.');
      }
      const windowStartedAt = new Date(existing.windowStartedAt);
      const windowActive = now.getTime() - windowStartedAt.getTime() < REQUEST_WINDOW_HOURS * 60 * 60 * 1000;
      if (windowActive && existing.requestCount >= MAX_REQUESTS_PER_WINDOW) {
        throw new Error('Too many verification codes were requested. Try again tomorrow.');
      }
      await db.prepare(`UPDATE phone_verification_requests SET phone_number_e164=?,reminder_time=?,requested_at=?,
        window_started_at=?,request_count=?,code_attempts=0 WHERE user_id=?`)
        .bind(phoneNumber, reminderTime, now.toISOString(), windowActive ? existing.windowStartedAt : now.toISOString(),
          windowActive ? existing.requestCount + 1 : 1, userId).run();
    } else {
      await db.prepare(`INSERT INTO phone_verification_requests
        (user_id,phone_number_e164,reminder_time,requested_at,window_started_at,request_count,code_attempts)
        VALUES (?,?,?,?,?,1,0)`).bind(userId, phoneNumber, reminderTime, now.toISOString(), now.toISOString()).run();
    }
    const alreadyVerified = await startTelnyxVerification(phoneNumber, request);
    if (alreadyVerified) {
      throw new Error('This number is already registered with the calling provider. Use the Courseflow account that originally verified it.');
    }
    return { phoneNumber, reminderTime, verified: false };
  }

  async function confirm(userId: string, rawPhoneNumber: unknown, rawCode: unknown, now = new Date()) {
    await ensure();
    const phoneNumber = normalizePhoneNumber(rawPhoneNumber);
    const code = typeof rawCode === 'string' ? rawCode.trim() : '';
    if (!/^\d{4,8}$/.test(code)) throw new Error('Enter the verification code from the Telnyx text message.');
    const pending = await db.prepare(`SELECT phone_number_e164 AS phoneNumber,reminder_time AS reminderTime,
      requested_at AS requestedAt,window_started_at AS windowStartedAt,request_count AS requestCount,
      code_attempts AS codeAttempts FROM phone_verification_requests WHERE user_id=?`)
      .bind(userId).first<RequestRow>();
    if (!pending || pending.phoneNumber !== phoneNumber) throw new Error('Request a new verification code for this number.');
    const owner = await db.prepare(`SELECT user_id AS userId FROM user_profiles WHERE user_id<>?
      AND phone_number_e164=? AND phone_verified_at IS NOT NULL LIMIT 1`)
      .bind(userId, phoneNumber).first<{ userId: string }>();
    if (owner) throw new Error('This number is already verified for another Courseflow account.');
    if (now.getTime() - new Date(pending.requestedAt).getTime() > CODE_LIFETIME_MINUTES * 60 * 1000) {
      throw new Error('That verification code expired. Request a new one.');
    }
    if (pending.codeAttempts >= MAX_CODE_ATTEMPTS) throw new Error('Too many incorrect attempts. Request a new code.');
    await db.prepare('UPDATE phone_verification_requests SET code_attempts=code_attempts+1 WHERE user_id=?').bind(userId).run();
    await confirmTelnyxVerification(phoneNumber, code, request);
    await enableVerifiedNumber(userId, phoneNumber, pending.reminderTime);
    return { phoneNumber, reminderTime: pending.reminderTime, verified: true, enabled: true };
  }

  return { ensure, start, confirm };
}
