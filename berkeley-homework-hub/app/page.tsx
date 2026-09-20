import Dashboard from './dashboard';
import { chatGPTSignInPath, getChatGPTUser } from './chatgpt-auth';
import { loadDashboard, previewDashboard } from '../lib/courseflow';
import Welcome from './welcome';
import Onboarding from './onboarding';
import { loadUserProfile } from '../lib/profile-server';
import { googleCalendarStatus } from '../lib/google-calendar';
import { googleAuthMessage } from '../lib/auth-flow';
import { missingGoogleConfiguration } from '../lib/google-config';

export const dynamic = 'force-dynamic';
const DEMO_PROFILE = {
  name: 'Oski', step: 0, completedAt: null, dailyReminderEnabled: true, voiceReminderEnabled: false,
  phoneNumber: '', voiceReminderTime: '20:30', phoneVerified: false, reminderAnnouncementDismissed: false,
};

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // A signed-out walkthrough of first-time setup. It never reads or writes account data.
  if (params.demo === 'setup') return <Onboarding demo profile={DEMO_PROFILE} email="oski@berkeley.edu" initialStep={0}
    initialData={{ courses: [], assignments: [], updates: 0, lastSyncedAt: null }}
    calendar={{ connected: false, configured: true, googleEmail: null }} authError="" justConnected={false} />;
  const user = await getChatGPTUser();
  const googleResult = typeof params.google === 'string' ? params.google : undefined;
  if (!user && params.demo !== '1') return <Welcome signInPath={chatGPTSignInPath('/')} error={googleAuthMessage(googleResult)}
    localSetup={process.env.NODE_ENV === 'development' && googleResult === 'setup_required' ? missingGoogleConfiguration('signin') : undefined} />;
  const profile = user ? await loadUserProfile(user) : null;
  const data = user ? await loadDashboard(user.userId) : previewDashboard();
  if (user && profile && (!profile.completedAt || params.setup === '1')) {
    const calendar = await googleCalendarStatus(user.userId);
    return <Onboarding profile={profile} email={user.email} initialData={data}
      initialStep={params.setup === '1' ? params.step === '1' ? 1 : params.step === '2' ? 2 : params.step === '3' ? 3 : 0 : profile.step}
      calendar={calendar} authError={googleAuthMessage(googleResult)} justConnected={googleResult === 'connected'} />;
  }
  const displayName = profile?.name ?? user?.fullName ?? user?.email.split('@')[0] ?? 'Demo Student';
  return (
    <Dashboard
      initialData={data}
      displayName={displayName}
      email={user?.email ?? 'Demo workspace'}
      signedIn={Boolean(user)}
      signInPath={chatGPTSignInPath('/')}
      currentTime={new Date().toISOString()}
      initialPanel={params.panel === 'sync' ? 'sync' : params.panel === 'extension' ? 'extension' : null}
      showReminderAnnouncement={Boolean(user && profile && !profile.phoneVerified && !profile.reminderAnnouncementDismissed)}
    />
  );
}
