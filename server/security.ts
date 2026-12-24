import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs';
import { promises as fsPromises } from 'fs';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { pipeline } from 'stream/promises';
import net from 'net';
import type { Request, Response, NextFunction } from 'express';

const execFileAsync = promisify(execFile);
const scryptAsync = promisify(crypto.scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number
) => Promise<Buffer>;

// ---------------------- PASSWORD HASHING (async scrypt) ----------------------
const SCRYPT_KEYLEN = 64;
const SCRYPT_PREFIX = 'scrypt$';

export function isScryptHash(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.startsWith(SCRYPT_PREFIX);
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN);
  return `${SCRYPT_PREFIX}${salt}$${derived.toString('hex')}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

export async function verifyPasswordAsync(password: string, stored: string): Promise<boolean> {
  if (!password || !stored || typeof password !== 'string' || typeof stored !== 'string') {
    return false;
  }
  if (isScryptHash(stored)) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    try {
      const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN);
      const expected = Buffer.from(expectedHex, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  // Legacy plaintext compatibility check (callers immediately re-hash with scrypt on success)
  return timingSafeEqualString(password, stored);
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!password || !stored || typeof password !== 'string' || typeof stored !== 'string') {
    return false;
  }
  if (isScryptHash(stored)) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    try {
      const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
      const expected = Buffer.from(expectedHex, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  // Legacy plaintext compatibility check (callers immediately re-hash with scrypt on success)
  return timingSafeEqualString(password, stored);
}

export function timingSafeEqualString(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against dummy buffer to keep timing uniform
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

// ---------------------- SESSION TOKENS (MULTI-DEVICE + REVOCATION) ----------------------
const DEFAULT_SESSION_TTL_HOURS = 24;
const MAX_ACTIVE_SESSIONS = 25;

export interface SessionRecord {
  tokenHash: string;
  expiresAt: number;
  createdAt: number;
}

export function getSessionTtlMs(): number {
  const raw = Number(process.env.SESSION_TTL_HOURS || DEFAULT_SESSION_TTL_HOURS);
  const hours = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 24 * 30) : DEFAULT_SESSION_TTL_HOURS;
  return hours * 60 * 60 * 1000;
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function generateSessionToken(): { token: string; tokenHash: string; expiresAt: number; createdAt: number } {
  const token = `sd_${crypto.randomBytes(32).toString('hex')}`;
  const createdAt = Date.now();
  return {
    token,
    tokenHash: hashSessionToken(token),
    expiresAt: createdAt + getSessionTtlMs(),
    createdAt
  };
}

export function pruneExpiredSessions(sessions: SessionRecord[] | undefined | null, now = Date.now()): SessionRecord[] {
  if (!Array.isArray(sessions)) return [];
  return sessions.filter(
    (s) =>
      s &&
      typeof s.tokenHash === 'string' &&
      s.tokenHash.length === 64 &&
      typeof s.expiresAt === 'number' &&
      Number.isFinite(s.expiresAt) &&
      now <= s.expiresAt
  );
}

export function addSessionRecord(
  sessions: SessionRecord[] | undefined | null,
  record: SessionRecord
): SessionRecord[] {
  const active = pruneExpiredSessions(sessions);
  active.push(record);
  if (active.length > MAX_ACTIVE_SESSIONS) {
    active.sort((a, b) => b.createdAt - a.createdAt);
    return active.slice(0, MAX_ACTIVE_SESSIONS);
  }
  return active;
}

export function revokeSessionToken(
  sessions: SessionRecord[] | undefined | null,
  token: string | undefined | null
): { sessions: SessionRecord[]; removed: boolean } {
  const active = pruneExpiredSessions(sessions);
  if (!token) return { sessions: active, removed: false };
  const targetHash = hashSessionToken(token);
  const next = active.filter((s) => !timingSafeEqualString(s.tokenHash, targetHash));
  return { sessions: next, removed: next.length !== active.length };
}

export function isSessionTokenInList(
  provided: string | undefined | null,
  sessions: SessionRecord[] | undefined | null,
  now = Date.now()
): boolean {
  if (!provided || !Array.isArray(sessions) || sessions.length === 0) return false;
  const providedHash = hashSessionToken(provided);
  let matched = false;
  for (const s of sessions) {
    if (!s || typeof s.tokenHash !== 'string') continue;
    if (typeof s.expiresAt !== 'number' || !Number.isFinite(s.expiresAt) || now > s.expiresAt) {
      continue;
    }
    if (timingSafeEqualString(providedHash, s.tokenHash)) {
      matched = true;
    }
  }
  return matched;
}

export function isSessionTokenValid(
  provided: string | undefined | null,
  storedToken: string | undefined | null,
  expiresAt?: number
): boolean {
  if (!provided || !storedToken) return false;
  // Strictly require a valid, finite, non-expired timestamp (reject legacy tokens without expiry)
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || Date.now() > expiresAt) {
    return false;
  }
  return timingSafeEqualString(provided, storedToken);
}

// ---------------------- CLIENT IP & RATE LIMITING ----------------------
export function getSafeClientIp(req: Request): string {
  // Only trust X-Forwarded-For indirectly through Express req.ip when TRUST_PROXY is explicitly configured.
  const trustProxy = process.env.TRUST_PROXY;
  if (trustProxy && trustProxy !== '0' && trustProxy !== 'false') {
    return req.ip || req.socket.remoteAddress || 'unknown';
  }
  return req.socket.remoteAddress || req.ip || 'unknown';
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  message: string;
  skip?: (req: Request) => boolean;
  skipSuccessfulRequests?: boolean;
  keyPrefix?: string;
  keyGenerator?: (req: Request) => string;
}) {
  const store = new Map<string, { count: number; resetTime: number }>();

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of store.entries()) {
      if (now > v.resetTime) store.delete(k);
    }
  }, Math.min(options.windowMs, 300_000));
  if (typeof timer.unref === 'function') timer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    if (options.skip && options.skip(req)) return next();

    const baseKey = options.keyGenerator ? options.keyGenerator(req) : getSafeClientIp(req);
    const key = options.keyPrefix ? `${options.keyPrefix}:${baseKey}` : baseKey;
    const now = Date.now();
    let entry = store.get(key);

    if (!entry || now > entry.resetTime) {
      entry = { count: 1, resetTime: now + options.windowMs };
      store.set(key, entry);
    } else {
      entry.count++;
      if (entry.count > options.max) {
        const retryAfterSec = Math.max(1, Math.ceil((entry.resetTime - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({ error: options.message });
      }
    }

    if (options.skipSuccessfulRequests) {
      const trackedEntry = entry;
      let refunded = false;
      const refund = () => {
        if (refunded) return;
        refunded = true;
        if (res.statusCode >= 200 && res.statusCode < 400) {
          trackedEntry.count = Math.max(0, trackedEntry.count - 1);
          if (trackedEntry.count === 0 && store.get(key) === trackedEntry) {
            store.delete(key);
          }
        }
      };
      res.once('finish', refund);
    }

    return next();
  };
}

// ---------------------- SAFE TAR / GZIP HELPERS (NO SHELL) ----------------------
export async function runTar(
  args: string[],
  options: { maxBuffer?: number; encoding?: BufferEncoding | 'buffer' } = {}
): Promise<{ stdout: string; stderr: string }> {
  const result = await execFileAsync('tar', args, {
    encoding: options.encoding || 'utf8',
    maxBuffer: options.maxBuffer || 50 * 1024 * 1024
  });
  return {
    stdout: typeof result.stdout === 'string' ? result.stdout : result.stdout.toString('utf8'),
    stderr: typeof result.stderr === 'string' ? result.stderr : result.stderr.toString('utf8')
  };
}

export async function gunzipToFile(gzPath: string, destTarPath: string): Promise<void> {
  const proc = spawn('gzip', ['-dc', '--', gzPath], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  proc.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });
  const exitPromise = new Promise<void>((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `gzip -dc exited with code ${code}`));
    });
  });
  const writeStream = fs.createWriteStream(destTarPath);
  await Promise.all([pipeline(proc.stdout!, writeStream), exitPromise]);
}

export async function gzipFromFile(srcTarPath: string, destGzPath: string): Promise<void> {
  const tmpDest = `${destGzPath}.tmp.${process.pid}.${Date.now()}`;
  const proc = spawn('gzip', ['-c', '--', srcTarPath], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  proc.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });
  const exitPromise = new Promise<void>((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `gzip -c exited with code ${code}`));
    });
  });
  const writeStream = fs.createWriteStream(tmpDest);
  try {
    await Promise.all([pipeline(proc.stdout!, writeStream), exitPromise]);
    await fsPromises.rename(tmpDest, destGzPath);
  } catch (err) {
    await fsPromises.unlink(tmpDest).catch(() => {});
    throw err;
  }
}

export function resolveSafeChildPath(baseDir: string, entryName: string): string | null {
  if (!entryName || typeof entryName !== 'string') return null;
  if (entryName.includes('\0')) return null;
  const normalized = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, normalized);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

// ---------------------- SAFE PROXY URL VALIDATION (SSRF + DNS + REDIRECTS) ----------------------
export function isPrivateOrLoopbackIp(ip: string): boolean {
  const lower = ip.toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:') || lower.startsWith('ff')) {
    return true;
  }
  // IPv6-mapped IPv4 (dotted or hex form)
  const mappedDotted = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  const mappedHex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  let ipv4 = mappedDotted ? mappedDotted[1] : lower;
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
  }
  if (net.isIPv4(ipv4)) {
    const [a, b] = ipv4.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true; // Multicast & reserved
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  }
  return false;
}

export function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return false;
    }
    if (net.isIP(host) && isPrivateOrLoopbackIp(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface ValidatedExternalUrl {
  ok: boolean;
  url?: string;
  hostname?: string;
  port?: number;
  resolvedIp?: string;
  error?: string;
}

export async function resolveAndValidateExternalHttpUrl(rawUrl: string): Promise<ValidatedExternalUrl> {
  if (!isSafeExternalHttpUrl(rawUrl)) {
    return { ok: false, error: 'Blocked unsafe or disallowed URL' };
  }
  try {
    const parsed = new URL(rawUrl);
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
    const port = parsed.port ? Number(parsed.port) : (parsed.protocol === 'https:' ? 443 : 80);

    if (net.isIP(hostname)) {
      if (isPrivateOrLoopbackIp(hostname)) {
        return { ok: false, error: 'Blocked private or loopback IP' };
      }
      return { ok: true, url: parsed.toString(), hostname, port, resolvedIp: hostname };
    }

    const addresses = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!addresses || addresses.length === 0) {
      return { ok: false, error: 'Host could not be resolved' };
    }
    for (const addr of addresses) {
      if (isPrivateOrLoopbackIp(addr.address)) {
        return { ok: false, error: 'Host resolved to private or internal address' };
      }
    }
    // Prefer IPv4 address for curl --resolve reliability when available
    const preferred = addresses.find((a) => a.family === 4) || addresses[0];
    return {
      ok: true,
      url: parsed.toString(),
      hostname,
      port,
      resolvedIp: preferred.address
    };
  } catch {
    return { ok: false, error: 'Failed to resolve or validate URL' };
  }
}

export function sanitizeDownloadFilename(rawName: string, fallback: string): string {
  const base = path.basename(String(rawName || fallback));
  const cleaned = base.replace(/[^\w.\-]/g, '_');
  return cleaned || fallback;
}
