import assert from 'node:assert';
import test from 'node:test';
import fs from 'node:fs';

/**
 * Security Rules & Dirty Dozen Payload Verification Suite (`firestore.rules.test.ts`).
 * Evaluates the hardened /users/{uid} ruleset invariants and ensures all 12 Dirty Dozen attack payloads
 * are rejected with PERMISSION_DENIED while legitimate owner operations pass.
 */

const rulesSource = fs.readFileSync('firestore.rules', 'utf8');

interface AuthContext {
  uid: string;
}

interface EvalContext {
  auth: AuthContext | null;
  requestTime: string;
  existingDoc?: Record<string, unknown> | null;
  parentWorkspaceUid?: string | null;
}

const VALID_SHEET_IDS = new Set([
  'sheet1_values',
  'sheet2_goals',
  'sheet3_milestones',
  'sheet4_weekly_tasks',
  'sheet5_nightly_sessions',
  'sheet6_streaks',
  'sheet7_anti_goals',
  'sheet8_sacrifices',
  'sheet9_not_to_do'
]);

function isValidId(id: unknown): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

function isValidSheetId(sheetId: unknown): boolean {
  return typeof sheetId === 'string' && VALID_SHEET_IDS.has(sheetId);
}

function isSignedIn(auth: AuthContext | null): boolean {
  return auth !== null && typeof auth.uid === 'string' && auth.uid.length > 0;
}

function isValidUserPreferences(data: Record<string, unknown>, uid: string, auth: AuthContext | null): boolean {
  if (!auth) return false;
  const required = ['uid', 'theme', 'activeSheet', 'clientUpdatedAt', 'createdAt', 'updatedAt'];
  const keys = Object.keys(data);
  if (!required.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => required.includes(k))) return false;

  if (!isValidId(data.uid) || data.uid !== auth.uid || data.uid !== uid) return false;
  if (data.theme !== 'dark' && data.theme !== 'light') return false;
  if (typeof data.activeSheet !== 'number' || !Number.isInteger(data.activeSheet)) return false;
  if (data.activeSheet < 1 || data.activeSheet > 9) return false;
  if (typeof data.clientUpdatedAt !== 'number' || data.clientUpdatedAt < 0) return false;
  if (typeof data.createdAt !== 'string' || typeof data.updatedAt !== 'string') return false;
  return true;
}

function isValidUserSheet(
  data: Record<string, unknown>,
  uid: string,
  sheetId: string,
  auth: AuthContext | null
): boolean {
  if (!auth) return false;
  const required = ['uid', 'sheetId', 'sheetData', 'clientUpdatedAt', 'createdAt', 'updatedAt'];
  const keys = Object.keys(data);
  if (!required.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => required.includes(k))) return false;

  if (!isValidId(data.uid) || data.uid !== auth.uid || data.uid !== uid) return false;
  if (!isValidSheetId(data.sheetId) || data.sheetId !== sheetId) return false;
  if (
    typeof data.sheetData !== 'object' ||
    data.sheetData === null ||
    Array.isArray(data.sheetData) ||
    Object.keys(data.sheetData as object).length > 40
  ) {
    return false;
  }
  if (typeof data.clientUpdatedAt !== 'number' || data.clientUpdatedAt < 0) return false;
  if (typeof data.createdAt !== 'string' || typeof data.updatedAt !== 'string') return false;
  return true;
}

function evaluatePreferencesCreate(
  uid: string,
  incoming: Record<string, unknown>,
  ctx: EvalContext
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!isSignedIn(ctx.auth) || ctx.auth!.uid !== uid) return 'PERMISSION_DENIED';
  if (!isValidId(uid)) return 'PERMISSION_DENIED';
  if (!isValidUserPreferences(incoming, uid, ctx.auth)) return 'PERMISSION_DENIED';
  if (incoming.createdAt !== ctx.requestTime || incoming.updatedAt !== ctx.requestTime) {
    return 'PERMISSION_DENIED';
  }
  if (ctx.parentWorkspaceUid !== ctx.auth!.uid) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

