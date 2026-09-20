import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPublicPage, safePublicUrl } from '../lib/safe-fetch.ts';

const publicResolver = async () => [{ address: '93.184.216.34' }];
const options = { resolver: publicResolver, maxBytes: 10_000, timeoutMs: 1000, userAgent: 'Courseflow test' };

test('IPv4-mapped IPv6, carrier-grade NAT, NAT64, and metadata addresses are private', async () => {
  for (const address of ['::ffff:127.0.0.1', '::ffff:a9fe:a9fe', '100.64.0.1', '64:ff9b::a00:1', 'fd12::1', '169.254.169.254', '::']) {
    await assert.rejects(safePublicUrl('https://course.example.edu/', async () => [{ address }]), /public/, address);
  }
  assert.equal((await safePublicUrl('https://course.example.edu/', async () => [{ address: '2606:4700::1' }])).hostname, 'course.example.edu');
});

test('every redirect hop is re-validated, so a public page cannot bounce into a private network', async () => {
  const resolver = async hostname => [{ address: hostname === 'internal.example.edu' ? '10.0.0.5' : '93.184.216.34' }];
  const toPrivate = async () => new Response(null, { status: 302, headers: { location: 'https://internal.example.edu/admin' } });
  await assert.rejects(fetchPublicPage('https://course.example.edu/', { ...options, resolver, fetcher: toPrivate }), /public/);
  const toHttp = async () => new Response(null, { status: 301, headers: { location: 'http://169.254.169.254/latest/meta-data/' } });
  await assert.rejects(fetchPublicPage('https://course.example.edu/', { ...options, fetcher: toHttp }), /HTTPS/);
});

test('page bodies are capped while streaming, even without a content-length', async () => {
  const endless = () => new Response(new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(4096)); } }));
  await assert.rejects(fetchPublicPage('https://course.example.edu/', { ...options, fetcher: async () => endless() }), /too large/);
  const page = await fetchPublicPage('https://course.example.edu/', { ...options, fetcher: async () => new Response('<p>Homework 1 due 9/20</p>') });
  assert.equal(page.html, '<p>Homework 1 due 9/20</p>');
});
