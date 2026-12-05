import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';

// ============================================================================
// Bertuol Flow — Core Auth, Password Hashing, Signed Sessions & Rate Limiting
// ============================================================================

export const STAFF_SESSION_COOKIE = 'bertuol_staff_session';
export const PATIENT_SESSION_COOKIE = 'bertuol_patient_session';

export const STAFF_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 dias
export const PATIENT_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 dias
export const PASSWORD_RESET_TTL_SECONDS = 15 * 60; // 15 minutos

export const STAFF_ADMIN_ROLES = new Set([
  'admin_root',
  'admin',
  'admin_tecnico',
  'admin_clinica',
]);

export const STAFF_MANAGER_ROLES = new Set([
  'admin_root',
  'admin',
  'admin_tecnico',
  'admin_clinica',
  'gerente_atendimento',
]);

// Ephemeral fallback secret per process when AUTH_SESSION_SECRET is not set in environment.
// Never hardcoded; operators can set AUTH_SESSION_SECRET in deployment secrets for persistence across restarts.
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = String(process.env.AUTH_SESSION_SECRET || '').trim();
  return configured.length >= 16 ? configured : EPHEMERAL_SESSION_SECRET;
}

// ----------------------------------------------------------------------------
// 1. Password Hashing (salted scrypt) with transparent legacy upgrade support
// ----------------------------------------------------------------------------

const SCRYPT_LEGACY_PREFIX = 'scrypt$';
const SCRYPT_LEGACY_KEYLEN = 64;

// Compact scrypt2 format: `scrypt2$<22-char b64url salt (128-bit)>$<43-char b64url hash (256-bit)>`
// Total length = 8 + 22 + 1 + 43 = 74 chars (fits comfortably inside VARCHAR(100) columns like usuarios.pin_hash)
const SCRYPT2_PREFIX = 'scrypt2$';
const SCRYPT2_KEYLEN = 32;

export function isScryptHash(value: string | null | undefined): boolean {
  if (!value || typeof value !== 'string') return false;
  if (value.startsWith(SCRYPT2_PREFIX)) {
    const parts = value.split('$');
    return parts.length === 3 && parts[1].length >= 16 && parts[2].length >= 32;
  }
  if (value.startsWith(SCRYPT_LEGACY_PREFIX)) {
    const parts = value.split('$');
    return parts.length === 3 && parts[1].length >= 16 && parts[2].length >= 64;
  }
  return false;
}

export function hashPasswordScrypt(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('base64url');
  const derived = crypto.scryptSync(plainPassword, salt, SCRYPT2_KEYLEN).toString('base64url');
  return `${SCRYPT2_PREFIX}${salt}$${derived}`;
}

