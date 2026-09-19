import { redirect } from 'next/navigation';
import { chatGPTSignInPath, getChatGPTUser } from '../chatgpt-auth';
import { loadUserProfile } from '../../lib/profile-server';
import { googleCalendarStatus } from '../../lib/google-calendar';
import SettingsClient from './settings-client';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const user = await getChatGPTUser();
  if (!user) redirect(chatGPTSignInPath('/settings'));
  const [profile, calendar] = await Promise.all([loadUserProfile(user), googleCalendarStatus(user.userId)]);
  return <SettingsClient name={profile.name} email={user.email} dailyReminderEnabled={profile.dailyReminderEnabled}
    voiceReminder={{ enabled: profile.voiceReminderEnabled, phoneNumber: profile.phoneNumber, reminderTime: profile.voiceReminderTime,
      verified: profile.phoneVerified }} calendar={calendar} />;
}
