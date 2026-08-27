import Dashboard from './dashboard';
import { chatGPTSignInPath, getChatGPTUser } from './chatgpt-auth';
import { loadDashboard, previewDashboard } from '../lib/courseflow';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const user = await getChatGPTUser();
  const data = user ? await loadDashboard(user.userId) : previewDashboard();
  const displayName = user?.fullName ?? user?.email.split('@')[0] ?? 'Alex Doe';
  return (
    <Dashboard
      initialData={data}
      displayName={displayName}
      email={user?.email ?? 'alex@berkeley.edu'}
      signedIn={Boolean(user)}
      signInPath={chatGPTSignInPath('/')}
      currentTime={new Date().toISOString()}
    />
  );
}
