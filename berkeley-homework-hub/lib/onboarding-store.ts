import type { database } from './database';
export type OnboardingProfile = { name: string; step: number; completedAt: string | null; dailyReminderEnabled: boolean };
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
      onboarding_completed_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`).run().then(async () => {
      await db.prepare('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS email TEXT').run();
      await db.prepare('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS daily_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE').run();
    }).then(() => undefined).catch(error => { schemas.delete(db); throw error; }));
    await schemas.get(db);
  }
  async function get(userId: string) {
    await ensure();
    return db.prepare('SELECT name,onboarding_step AS step,onboarding_completed_at AS completedAt,daily_reminder_enabled AS dailyReminderEnabled FROM user_profiles WHERE user_id=?').bind(userId).first<OnboardingProfile>();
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
    const row = await db.prepare(`UPDATE user_profiles SET name=?,onboarding_step=?,
      onboarding_completed_at=CASE WHEN ? THEN COALESCE(onboarding_completed_at,NOW()) ELSE onboarding_completed_at END,updated_at=NOW()
      WHERE user_id=? RETURNING name,onboarding_step AS step,onboarding_completed_at AS completedAt`).bind(value.name, value.step, value.complete, userId).first<OnboardingProfile>();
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
  return { ensure, get, getOrCreate, save, updateName, updateDailyReminder };
}