function timingSafeStringEquals(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf-8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf-8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

/**
 * Verifies a plaintext password against a stored pin_hash.
 * - Supports compact `scrypt2$<salt_b64url>$<hash_b64url>` (74 chars, fits VARCHAR(100)).
 * - Supports legacy `scrypt$<salt_hex>$<hash_hex>` (168 chars).
 * - Supports legacy plaintext strings in constant time and signals `needsUpgrade: true`
 *   so the caller transparently upgrades the row to `scrypt2$` on login.
 */
export function verifyPasswordWithUpgrade(
  plainPassword: string,
  storedValue: string | null | undefined
): { valid: boolean; needsUpgrade: boolean } {
  if (!plainPassword || !storedValue || typeof storedValue !== 'string') {
    return { valid: false, needsUpgrade: false };
  }

  if (storedValue.startsWith(SCRYPT2_PREFIX) && isScryptHash(storedValue)) {
    try {
      const [, salt, storedB64] = storedValue.split('$');
      const derived = crypto.scryptSync(plainPassword, salt, SCRYPT2_KEYLEN);
      const storedBuf = Buffer.from(storedB64, 'base64url');
      if (derived.length !== storedBuf.length) {
        return { valid: false, needsUpgrade: false };
      }
      return { valid: crypto.timingSafeEqual(derived, storedBuf), needsUpgrade: false };
    } catch {
      return { valid: false, needsUpgrade: false };
    }
  }

  if (storedValue.startsWith(SCRYPT_LEGACY_PREFIX) && isScryptHash(storedValue)) {
    try {
      const [, salt, storedHex] = storedValue.split('$');
      const derived = crypto.scryptSync(plainPassword, salt, SCRYPT_LEGACY_KEYLEN);
      const storedBuf = Buffer.from(storedHex, 'hex');
      if (derived.length !== storedBuf.length) {
        return { valid: false, needsUpgrade: false };
      }
      return { valid: crypto.timingSafeEqual(derived, storedBuf), needsUpgrade: false };
    } catch {
      return { valid: false, needsUpgrade: false };
    }
  }

  // Legacy plaintext comparison (transparent migration path for existing accounts)
  const valid = timingSafeStringEquals(plainPassword, storedValue);
  return { valid, needsUpgrade: valid };
}

export function getConfiguredProvisionalPassword(): string {
  const envPass = String(process.env.PROVISIONAL_INITIAL_PASSWORD || '').trim();
  return envPass || 'Bertuol@2026';
}

export function verifyOptionalAdminBootstrapPasscode(plainPassword: string): boolean {
  const configured = String(process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();
  if (!configured || configured.length < 8) return false;
  return timingSafeStringEquals(plainPassword, configured);
}

// ----------------------------------------------------------------------------
// 2. Signed Session Tokens (HMAC-SHA256)
// ----------------------------------------------------------------------------

export interface StaffSessionPayload {
  kind: 'staff';
  userId: string;
  email: string;
  name: string;
  role: string;
  clinicId: number;
  allowedClinicIds: number[];
  dentistId?: number | null;
  mustChangePassword?: boolean;
  iat: number;
  exp: number;
}

export interface PatientSessionPayload {
  kind: 'patient';
  patientId: string;
  phone: string;
  name: string;
  clinicId: number;
  iat: number;
  exp: number;
}

export type SessionPayload = StaffSessionPayload | PatientSessionPayload;

export function createSignedSessionToken<T extends Omit<StaffSessionPayload, 'iat' | 'exp'> | Omit<PatientSessionPayload, 'iat' | 'exp'>>(
  payload: T,
  ttlSeconds: number
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'BFS' })).toString('base64url');
  const bodyB64 = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const signingInput = `${headerB64}.${bodyB64}`;
  const sigB64 = crypto
    .createHmac('sha256', getSessionSecret())
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${sigB64}`;
}

export function verifySignedSessionToken<T extends SessionPayload>(
  token: string | null | undefined,
  expectedKind?: 'staff' | 'patient'
): T | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, bodyB64, sigB64] = parts;
  if (!headerB64 || !bodyB64 || !sigB64) return null;

  try {
    const signingInput = `${headerB64}.${bodyB64}`;
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(signingInput)
      .digest();
    const providedSig = Buffer.from(sigB64, 'base64url');

    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    const payload = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf-8')) as T;
    if (!payload || typeof payload !== 'object') return null;
    if (expectedKind && payload.kind !== expectedKind) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------
// 3. Cookie Helpers (HttpOnly; Secure; SameSite=None; Partitioned)
// ----------------------------------------------------------------------------

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header || typeof header !== 'string') return out;

  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function appendSetCookieHeader(res: Response, cookieStr: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieStr]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieStr]);
  }
}

export function setSessionCookie(
  res: Response,
  cookieName: string,
  token: string,
  maxAgeSeconds: number
): void {
  const cookieParts = [
    `${cookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ];
  appendSetCookieHeader(res, cookieParts.join('; '));
}

