/// <reference types="node" />
import crypto from 'node:crypto';

export const TICKTICK_AUTHORIZE_URL = 'https://ticktick.com/oauth/authorize';
export const TICKTICK_TOKEN_URL = 'https://ticktick.com/oauth/token';
export const TICKTICK_API_BASE = 'https://api.ticktick.com/open/v1';
export const TICKTICK_SCOPE = 'tasks:read';
export const STATE_TTL_MS = 10 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type TickTickConnectionStatus =
  | 'connected'
  | 'expired'
  | 'reauthorization_required'
  | 'disconnected';

export interface SignedStatePayload {
  uid: string;
  nonce: string;
  exp: number;
}

export interface VerifyStateResult {
  valid: boolean;
  payload?: SignedStatePayload;
  reason?:
    | 'missing_state'
    | 'missing_secret'
    | 'malformed'
    | 'invalid_signature'
    | 'invalid_payload'
    | 'expired'
    | 'uid_mismatch';
}

export interface NormalizedTokenRecord {
  accessToken: string;
  tokenType: string;
  scope: string;
  connectedAt: number;
  expiresAt: number | null;
  status: 'connected';
  updatedAt: number;
}

export interface StoredTickTickConnection {
  accessToken?: string;
  tokenType?: string;
  scope?: string;
  connectedAt?: number | null;
  expiresAt?: number | null;
  status?: string;
  updatedAt?: number | null;
}

export interface PublicConnectionStatus {
  connected: boolean;
  status: TickTickConnectionStatus;
  connectedAt: number | null;
  expiresAt: number | null;
  daysRemaining: number | null;
  expired: boolean;
}

export interface FilteredTickTickProject {
  id: string;
  name: string;
  kind: string | null;
  groupId: string | null;
  closed: boolean;
}

function signPayloadBase64Url(payloadB64: string, secret: string): Buffer {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest();
}

export function createSignedState(
  uid: string,
  secret: string,
  options?: { now?: number; ttlMs?: number; nonce?: string }
): string {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) {
    throw new Error('Cannot create OAuth state without uid.');
  }
  if (!secret) {
    throw new Error('Cannot create OAuth state without state secret.');
  }

  const now = typeof options?.now === 'number' ? options.now : Date.now();
  const ttlMs = typeof options?.ttlMs === 'number' ? options.ttlMs : STATE_TTL_MS;
  const nonce = options?.nonce || crypto.randomBytes(16).toString('base64url');

  const payload: SignedStatePayload = {
    uid: cleanUid,
    nonce,
    exp: now + ttlMs,
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signatureB64 = signPayloadBase64Url(payloadB64, secret).toString('base64url');
  return `${payloadB64}.${signatureB64}`;
}

export function verifySignedState(
  state: string,
  secret: string,
  options?: { now?: number; expectedUid?: string }
): VerifyStateResult {
  if (!state || typeof state !== 'string') {
    return { valid: false, reason: 'missing_state' };
  }
  if (!secret || typeof secret !== 'string') {
    return { valid: false, reason: 'missing_secret' };
  }

  const dotIndex = state.indexOf('.');
  if (dotIndex <= 0 || dotIndex === state.length - 1 || state.indexOf('.', dotIndex + 1) !== -1) {
    return { valid: false, reason: 'malformed' };
  }

  const payloadB64 = state.slice(0, dotIndex);
  const sigB64 = state.slice(dotIndex + 1);

  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return { valid: false, reason: 'malformed' };
  }

  const expectedSig = signPayloadBase64Url(payloadB64, secret);
  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    return { valid: false, reason: 'invalid_signature' };
  }

  let parsed: unknown;
  try {
    const json = Buffer.from(payloadB64, 'base64url').toString('utf8');
    parsed = JSON.parse(json);
  } catch {
    return { valid: false, reason: 'invalid_payload' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, reason: 'invalid_payload' };
  }

  const candidate = parsed as Partial<SignedStatePayload>;
  if (
    typeof candidate.uid !== 'string' ||
    !candidate.uid.trim() ||
    typeof candidate.nonce !== 'string' ||
    !candidate.nonce.trim() ||
    typeof candidate.exp !== 'number' ||
    !Number.isFinite(candidate.exp)
  ) {
    return { valid: false, reason: 'invalid_payload' };
  }

  const now = typeof options?.now === 'number' ? options.now : Date.now();
  if (now >= candidate.exp) {
    return { valid: false, reason: 'expired' };
  }

  if (options?.expectedUid !== undefined && candidate.uid !== options.expectedUid) {
    return { valid: false, reason: 'uid_mismatch' };
  }

  return {
    valid: true,
    payload: {
      uid: candidate.uid,
      nonce: candidate.nonce,
      exp: candidate.exp,
    },
  };
}