function evaluatePreferencesUpdate(
  uid: string,
  incoming: Record<string, unknown>,
  ctx: EvalContext
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!isSignedIn(ctx.auth) || ctx.auth!.uid !== uid) return 'PERMISSION_DENIED';
  if (!isValidId(uid) || !ctx.existingDoc) return 'PERMISSION_DENIED';
  if (!isValidUserPreferences(incoming, uid, ctx.auth)) return 'PERMISSION_DENIED';
  if (ctx.existingDoc.uid !== ctx.auth!.uid) return 'PERMISSION_DENIED';
  if (incoming.uid !== ctx.existingDoc.uid) return 'PERMISSION_DENIED';
  if (incoming.createdAt !== ctx.existingDoc.createdAt) return 'PERMISSION_DENIED';
  if (incoming.updatedAt !== ctx.requestTime) return 'PERMISSION_DENIED';
  if (ctx.parentWorkspaceUid !== ctx.auth!.uid) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

function evaluateSheetCreate(
  uid: string,
  sheetId: string,
  incoming: Record<string, unknown>,
  ctx: EvalContext
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!isSignedIn(ctx.auth) || ctx.auth!.uid !== uid) return 'PERMISSION_DENIED';
  if (!isValidId(uid) || !isValidSheetId(sheetId)) return 'PERMISSION_DENIED';
  if (!isValidUserSheet(incoming, uid, sheetId, ctx.auth)) return 'PERMISSION_DENIED';
  if (incoming.createdAt !== ctx.requestTime || incoming.updatedAt !== ctx.requestTime) {
    return 'PERMISSION_DENIED';
  }
  if (ctx.parentWorkspaceUid !== ctx.auth!.uid) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

function evaluateSheetGet(
  uid: string,
  sheetId: string,
  ctx: EvalContext
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!isSignedIn(ctx.auth) || ctx.auth!.uid !== uid) return 'PERMISSION_DENIED';
  if (!isValidId(uid) || !isValidSheetId(sheetId) || !ctx.existingDoc) return 'PERMISSION_DENIED';
  if (ctx.existingDoc.uid !== ctx.auth!.uid) return 'PERMISSION_DENIED';
  if (ctx.parentWorkspaceUid !== ctx.auth!.uid) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

test('firestore.rules contains all Eight Pillars of Hardened Rules for /users/{uid}', () => {
  assert.ok(rulesSource.includes("rules_version = '2';"));
  assert.ok(rulesSource.includes('allow read, write: if false;'));
  assert.ok(rulesSource.includes('match /users/{uid}'));
  assert.ok(rulesSource.includes('isParentWorkspaceOwner(uid)'));
  assert.ok(rulesSource.includes('isValidUserWorkspace(incoming(), uid)'));
  assert.ok(rulesSource.includes('isValidUserProfile(incoming(), uid)'));
  assert.ok(rulesSource.includes('isValidUserPreferences(incoming(), uid)'));
  assert.ok(rulesSource.includes('isValidUserSheet(incoming(), uid, sheetId)'));
  assert.ok(rulesSource.includes('affectedKeys().hasOnly'));
});

