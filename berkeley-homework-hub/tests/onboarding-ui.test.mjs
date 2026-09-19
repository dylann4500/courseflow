import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
// Render the actual wizard without a browser, network, or credentials mutation.
// Only Next's navigation context and unopened modal imports are stubbed.
const componentModule = { exports: {} };
const source = readFileSync(new URL('../app/onboarding.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
const resolve = name => {
  if (name === 'next/navigation') return { useRouter: () => ({ replace() {}, refresh() {} }) };
  if (name === 'next/link') return { __esModule: true, default: props => React.createElement('a', props, props.children) };
  if (name === './course-picker' || name === './bcourses-connection') return { __esModule: true, default: () => null };
  return require(name);
};
new Function('require', 'module', 'exports', compiled)(resolve, componentModule, componentModule.exports);
const Onboarding = componentModule.exports.default;
const props = {
  profile: { name: 'Alex', step: 0, completedAt: null }, email: 'alex@example.com',
  initialData: { courses: [], assignments: [], updates: 0, lastSyncedAt: null }, initialStep: 0,
  calendar: { connected: false, configured: true, googleEmail: null }, authError: '', justConnected: false,
};
const render = override => renderToStaticMarkup(React.createElement(Onboarding, { ...props, ...override }));

test('name step renders a saved name, accessible input, and correct progress', () => {
  const html = render({});
  assert.ok(html.includes('What should we call you?'));
  assert.ok(html.includes('value="Alex"'));
  assert.ok(html.includes('aria-current="step"'));
  assert.ok(html.includes('Your name'));
});
test('class setup offers both real integrations and lets an empty account skip', () => {
  const html = render({ initialStep: 1 });
  assert.ok(html.includes('Import from bCourses'));
  assert.ok(html.includes('Browse public classes'));
  assert.ok(html.includes('I’ll add classes later'));
  assert.ok(!html.includes('CS 61A'));
});
test('Calendar access is optional and the connection link returns to the calendar step', () => {
  const html = render({ initialStep: 2 });
  assert.ok(html.includes('intent=calendar'));
  assert.ok(html.includes('step%3D2'));
  assert.ok(html.includes('Skip for now'));
  assert.ok(html.includes('sign-in does not grant Calendar access'));
});
test('already-connected and unconfigured Calendar states render accurately', () => {
  const connected = render({ initialStep: 2, calendar: { connected: true, configured: true, googleEmail: 'calendar@example.com' } });
  assert.ok(connected.includes('Google Calendar connected'));
  assert.ok(connected.includes('calendar@example.com'));
  assert.ok(!connected.includes('intent=calendar'));
  const missing = render({ initialStep: 2, calendar: { connected: false, configured: false, googleEmail: null } });
  assert.ok(missing.includes('isn’t available on this deployment'));
  assert.ok(!missing.includes('intent=calendar'));
});
test('tour explains local completion and truthfully summarizes an empty account', () => {
  const html = render({ initialStep: 3 });
  assert.ok(html.includes('not proof of submission'));
  assert.ok(html.includes('Your dashboard will start empty'));
  assert.ok(html.includes('Skip tour'));
});

test('settings manages connections on the dashboard and keeps replaying the tour separate', () => {
  const settingsModule = { exports: {} };
  const settingsSource = readFileSync(new URL('../app/settings/settings-client.tsx', import.meta.url), 'utf8');
  const compiledSettings = ts.transpileModule(settingsSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const settingsRequire = name => name === '../theme-preference' ? {
    readTheme: () => 'system', serverTheme: () => 'system', subscribeTheme: () => () => {}, saveTheme() {},
  } : resolve(name);
  new Function('require', 'module', 'exports', compiledSettings)(settingsRequire, settingsModule, settingsModule.exports);
  const html = renderToStaticMarkup(React.createElement(settingsModule.exports.default, {
    name:'Alex', email:'alex@example.com', calendar:{connected:false,configured:true,googleEmail:null,lastSyncedAt:null},
  }));
  assert.match(html, /href="\/\?panel=sync"[^>]*>Manage classes and bCourses/);
  assert.match(html, /href="\/\?setup=1&amp;step=3"[^>]*>Replay the setup tour/);
  assert.ok(!html.includes('setup=1&amp;step=1'));
  assert.ok(html.includes('Send verification code'));
  assert.ok(html.includes('One quick SMS verification'));
});