export function buildTickTickAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(TICKTICK_AUTHORIZE_URL);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('scope', TICKTICK_SCOPE);
  url.searchParams.set('state', params.state);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  return url.toString();
}

export function normalizeTokenResponse(
  raw: unknown,
  now: number = Date.now()
): NormalizedTokenRecord {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid token response payload.');
  }
  const data = raw as Record<string, unknown>;
  const accessToken = typeof data.access_token === 'string' ? data.access_token.trim() : '';
  if (!accessToken) {
    throw new Error('Token response missing access_token.');
  }

  const tokenType =
    typeof data.token_type === 'string' && data.token_type.trim()
      ? data.token_type.trim()
      : 'Bearer';
  const scope =
    typeof data.scope === 'string' && data.scope.trim() ? data.scope.trim() : TICKTICK_SCOPE;

  let expiresAt: number | null = null;
  if (data.expires_in !== undefined && data.expires_in !== null && data.expires_in !== '') {
    const expiresInSec =
      typeof data.expires_in === 'number' ? data.expires_in : Number(data.expires_in);
    if (Number.isFinite(expiresInSec) && expiresInSec > 0) {
      expiresAt = now + Math.round(expiresInSec * 1000);
    }
  }

  return {
    accessToken,
    tokenType,
    scope,
    connectedAt: now,
    expiresAt,
    status: 'connected',
    updatedAt: now,
  };
}

export function computeConnectionStatus(
  connection: StoredTickTickConnection | null | undefined,
  now: number = Date.now()
): PublicConnectionStatus {
  if (!connection) {
    return {
      connected: false,
      status: 'disconnected',
      connectedAt: null,
      expiresAt: null,
      daysRemaining: null,
      expired: false,
    };
  }

  const connectedAt =
    typeof connection.connectedAt === 'number' && Number.isFinite(connection.connectedAt)
      ? connection.connectedAt
      : null;

  const expiresAt =
    typeof connection.expiresAt === 'number' && Number.isFinite(connection.expiresAt)
      ? connection.expiresAt
      : null;

  let expired = false;
  let daysRemaining: number | null = null;

  if (expiresAt !== null) {
    const remainingMs = expiresAt - now;
    expired = remainingMs <= 0;
    daysRemaining = expired ? 0 : Math.ceil(remainingMs / MS_PER_DAY);
  }

  let status: TickTickConnectionStatus;
  if (connection.status === 'reauthorization_required') {
    status = 'reauthorization_required';
  } else if (expired) {
    status = 'expired';
  } else {
    status = 'connected';
  }

  const connected = status === 'connected';

  return {
    connected,
    status,
    connectedAt,
    expiresAt,
    daysRemaining,
    expired,
  };
}

export function filterTickTickProjects(rawProjects: unknown): FilteredTickTickProject[] {
  if (!Array.isArray(rawProjects)) {
    return [];
  }

  const results: FilteredTickTickProject[] = [];
  for (const item of rawProjects) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (record.id === undefined || record.id === null || String(record.id).trim() === '') {
      continue;
    }

    results.push({
      id: String(record.id),
      name: typeof record.name === 'string' ? record.name : '',
      kind: typeof record.kind === 'string' ? record.kind : null,
      groupId: typeof record.groupId === 'string' ? record.groupId : null,
      closed: typeof record.closed === 'boolean' ? record.closed : false,
    });
  }

  return results;
}