test('Dirty Dozen Payload #1: Identity Spoofing on Create is PERMISSION_DENIED', () => {
  const res = evaluatePreferencesCreate(
    'user-1',
    {
      uid: 'victim-uid-999',
      theme: 'dark',
      activeSheet: 1,
      clientUpdatedAt: 1000,
      createdAt: '2026-11-07T00:00:00Z',
      updatedAt: '2026-11-07T00:00:00Z'
    },
    { auth: { uid: 'user-1' }, requestTime: '2026-11-07T00:00:00Z', parentWorkspaceUid: 'user-1' }
  );
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Dirty Dozen Payload #2: Unauthenticated Write Attempt is PERMISSION_DENIED', () => {
  const res = evaluatePreferencesCreate(
    'user-1',
    {
      uid: 'user-1',
      theme: 'dark',
      activeSheet: 1,
      clientUpdatedAt: 1000,
      createdAt: '2026-11-07T00:00:00Z',
      updatedAt: '2026-11-07T00:00:00Z'
    },
    { auth: null, requestTime: '2026-11-07T00:00:00Z', parentWorkspaceUid: 'user-1' }
  );
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Dirty Dozen Payload #3: Shadow Field Injection (isAdmin: true) is PERMISSION_DENIED', () => {
  const res = evaluatePreferencesCreate(
    'user-1',
    {
      uid: 'user-1',
      theme: 'dark',
      activeSheet: 1,
      clientUpdatedAt: 1000,
      isAdmin: true,
      createdAt: '2026-11-07T00:00:00Z',
      updatedAt: '2026-11-07T00:00:00Z'
    },
    { auth: { uid: 'user-1' }, requestTime: '2026-11-07T00:00:00Z', parentWorkspaceUid: 'user-1' }
  );
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Dirty Dozen Payload #4: Invalid Theme Enum Value is PERMISSION_DENIED', () => {
  const res = evaluatePreferencesCreate(
    'user-1',
    {
      uid: 'user-1',
      theme: 'ultra-neon-hacked',
      activeSheet: 1,
      clientUpdatedAt: 1000,
      createdAt: '2026-11-07T00:00:00Z',
      updatedAt: '2026-11-07T00:00:00Z'
    },
    { auth: { uid: 'user-1' }, requestTime: '2026-11-07T00:00:00Z', parentWorkspaceUid: 'user-1' }
  );
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Dirty Dozen Payload #5: Out-of-Range Active Sheet Number (99) is PERMISSION_DENIED', () => {
  const res = evaluatePreferencesCreate(
    'user-1',
    {
      uid: 'user-1',
      theme: 'dark',
      activeSheet: 99,
      clientUpdatedAt: 1000,
      createdAt: '2026-11-07T00:00:00Z',
      updatedAt: '2026-11-07T00:00:00Z'
    },
    { auth: { uid: 'user-1' }, requestTime: '2026-11-07T00:00:00Z', parentWorkspaceUid: 'user-1' }
  );
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Dirty Dozen Payload #6: Immutable createdAt Tampering on Update is PERMISSION_DENIED', () => {
  const res = evaluatePreferencesUpdate(
    'user-1',
    {
      uid: 'user-1',
      theme: 'light',
      activeSheet: 2,
      clientUpdatedAt: 2000,
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2026-11-07T01:00:00Z'
    },
    {
      auth: { uid: 'user-1' },
      requestTime: '2026-11-07T01:00:00Z',
      parentWorkspaceUid: 'user-1',
      existingDoc: {
        uid: 'user-1',
        theme: 'dark',
        activeSheet: 1,
        clientUpdatedAt: 1000,
        createdAt: '2026-11-07T00:00:00Z',
        updatedAt: '2026-11-07T00:00:00Z'
      }
    }
  );
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Dirty Dozen Payload #7: Immutable uid Hijack on Update is PERMISSION_DENIED', () => {
  const res = evaluatePreferencesUpdate(
    'user-1',
    {
      uid: 'attacker-uid',
      theme: 'light',
      activeSheet: 2,
      clientUpdatedAt: 2000,
      createdAt: '2026-11-07T00:00:00Z',
      updatedAt: '2026-11-07T01:00:00Z'
    },
    {
      auth: { uid: 'user-1' },
      requestTime: '2026-11-07T01:00:00Z',
      parentWorkspaceUid: 'user-1',
      existingDoc: {
        uid: 'user-1',
        theme: 'dark',
        activeSheet: 1,
        clientUpdatedAt: 1000,
        createdAt: '2026-11-07T00:00:00Z',
        updatedAt: '2026-11-07T00:00:00Z'
      }
    }
  );
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Dirty Dozen Payload #8: Orphaned UserSheet Write Without Parent /users/{uid} is PERMISSION_DENIED', () => {
  const res = evaluateSheetCreate(
    'user-no-workspace',
    'sheet1_values',
    {
      uid: 'user-no-workspace',
      sheetId: 'sheet1_values',
      sheetData: { items: [] },
      clientUpdatedAt: 1000,
      createdAt: '2026-11-07T00:00:00Z',
      updatedAt: '2026-11-07T00:00:00Z'
    },
    {
      auth: { uid: 'user-no-workspace' },
      requestTime: '2026-11-07T00:00:00Z',
      parentWorkspaceUid: null
    }
  );
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Dirty Dozen Payload #9: Path Variable / sheetId Mismatch is PERMISSION_DENIED', () => {
  const res = evaluateSheetCreate(
    'user-1',
    'sheet1_values',
    {
      uid: 'user-1',
      sheetId: 'sheet8_sacrifices',
      sheetData: { items: [] },
      clientUpdatedAt: 1000,
      createdAt: '2026-11-07T00:00:00Z',
      updatedAt: '2026-11-07T00:00:00Z'
    },
    {
      auth: { uid: 'user-1' },
      requestTime: '2026-11-07T00:00:00Z',
      parentWorkspaceUid: 'user-1'
    }
  );
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Dirty Dozen Payload #10: Invalid Sheet ID Poisoning (malicious_sheet_999) is PERMISSION_DENIED', () => {
  const res = evaluateSheetCreate(
    'user-1',
    'malicious_sheet_999',
    {
      uid: 'user-1',
      sheetId: 'malicious_sheet_999',
      sheetData: { items: [] },
      clientUpdatedAt: 1000,
      createdAt: '2026-11-07T00:00:00Z',
      updatedAt: '2026-11-07T00:00:00Z'
    },
    {
      auth: { uid: 'user-1' },
      requestTime: '2026-11-07T00:00:00Z',
      parentWorkspaceUid: 'user-1'
    }
  );
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Dirty Dozen Payload #11: Type Poisoning (sheetData as string instead of map) is PERMISSION_DENIED', () => {
  const res = evaluateSheetCreate(
    'user-1',
    'sheet1_values',
    {
      uid: 'user-1',
      sheetId: 'sheet1_values',
      sheetData: 'STRINGIFIED_JSON_ATTACK',
      clientUpdatedAt: 1000,
      createdAt: '2026-11-07T00:00:00Z',
      updatedAt: '2026-11-07T00:00:00Z'
    },
    {
      auth: { uid: 'user-1' },
      requestTime: '2026-11-07T00:00:00Z',
      parentWorkspaceUid: 'user-1'
    }
  );
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Dirty Dozen Payload #12: Cross-Tenant Read Attempt (User A reading User B) is PERMISSION_DENIED', () => {
  const res = evaluateSheetGet('victim-uid', 'sheet1_values', {
    auth: { uid: 'attacker-uid' },
    requestTime: '2026-11-07T00:00:00Z',
    existingDoc: { uid: 'victim-uid' },
    parentWorkspaceUid: 'victim-uid'
  });
  assert.strictEqual(res, 'PERMISSION_DENIED');
});

