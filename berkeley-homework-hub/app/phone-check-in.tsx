'use client';

import { useState } from 'react';

export type VoiceReminder = { enabled: boolean; phoneNumber: string; reminderTime: string; verified: boolean };
type Reply = {
  error?: string; message?: string; verified?: boolean; phoneNumber: string; reminderTime: string;
  voiceReminderEnabled: boolean; voiceReminderTime: string; phoneVerified: boolean;
};

const compact = (value: string) => value.replace(/[\s().-]/g, '');

// Shared by Settings and first-time setup. A successful SMS code turns calls on in one step.
export default function PhoneCheckIn({ initial, onChange }: { initial: VoiceReminder; onChange?: (value: VoiceReminder) => void }) {
  const [voiceReminder, setVoiceReminder] = useState(initial);
  const [verifiedPhone, setVerifiedPhone] = useState(initial.verified ? compact(initial.phoneNumber) : '');
  const [verificationSent, setVerificationSent] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const phoneVerified = !!verifiedPhone && compact(voiceReminder.phoneNumber) === verifiedPhone;

  const saved = (next: VoiceReminder, notice: string) => {
    setVoiceReminder(next); setVerifiedPhone(next.verified ? next.phoneNumber : ''); setMessage(notice); onChange?.(next);
  };
  const run = async (name: string, fallback: string, action: (post: (path: string, body: unknown) => Promise<Reply>) => Promise<void>) => {
    setBusy(name); setMessage(''); setError('');
    try {
      await action(async (path, body) => {
        const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
        const result: Reply = await response.json();
        if (!response.ok) throw new Error(result.error || fallback);
        return result;
      });
    } catch (issue) { setError(issue instanceof Error ? issue.message : fallback); }
    finally { setBusy(''); }
  };
  const saveSettings = (event: React.FormEvent) => {
    event.preventDefault();
    void run('voice', 'Could not update call reminders.', async post => {
      const result = await post('/api/settings', { voiceReminder });
      saved({ enabled: result.voiceReminderEnabled, phoneNumber: result.phoneNumber, reminderTime: result.voiceReminderTime, verified: result.phoneVerified },
        result.voiceReminderEnabled ? 'Nightly homework calls are on.' : 'Nightly homework calls are off.');
    });
  };
  const sendCode = () => void run('phone-start', 'Could not send a verification code.', async post => {
    const result = await post('/api/settings/phone-verification/start', { phoneNumber: voiceReminder.phoneNumber, reminderTime: voiceReminder.reminderTime });
    if (result.verified) {
      setVerificationSent(false);
      saved({ ...voiceReminder, phoneNumber: result.phoneNumber, reminderTime: result.reminderTime, enabled: true, verified: true }, 'Your number is verified and nightly homework calls are on.');
    } else {
      setVerificationSent(true); setVerificationCode('');
      setMessage(result.message || 'Code sent. Enter it below—it expires in 15 minutes.');
    }
  });
  const confirmCode = (event: React.FormEvent) => {
    event.preventDefault();
    void run('phone-confirm', 'Could not verify this phone number.', async post => {
      const result = await post('/api/settings/phone-verification/confirm', { phoneNumber: voiceReminder.phoneNumber, code: verificationCode });
      setVerificationSent(false); setVerificationCode('');
      saved({ ...voiceReminder, phoneNumber: result.phoneNumber, reminderTime: result.reminderTime, enabled: true, verified: true }, result.message || 'Phone verified. Nightly homework calls are on.');
    });
  };

  return <>
    <form onSubmit={phoneVerified ? saveSettings : confirmCode}>
      <label>US or Canadian mobile number<input type="tel" value={voiceReminder.phoneNumber} onChange={event => { setVoiceReminder(current => ({ ...current, phoneNumber: event.target.value, enabled: false, verified: false })); setVerificationSent(false); setVerificationCode(''); }} placeholder="+15105551234" autoComplete="tel" /></label>
      <label>Preferred call time<select value={voiceReminder.reminderTime} onChange={event => setVoiceReminder(current => ({ ...current, reminderTime: event.target.value }))}><option value="20:00">8:00 PM Pacific</option><option value="20:30">8:30 PM Pacific</option><option value="21:00">9:00 PM Pacific</option></select></label>
      {phoneVerified ? <>
        <p className="settings-verification verified">✓ Phone number verified</p>
        <label className="settings-check"><input type="checkbox" checked={voiceReminder.enabled} onChange={event => setVoiceReminder(current => ({ ...current, enabled: event.target.checked }))} /><span>Call me nightly when assignments are coming up</span></label>
        <button className="settings-primary" disabled={!!busy}>{busy === 'voice' ? 'Saving…' : 'Save call settings'}</button>
      </> : verificationSent ? <>
        <label>Verification code<input inputMode="numeric" autoComplete="one-time-code" value={verificationCode} onChange={event => setVerificationCode(event.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="Enter code" required /></label>
        <button className="settings-primary" disabled={!!busy || verificationCode.length < 4}>{busy === 'phone-confirm' ? 'Verifying…' : 'Verify & turn on calls'}</button>
        <button className="settings-secondary" type="button" disabled={!!busy} onClick={sendCode}>Send a new code</button>
      </> : <>
        <p className="settings-verification">One quick SMS verification is required before Courseflow can call this number.</p>
        <button className="settings-primary" type="button" disabled={!!busy || !voiceReminder.phoneNumber.trim()} onClick={sendCode}>{busy === 'phone-start' ? 'Sending code…' : 'Send verification code'}</button>
      </>}
    </form>
    {(message || error) && <p className={`settings-verification ${error ? 'error' : 'verified'}`} role={error ? 'alert' : 'status'}>{error || message}</p>}
    <p className="settings-footnote">By verifying, you agree to automated AI check-in calls to this number. Standard carrier rates may apply. Turn calls off anytime in Settings.</p>
  </>;
}
