import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
// Render the actual client components without a browser, network, or account changes.
// Only Next's navigation context, unopened modals, and browser-only helpers are stubbed.
const stubs = {
  'next/navigation': { useRouter: () => ({ push() {}, replace() {}, refresh() {} }) },
  'next/link': { __esModule: true, default: props => React.createElement('a', props, props.children) },
  './course-picker': { __esModule: true, default: () => null },
  './bcourses-connection': { __esModule: true, default: () => null },
  '../lib/setup-demo': { installSetupDemo: () => () => {} },
  '../theme-preference': { readTheme: () => 'system', serverTheme: () => 'system', subscribeTheme: () => () => {}, saveTheme() {} },
};
const load = url => {
  const loaded = { exports: {} };
  const compiled = ts.transpileModule(readFileSync(url, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const localRequire = name => name in stubs ? stubs[name] : name.startsWith('.') ? load(new URL(`${name}.tsx`, url)) : require(name);
  new Function('require', 'module', 'exports', compiled)(localRequire, loaded, loaded.exports);
  return loaded.exports;
};
const Onboarding = load(new URL('../app/onboarding.tsx', import.meta.url)).default;
const profile = {
  name: 'Alex', step: 0, completedAt: null, dailyReminderEnabled: true, voiceReminderEnabled: false,
  phoneNumber: '', voiceReminderTime: '20:30', phoneVerified: false, reminderAnnouncementDismissed: false,
};
const props = {
  profile, email: 'alex@example.com', initialStep: 0,
  initialData: { courses: [], assignments: [], updates: 0, lastSyncedAt: null },
  calendar: { connected: false, configured: true, googleEmail: null }, authError: '', justConnected: false,
};
const render = override => renderToStaticMarkup(React.createElement(Onboarding, { ...props, ...override }));

test('setup opens on classes: bCourses is recommended, catalog search can request a class, and Gradescope is optional', () => {
  const html = render({});
  assert.ok(html.includes('STEP 1 OF 4'));
  assert.ok(html.includes('Link bCourses'));
  assert.ok(html.includes('RECOMMENDED'));
  assert.ok(html.includes('Find a class'));
  assert.ok(html.includes('Not listed? Request it'));
  assert.match(html, /Gradescope\? That’s optional/);
  assert.ok(html.includes('Skip for now'));
  assert.ok(!html.includes('What should we call you?'));
  assert.ok(html.includes('Hi Alex!'));
});

test('Calendar access is optional, stays up to date on its own, and returns to the calendar step', () => {
  const html = render({ initialStep: 1 });
  assert.ok(html.includes('intent=calendar'));
  assert.ok(html.includes('step%3D1'));
  assert.ok(html.includes('keeps these events up to date'));
  assert.ok(html.includes('Skip for now'));
});

test('already-connected and unconfigured Calendar states render accurately', () => {
  const connected = render({ initialStep: 1, calendar: { connected: true, configured: true, googleEmail: 'calendar@example.com' } });
  assert.ok(connected.includes('Google Calendar connected'));
  assert.ok(connected.includes('calendar@example.com'));
  assert.ok(!connected.includes('intent=calendar'));
  const missing = render({ initialStep: 1, calendar: { connected: false, configured: false, googleEmail: null } });
  assert.ok(missing.includes('isn’t available on this deployment'));
  assert.ok(!missing.includes('intent=calendar'));
});

test('the morning email starts on, shows its address, and respects an earlier opt-out', () => {
  const html = render({ initialStep: 2 });
  assert.match(html, /<input type="checkbox" checked=""/);
  assert.ok(html.includes('Email me each morning'));
  assert.ok(html.includes('Sent to alex@example.com'));
  const off = render({ initialStep: 2, profile: { ...profile, dailyReminderEnabled: false } });
  assert.doesNotMatch(off, /<input type="checkbox" checked=""/);
});

test('nightly calls are optional, verified by SMS with consent, and setup can finish without them', () => {
  const html = render({ initialStep: 3 });
  assert.ok(html.includes('STEP 4 OF 4'));
  assert.ok(html.includes('Send verification code'));
  assert.ok(html.includes('US or Canadian mobile number'));
  assert.ok(html.includes('you agree to automated AI check-in calls'));
  assert.ok(html.includes('Skip calls &amp; finish'));
  const verified = render({ initialStep: 3, profile: { ...profile, voiceReminderEnabled: true, phoneNumber: '+15105550101', phoneVerified: true } });
  assert.ok(verified.includes('Phone number verified'));
  assert.ok(verified.includes('Finish setup'));
});

test('the setup demo is labeled, never links to Google, and offers a way out', () => {
  const html = render({ initialStep: 1, demo: true });
  assert.ok(html.includes('Nothing is saved, texted, or called.'));
  assert.ok(html.includes('Exit demo'));
  assert.ok(!html.includes('/api/integrations/google/start'));
  assert.ok(!html.includes('/api/auth/signout'));
  assert.ok(html.includes('Connect Google Calendar'));
});

test('settings reuses the phone check-in and links back to setup', () => {
  const SettingsClient = load(new URL('../app/settings/settings-client.tsx', import.meta.url)).default;
  const html = renderToStaticMarkup(React.createElement(SettingsClient, {
    name: 'Alex', email: 'alex@example.com', dailyReminderEnabled: true,
    calendar: { connected: false, configured: true, googleEmail: null, lastSyncedAt: null },
  }));
  assert.match(html, /href="\/\?panel=sync"[^>]*>Manage classes and bCourses/);
  assert.match(html, /href="\/\?setup=1"[^>]*>Run setup again/);
  assert.ok(html.includes('Send verification code'));
  assert.ok(html.includes('One quick SMS verification'));
});