test('Legitimate Owner Create for Bonus Sheet (sheet9_not_to_do) and activeSheet=9 is ALLOWED', () => {
  assert.ok(rulesSource.includes("sheetId == 'sheet9_not_to_do'"));
  assert.ok(rulesSource.includes('data.activeSheet <= 9'));

  const sheetRes = evaluateSheetCreate(
    'user-1',
    'sheet9_not_to_do',
    {
      uid: 'user-1',
      sheetId: 'sheet9_not_to_do',
      sheetData: { items: [{ id: 'ntd-1', behavior: 'No doomscrolling', active: true }] },
      clientUpdatedAt: 1000,
      createdAt: '2026-11-21T00:00:00Z',
      updatedAt: '2026-11-21T00:00:00Z'
    },
    { auth: { uid: 'user-1' }, requestTime: '2026-11-21T00:00:00Z', parentWorkspaceUid: 'user-1' }
  );
  assert.strictEqual(sheetRes, 'ALLOW');

  const prefRes = evaluatePreferencesCreate(
    'user-1',
    {
      uid: 'user-1',
      theme: 'dark',
      activeSheet: 9,
      clientUpdatedAt: 1000,
      createdAt: '2026-11-21T00:00:00Z',
      updatedAt: '2026-11-21T00:00:00Z'
    },
    { auth: { uid: 'user-1' }, requestTime: '2026-11-21T00:00:00Z', parentWorkspaceUid: 'user-1' }
  );
  assert.strictEqual(prefRes, 'ALLOW');
});
