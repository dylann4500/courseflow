import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const privacy = read('../app/privacy/page.tsx');
const terms = read('../app/terms/page.tsx');
const welcome = read('../app/welcome.tsx');

test('public homepage links to same-domain privacy and terms routes', () => {
  assert.match(welcome, /href="\/privacy"/);
  assert.match(welcome, /href="\/terms"/);
  assert.ok(privacy.includes("title: 'Privacy Policy — Courseflow'"));
  assert.ok(terms.includes("title: 'Terms of Service — Courseflow'"));
});

test('privacy policy accurately covers Google data and Limited Use', () => {
  for (const disclosure of ['Google account identifier', 'calendar.events', 'primary calendar', 'refresh tokens', 'does not sell personal information', 'Limited Use requirements']) {
    assert.ok(privacy.includes(disclosure), `missing privacy disclosure: ${disclosure}`);
  }
  assert.match(privacy, /Google API Services User Data Policy/);
  assert.match(privacy, /sends your name and upcoming assignment details so its AI assistant can place and conduct the check-in/);
  assert.match(privacy, /one-time SMS verification code/);
  assert.doesNotMatch(privacy, /uses Twilio|sends your name and upcoming assignment details to OpenAI/);
});

test('terms identify Courseflow as an independent convenience tool, not an official academic source', () => {
  for (const disclosure of ['independent student project', 'not affiliated with UC Berkeley', 'not an official course record', 'Marking an assignment complete in Courseflow does not submit it']) {
    assert.ok(terms.includes(disclosure), `missing terms disclosure: ${disclosure}`);
  }
});
