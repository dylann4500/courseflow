import type { database } from './database';
export type OnboardingProfile = {
  name: string; step: number; completedAt: string | null; dailyReminderEnabled: boolean;
  voiceReminderEnabled: boolean; phoneNumber: string; voiceReminderTime: string; phoneVerified: boolean;
  reminderAnnouncementDismissed: boolean;
};
type Identity = { userId: string; fullName: string | null; email: string };
type DB = ReturnType<typeof database>;
const schemas = new WeakMap<DB, Promise<void>>();

export function validateDisplayName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 60 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('Use a name of 1–60 characters.');
  }
  return value.trim();
}

export function validateOnboardingUpdate(value: unknown): { name: string; step: number; complete: boolean } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Enter your name and choose a setup step.');
  const item = value as Record<string, unknown>;
  const name = validateDisplayName(item.name);
  if (!Number.isInteger(item.step) || Number(item.step) < 0 || Number(item.step) > 3 || typeof item.complete !== 'boolean') throw new Error('Use a name of 1–60 characters and a valid setup step.');
  return { name, step: Number(item.step), complete: item.complete };
}
export function createOnboardingStore(db: DB) {
  async function ensure() {
    if (!schemas.has(db)) schemas.set(db, db.prepare(`CREATE TABLE IF NOT EXISTS user_profiles (
      user_id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT,daily_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,onboarding_step INTEGER NOT NULL DEFAULT 0,
      voice_reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE,phone_number_e164 TEXT,voice_reminder_time TEXT NOT NULL DEFAULT '20:30',
      phone_verified_at TIMESTAMPTZ,
      reminder_announcement_dismissed_at TIMESTAMPTZ,
      onboarding_completed_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`).run().then(async () => {
      await db.prepare('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS email TEXT').run();
      await db.prepare('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS daily_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE').run();
      await db.prepare('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS voice_reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE').run();
      await db.prepare('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS phone_number_e164 TEXT').run();
      await db.prepare("ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS voice_reminder_time TEXT NOT NULL DEFAULT '20:30'").run();
      await db.prepare('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ').run();
      await db.prepare('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS reminder_announcement_dismissed_at TIMESTAMPTZ').run();
      // One-time grandfathering of beta numbers enabled before SMS verification
      // shipped (2026-09-18 23:39 PT). Rows changed since then must verify by SMS.
      await db.prepare(`UPDATE user_profiles SET phone_verified_at=NOW() WHERE phone_verified_at IS NULL
        AND voice_reminder_enabled=TRUE AND phone_number_e164 IS NOT NULL AND phone_number_e164<>''
        AND updated_at < '2026-09-19T06:40:00Z'`).run();
    }).then(() => undefined).catch(error => { schemas.delete(db); throw error; }));
    await schemas.get(db);
  }
  async function get(userId: string) {
    await ensure();
    return db.prepare(`SELECT name,onboarding_step AS step,onboarding_completed_at AS completedAt,
      daily_reminder_enabled AS dailyReminderEnabled,voice_reminder_enabled AS voiceReminderEnabled,
      COALESCE(phone_number_e164,'') AS phoneNumber,voice_reminder_time AS voiceReminderTime,
      (phone_verified_at IS NOT NULL) AS phoneVerified,
      (reminder_announcement_dismissed_at IS NOT NULL) AS reminderAnnouncementDismissed
      FROM user_profiles WHERE user_id=?`).bind(userId).first<OnboardingProfile>();
  }
  async function getOrCreate(identity: Identity, legacyAccount = false) {
    await ensure();
    const name = (identity.fullName || identity.email.split('@')[0] || 'Bear').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 60).trim() || 'Bear';
    await db.prepare(`INSERT INTO user_profiles (user_id,name,email,onboarding_step,onboarding_completed_at)
      VALUES (?,?,?,?,CASE WHEN ? THEN NOW() ELSE NULL END)
      ON CONFLICT (user_id) DO UPDATE SET email=EXCLUDED.email,updated_at=CASE
        WHEN user_profiles.email IS DISTINCT FROM EXCLUDED.email THEN NOW() ELSE user_profiles.updated_at END`)
      .bind(identity.userId, name, identity.email, legacyAccount ? 3 : 0, legacyAccount).run();
    return (await get(identity.userId))!;
  }
  async function save(userId: string, input: unknown) {
    const value = validateOnboardingUpdate(input);
    await ensure();
    // Setup includes the reminder choices, so finishing it retires the "new reminders" dashboard notice.
    const row = await db.prepare(`UPDATE user_profiles SET name=?,onboarding_step=?,
      onboarding_completed_at=CASE WHEN ? THEN COALESCE(onboarding_completed_at,NOW()) ELSE onboarding_completed_at END,
      reminder_announcement_dismissed_at=CASE WHEN ? THEN COALESCE(reminder_announcement_dismissed_at,NOW()) ELSE reminder_announcement_dismissed_at END,updated_at=NOW()
      WHERE user_id=? RETURNING name,onboarding_step AS step,onboarding_completed_at AS completedAt`).bind(value.name, value.step, value.complete, value.complete, userId).first<OnboardingProfile>();
    if (!row) throw new Error('Sign in again to start setup.');
    return row;
  }
  async function updateName(userId: string, value: unknown) {
    const name = validateDisplayName(value);
    await ensure();
    const row = await db.prepare(`UPDATE user_profiles SET name=?,updated_at=NOW()
      WHERE user_id=? RETURNING name,onboarding_step AS step,onboarding_completed_at AS completedAt`).bind(name, userId).first<OnboardingProfile>();
    if (!row) throw new Error('Sign in again to update your profile.');
    return row;
  }
  async function updateDailyReminder(userId: string, enabled: unknown) {
    if (typeof enabled !== 'boolean') throw new Error('Choose whether to receive daily reminders.');
    await ensure();
    const row = await db.prepare(`UPDATE user_profiles SET daily_reminder_enabled=?,updated_at=NOW()
      WHERE user_id=? RETURNING name,onboarding_step AS step,onboarding_completed_at AS completedAt,daily_reminder_enabled AS dailyReminderEnabled`)
      .bind(enabled, userId).first<OnboardingProfile>();
    if (!row) throw new Error('Sign in again to update reminders.');
    return row;
  }
  async function updateVoiceReminder(userId: string, input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Enter valid call reminder settings.');
    const value = input as Record<string, unknown>;
    if (typeof value.enabled !== 'boolean') throw new Error('Choose whether to receive nightly calls.');
    const phoneNumber = typeof value.phoneNumber === 'string' ? value.phoneNumber.replace(/[\s().-]/g, '') : '';
    if (value.enabled && !/^\+[1-9]\d{7,14}$/.test(phoneNumber)) throw new Error('Enter a phone number with country code, such as +15105551234.');
    if (phoneNumber && !/^\+[1-9]\d{7,14}$/.test(phoneNumber)) throw new Error('Enter a phone number with country code, such as +15105551234.');
    const reminderTime = typeof value.reminderTime === 'string' ? value.reminderTime : '';
    if (!['20:00', '20:30', '21:00'].includes(reminderTime)) throw new Error('Choose 8:00, 8:30, or 9:00 PM Pacific.');
    await ensure();
    const current = await get(userId);
    if (value.enabled && (!current?.phoneVerified || current.phoneNumber !== phoneNumber)) {
      throw new Error('Verify this phone number before turning on nightly calls.');
    }
    const row = await db.prepare(`UPDATE user_profiles SET voice_reminder_enabled=?,phone_number_e164=?,voice_reminder_time=?,
      phone_verified_at=CASE WHEN phone_number_e164=? THEN phone_verified_at ELSE NULL END,updated_at=NOW()
      WHERE user_id=? RETURNING name,onboarding_step AS step,onboarding_completed_at AS completedAt,
      daily_reminder_enabled AS dailyReminderEnabled,voice_reminder_enabled AS voiceReminderEnabled,
      COALESCE(phone_number_e164,'') AS phoneNumber,voice_reminder_time AS voiceReminderTime,
      (phone_verified_at IS NOT NULL) AS phoneVerified`)
      .bind(value.enabled, phoneNumber || null, reminderTime, phoneNumber || null, userId).first<OnboardingProfile>();
    if (!row) throw new Error('Sign in again to update call reminders.');
    return row;
  }
  async function dismissReminderAnnouncement(userId: string) {
    await ensure();
    const row = await db.prepare(`UPDATE user_profiles SET reminder_announcement_dismissed_at=COALESCE(reminder_announcement_dismissed_at,NOW()),updated_at=NOW()
      WHERE user_id=? RETURNING (reminder_announcement_dismissed_at IS NOT NULL) AS reminderAnnouncementDismissed`)
      .bind(userId).first<{ reminderAnnouncementDismissed: boolean }>();
    if (!row) throw new Error('Sign in again to dismiss this update.');
    return row;
  }
  return { ensure, get, getOrCreate, save, updateName, updateDailyReminder, updateVoiceReminder, dismissReminderAnnouncement };
}
