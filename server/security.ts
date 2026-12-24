import crypto from 'crypto';
import fs from 'fs';
import { promises as fsPromises } from 'fs';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { pipeline } from 'stream/promises';
import net from 'net';
import type { Request, Response, NextFunction } from 'express';

const execFileAsync = promisify(execFile);

// ---------------------- PASSWORD HASHING (scrypt) ----------------------
const SCRYPT_KEYLEN = 64;
const SCRYPT_PREFIX = 'scrypt$';

export function isScryptHash(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.startsWith(SCRYPT_PREFIX);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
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

// ---------------------- SESSION TOKENS ----------------------
const DEFAULT_SESSION_TTL_HOURS = 24;

export function getSessionTtlMs(): number {
  const raw = Number(process.env.SESSION_TTL_HOURS || DEFAULT_SESSION_TTL_HOURS);
  const hours = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 24 * 30) : DEFAULT_SESSION_TTL_HOURS;
  return hours * 60 * 60 * 1000;
}

export function generateSessionToken(): { token: string; expiresAt: number } {
  return {
    token: `sd_${crypto.randomBytes(32).toString('hex')}`,
    expiresAt: Date.now() + getSessionTtlMs()
  };
}

export function isSessionTokenValid(
  provided: string | undefined | null,
  storedToken: string | undefined | null,
  expiresAt?: number
): boolean {
  if (!provided || !storedToken) return false;
  if (expiresAt && typeof expiresAt === 'number' && Date.now() > expiresAt) {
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
  keyPrefix?: string;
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

    const ip = getSafeClientIp(req);
    const key = options.keyPrefix ? `${options.keyPrefix}:${ip}` : ip;
    const now = Date.now();
    const entry = store.get(key);

    if (!entry || now > entry.resetTime) {
      store.set(key, { count: 1, resetTime: now + options.windowMs });
      return next();
    }

    entry.count++;
    if (entry.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetTime - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ error: options.message });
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
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, normalized);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

// ---------------------- SAFE PROXY URL VALIDATION ----------------------
function isPrivateOrLoopbackIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return true;
  const mappedMatch = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  const ipv4 = mappedMatch ? mappedMatch[1] : ip;
  if (net.isIPv4(ipv4)) {
    const [a, b] = ipv4.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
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

export function sanitizeDownloadFilename(rawName: string, fallback: string): string {
  const base = path.basename(String(rawName || fallback));
  const cleaned = base.replace(/[^\w.\-]/g, '_');
  return cleaned || fallback;
}
