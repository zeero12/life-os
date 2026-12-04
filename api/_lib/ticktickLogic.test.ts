/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTickTickAuthorizeUrl,
  computeConnectionStatus,
  createSignedState,
  filterTickTickProjects,
  normalizeTokenResponse,
  STATE_TTL_MS,
  verifySignedState,
} from './ticktickLogic.ts';

const TEST_SECRET = 'test-hmac-secret-value';

test('valid state passes verification and preserves uid and nonce', () => {
  const now = 1_700_000_000_000;
  const state = createSignedState('user-123', TEST_SECRET, {
    now,
    nonce: 'fixed-nonce-abc',
  });

  const result = verifySignedState(state, TEST_SECRET, { now: now + 5_000 });
  assert.equal(result.valid, true);
  assert.deepEqual(result.payload, {
    uid: 'user-123',
    nonce: 'fixed-nonce-abc',
    exp: now + STATE_TTL_MS,
  });
});

test('tampered state fails verification', () => {
  const now = 1_700_000_000_000;
  const state = createSignedState('user-123', TEST_SECRET, { now });
  const [payloadPart, sigPart] = state.split('.');

  // Tamper payload
  const decoded = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  decoded.uid = 'attacker-999';
  const tamperedPayload = Buffer.from(JSON.stringify(decoded), 'utf8').toString('base64url');
  const tamperedState = `${tamperedPayload}.${sigPart}`;

  const payloadTamperResult = verifySignedState(tamperedState, TEST_SECRET, { now });
  assert.equal(payloadTamperResult.valid, false);
  assert.equal(payloadTamperResult.reason, 'invalid_signature');

  // Tamper signature character
  const flippedChar = sigPart[0] === 'a' ? 'b' : 'a';
  const sigTamperState = `${payloadPart}.${flippedChar}${sigPart.slice(1)}`;
  const sigTamperResult = verifySignedState(sigTamperState, TEST_SECRET, { now });
  assert.equal(sigTamperResult.valid, false);
  assert.equal(sigTamperResult.reason, 'invalid_signature');
});

test('expired state fails verification', () => {
  const now = 1_700_000_000_000;
  const state = createSignedState('user-123', TEST_SECRET, {
    now,
    ttlMs: 10_000,
  });

  const atExpiry = verifySignedState(state, TEST_SECRET, { now: now + 10_000 });
  assert.equal(atExpiry.valid, false);
  assert.equal(atExpiry.reason, 'expired');

  const afterExpiry = verifySignedState(state, TEST_SECRET, { now: now + 60_000 });
  assert.equal(afterExpiry.valid, false);
  assert.equal(afterExpiry.reason, 'expired');
});

test('mismatched uid fails verification when expectedUid is checked', () => {
  const now = 1_700_000_000_000;
  const state = createSignedState('user-123', TEST_SECRET, { now });

  const result = verifySignedState(state, TEST_SECRET, {
    now: now + 1_000,
    expectedUid: 'different-user-456',
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'uid_mismatch');
});

test('normalizeTokenResponse sets expiresAt to null when expires_in is missing', () => {
  const now = 1_700_000_000_000;
  const normalized = normalizeTokenResponse(
    {
      access_token: 'tt-access-token',
      token_type: 'bearer',
      scope: 'tasks:read',
    },
    now
  );

  assert.equal(normalized.accessToken, 'tt-access-token');
  assert.equal(normalized.tokenType, 'bearer');
  assert.equal(normalized.scope, 'tasks:read');
  assert.equal(normalized.connectedAt, now);
  assert.equal(normalized.expiresAt, null);
  assert.equal(normalized.status, 'connected');
  assert.equal(normalized.updatedAt, now);

  const status = computeConnectionStatus(normalized, now + 86_400_000);
  assert.equal(status.connected, true);
  assert.equal(status.status, 'connected');
  assert.equal(status.expiresAt, null);
  assert.equal(status.daysRemaining, null);
  assert.equal(status.expired, false);
});

test('computeConnectionStatus calculates daysRemaining and expired state accurately', () => {
  const now = 1_700_000_000_000;
  const dayMs = 24 * 60 * 60 * 1000;

  const active = computeConnectionStatus(
    {
      connectedAt: now,
      expiresAt: now + 10 * dayMs - 1000,
      status: 'connected',
    },
    now
  );
  assert.equal(active.connected, true);
  assert.equal(active.status, 'connected');
  assert.equal(active.daysRemaining, 10);
  assert.equal(active.expired, false);

  const expired = computeConnectionStatus(
    {
      connectedAt: now - 20 * dayMs,
      expiresAt: now - 1000,
      status: 'connected',
    },
    now
  );
  assert.equal(expired.connected, false);
  assert.equal(expired.status, 'expired');
  assert.equal(expired.daysRemaining, 0);
  assert.equal(expired.expired, true);
});

test('filterTickTickProjects strips extra fields and keeps only allowed fields', () => {
  const filtered = filterTickTickProjects([
    {
      id: 'proj-1',
      name: 'Deep Work',
      kind: 'TASK',
      groupId: 'grp-1',
      closed: false,
      color: '#ff0000',
      sortOrder: 42,
      permission: 'write',
      viewMode: 'list',
    },
    {
      id: 'proj-2',
      name: 'Personal',
      closed: true,
      extraSecret: 'should-not-appear',
    },
  ]);

  assert.deepEqual(filtered, [
    {
      id: 'proj-1',
      name: 'Deep Work',
      kind: 'TASK',
      groupId: 'grp-1',
      closed: false,
    },
    {
      id: 'proj-2',
      name: 'Personal',
      kind: null,
      groupId: null,
      closed: true,
    },
  ]);
  assert.deepEqual(Object.keys(filtered[0]).sort(), ['closed', 'groupId', 'id', 'kind', 'name']);
});

test('buildTickTickAuthorizeUrl builds expected OAuth authorize URL', () => {
  const url = new URL(
    buildTickTickAuthorizeUrl({
      clientId: 'cid-1',
      redirectUri: 'https://example.com/api/ticktick/callback',
      state: 'signed-state',
    })
  );
  assert.equal(url.origin + url.pathname, 'https://ticktick.com/oauth/authorize');
  assert.equal(url.searchParams.get('client_id'), 'cid-1');
  assert.equal(url.searchParams.get('scope'), 'tasks:read');
  assert.equal(url.searchParams.get('state'), 'signed-state');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://example.com/api/ticktick/callback');
  assert.equal(url.searchParams.get('response_type'), 'code');
});
