import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { onRequestGet, onRequestPost } from '../functions/api/qr-login.js';

// 1. Test Cloudflare Pages Function (burn-after-read + TTL 90s + size limit + missing KV)
{
  const kvStore = new Map();
  let lastPutOpts = null;
  const mockKv = {
    async put(k, v, opts) { kvStore.set(k, v); lastPutOpts = opts; },
    async get(k) { return kvStore.has(k) ? kvStore.get(k) : null; },
    async delete(k) { kvStore.delete(k); }
  };
  const env = { CHKN_QR_KV: mockKv };
  const sid = 'AbCdEf1234567890_xyz1234';

  // Missing KV -> 503
  const r503 = await onRequestGet({ request: new Request(`https://chkn.pages.dev/api/qr-login?id=${sid}`), env: {} });
  assert.equal(r503.status, 503);

  // Oversized ciphertext -> 400
  const rBig = await onRequestPost({
    request: new Request('https://chkn.pages.dev/api/qr-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://fukado113.github.io' },
      body: JSON.stringify({ id: sid, iv: 'abc', ciphertext: 'x'.repeat(40000) })
    }),
    env
  });
  assert.equal(rBig.status, 400);

  // Valid POST -> 200 & TTL 90s & CORS header for github.io
  const rPost = await onRequestPost({
    request: new Request('https://chkn.pages.dev/api/qr-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://fukado113.github.io' },
      body: JSON.stringify({ id: sid, iv: 'iv123', ciphertext: 'cipher456' })
    }),
    env
  });
  assert.equal(rPost.status, 200);
  assert.equal(rPost.headers.get('Access-Control-Allow-Origin'), 'https://fukado113.github.io');
  assert.equal(lastPutOpts.expirationTtl, 90);

  // First GET -> ready + burns key
  const rGet1 = await onRequestGet({
    request: new Request(`https://chkn.pages.dev/api/qr-login?id=${sid}`),
    env
  });
  const d1 = await rGet1.json();
  assert.equal(d1.status, 'ready');
  assert.equal(d1.iv, 'iv123');
  assert.equal(d1.ciphertext, 'cipher456');

  // Second GET -> pending (burn-after-read verified!)
  const rGet2 = await onRequestGet({
    request: new Request(`https://chkn.pages.dev/api/qr-login?id=${sid}`),
    env
  });
  const d2 = await rGet2.json();
  assert.equal(d2.status, 'pending');
}

// 2. Test js/24-qr-work-mode.js (E2EE AES-256-GCM + personal PC guard + stale session auto-wipe)
{
  const code24 = fs.readFileSync(new URL('../js/24-qr-work-mode.js', import.meta.url), 'utf8');
  const lsData = new Map();
  const ssData = new Map();
  const makeStore = map => ({
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    clear: () => map.clear()
  });

  const sandbox = {
    crypto: globalThis.crypto,
    btoa: globalThis.btoa,
    atob: globalThis.atob,
    TextEncoder: globalThis.TextEncoder,
    TextDecoder: globalThis.TextDecoder,
    localStorage: makeStore(lsData),
    sessionStorage: makeStore(ssData),
    records: []
  };
  vm.createContext(sandbox);
  vm.runInContext(code24, sandbox);

  // E2EE roundtrip
  const key = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const sid = 'TestSessionId_1234567890';
  const token = sandbox.buildQrLoginToken('https://chkn.pages.dev', sid, key);
  const parsed = sandbox.parseQrLoginToken(token);
  assert.ok(parsed && parsed.origin === 'https://chkn.pages.dev' && parsed.sessionId === sid);
  assert.equal(parsed.keyBytes.length, 32);

  const secretPayload = { v: 1, url: 'https://script.google.com/macros/s/ABC/exec', pairingCode: '998877' };
  const enc = await sandbox.qrEncryptPayload(secretPayload, parsed.keyBytes);
  assert.ok(!enc.ciphertext.includes('script.google.com'), 'Ciphertext must not leak plaintext URL');
  const dec = await sandbox.qrDecryptPayload(enc.iv, enc.ciphertext, key);
  assert.equal(dec.url, secretPayload.url);
  assert.equal(dec.pairingCode, '998877');

  // Personal PC guard blocks Work Mode if Drive config already exists
  lsData.set('chkn_drive_cfg_v1', JSON.stringify({ url: 'https://script.google.com/macros/s/XYZ/exec' }));
  assert.equal(sandbox.hasExistingPersonalData(), true, 'Must detect existing personal Drive config');

  // Stale work session dirty marker triggers auto-wipe when sessionStorage is empty
  lsData.set('chkn_work_dirty_marker', '1');
  const wiped = await sandbox.checkAndCleanStaleWorkSessionOnBoot();
  assert.equal(wiped, true, 'Stale work session must auto-wipe');
  assert.equal(lsData.size, 0, 'localStorage must be completely empty after stale wipe');
}

console.log('ALL CLOUDFLARE QR WORK MODE TESTS PASSED');