export function clearSessionCookie(res: Response, cookieName: string): void {
  const cookieParts = [
    `${cookieName}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ];
  appendSetCookieHeader(res, cookieParts.join('; '));
}

// ----------------------------------------------------------------------------
// 4. Session Extraction, CSRF Protection & Express RBAC Middlewares
// ----------------------------------------------------------------------------

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  if (!authHeader.toLowerCase().startsWith('bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

export function extractStaffSession(
  req: Request
): { session: StaffSessionPayload; via: 'bearer' | 'cookie'; token: string } | null {
  const bearer = extractBearerToken(req);
  if (bearer) {
    const parsed = verifySignedSessionToken<StaffSessionPayload>(bearer, 'staff');
    if (parsed) return { session: parsed, via: 'bearer', token: bearer };
  }

  const cookies = parseCookies(req);
  const cookieToken = cookies[STAFF_SESSION_COOKIE];
  if (cookieToken) {
    const parsed = verifySignedSessionToken<StaffSessionPayload>(cookieToken, 'staff');
    if (parsed) return { session: parsed, via: 'cookie', token: cookieToken };
  }

  return null;
}

export function extractPatientSession(
  req: Request
): { session: PatientSessionPayload; via: 'bearer' | 'cookie'; token: string } | null {
  const bearer = extractBearerToken(req);
  if (bearer) {
    const parsed = verifySignedSessionToken<PatientSessionPayload>(bearer, 'patient');
    if (parsed) return { session: parsed, via: 'bearer', token: bearer };
  }

  const cookies = parseCookies(req);
  const cookieToken = cookies[PATIENT_SESSION_COOKIE];
  if (cookieToken) {
    const parsed = verifySignedSessionToken<PatientSessionPayload>(cookieToken, 'patient');
    if (parsed) return { session: parsed, via: 'cookie', token: cookieToken };
  }

  return null;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function verifyCsrfForCookieMutation(req: Request): boolean {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) return true;

  // Custom header set by our frontend fetch wrapper (cannot be set cross-origin without CORS preflight)
  const requestedWith = String(req.headers['x-requested-with'] || '').trim();
  if (requestedWith) return true;

  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  const originHeader = String(req.headers.origin || '').trim();
  if (originHeader) {
    try {
      const parsedOrigin = new URL(originHeader);
      if (parsedOrigin.host.toLowerCase() === hostHeader) return true;
    } catch {
      return false;
    }
    return false;
  }

  const refererHeader = String(req.headers.referer || '').trim();
  if (refererHeader) {
    try {
      const parsedReferer = new URL(refererHeader);
      if (parsedReferer.host.toLowerCase() === hostHeader) return true;
    } catch {
      return false;
    }
    return false;
  }

  return false;
}

export interface AuthenticatedRequest extends Request {
  staffSession?: StaffSessionPayload;
  patientSession?: PatientSessionPayload;
}

export function requireStaffAuth(options?: { allowPasswordResetOnly?: boolean }) {
  return (req: Request, res: Response, next: NextFunction) => {
    const extracted = extractStaffSession(req);
    if (!extracted) {
      return res.status(401).json({
        success: false,
        error: 'Sessão expirada ou não autenticada. Faça login novamente.',
      });
    }

    if (extracted.via === 'cookie' && !verifyCsrfForCookieMutation(req)) {
      return res.status(403).json({
        success: false,
        error: 'Origem da requisição não autorizada.',
      });
    }

    if (extracted.session.mustChangePassword && !options?.allowPasswordResetOnly) {
      return res.status(403).json({
        success: false,
        error: 'É necessário cadastrar uma nova senha pessoal antes de continuar.',
        mustChangePassword: true,
      });
    }

    (req as AuthenticatedRequest).staffSession = extracted.session;
    return next();
  };
}

export function requireStaffRoles(allowedRoles: Iterable<string>) {
  const allowedSet = new Set(Array.from(allowedRoles, (r) => r.toLowerCase()));
  return (req: Request, res: Response, next: NextFunction) => {
    const baseMiddleware = requireStaffAuth();
    baseMiddleware(req, res, () => {
      const session = (req as AuthenticatedRequest).staffSession;
      if (!session || !allowedSet.has(String(session.role || '').toLowerCase())) {
        return res.status(403).json({
          success: false,
          error: 'Permissão insuficiente para executar esta operação.',
        });
      }
      return next();
    });
  };
}

// ----------------------------------------------------------------------------
// 5. Rate Limiting (Sliding Window in Memory) & Security Headers
// ----------------------------------------------------------------------------

interface RateLimitOptions {
  windowMs: number;
  maxAttempts: number;
  message?: string;
  keyPrefix?: string;
}

export function createRateLimiter(options: RateLimitOptions) {
  const { windowMs, maxAttempts, message, keyPrefix = 'rl' } = options;
  const buckets = new Map<string, number[]>();

  // Periodic cleanup to keep memory bounded
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
  }, Math.max(60_000, windowMs));
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return (req: Request, res: Response, next: NextFunction) => {
    const clientIp =
      String(req.ip || req.socket?.remoteAddress || 'unknown')
        .replace(/^::ffff:/, '')
        .trim() || 'unknown';
    const key = `${keyPrefix}:${clientIp}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    const prev = buckets.get(key) || [];
    const recent = prev.filter((ts) => ts > cutoff);

    if (recent.length >= maxAttempts) {
      const oldestInWindow = recent[0] || now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        success: false,
        error:
          message ||
          `Muitas tentativas em sequência. Aguarde ${retryAfterSeconds}s e tente novamente.`,
      });
    }

    recent.push(now);
    buckets.set(key, recent);
    return next();
  };
}

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Preserve camera (totem QR scanner) and microphone (audio messages) on same origin
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(self), microphone=(self)');
  // Note: X-Frame-Options is intentionally omitted to support embedded preview iframes.
  next();
}

// ----------------------------------------------------------------------------
// 6. Safe Identifier Validation (prevents PostgREST filter injection)
// ----------------------------------------------------------------------------

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | null | undefined): boolean {
  return Boolean(value && typeof value === 'string' && UUID_REGEX.test(value.trim()));
}

export function isSafeEmailLookup(value: string | null | undefined): boolean {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.includes('@') && trimmed.length <= 254 && !/[(),\\]/.test(trimmed);
}
