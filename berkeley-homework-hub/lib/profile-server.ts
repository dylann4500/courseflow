import { database } from './database';
import { ensureSchema } from './courseflow';
import { createOnboardingStore } from './onboarding-store';
import type { ChatGPTUser } from '../app/chatgpt-auth';

export async function loadUserProfile(user: ChatGPTUser) {
  await ensureSchema();
  const db = database();
  const store = createOnboardingStore(db);
  const saved = await store.get(user.userId);
  if (saved) return store.getOrCreate(user);
  // Backfill existing users without forcing them through setup or changing data.
  const legacy = await db.prepare(`SELECT (EXISTS (SELECT 1 FROM courses WHERE user_id=?)
    OR EXISTS (SELECT 1 FROM integrations WHERE user_id=?)) AS present`).bind(user.userId, user.userId).first<{ present: boolean }>();
  return store.getOrCreate(user, !!legacy?.present);
}
