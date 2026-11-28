import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { getEnvConfig } from './envConfig.ts';

interface StoredAdminCredential {
  salt: string;
  hash: string;
  claimedAt: string;
}

export class StudioAdminAuthManager {
  private readonly credPath: string;
  private credential: StoredAdminCredential | null = null;
  private readonly revokedTokens = new Set<string>();

  constructor(credPath = path.join('data', '.hikaya_admin_auth.json')) {
    this.credPath = path.resolve(credPath);
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(this.credPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.credPath, 'utf-8'));
        if (parsed?.salt && parsed?.hash) {
          this.credential = parsed;
        }
      }
    } catch {
      this.credential = null;
    }
  }

  private persist(): void {
    if (!this.credential) return;
    fs.mkdirSync(path.dirname(this.credPath), { recursive: true });
    const tmp = `${this.credPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.credential, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
    fs.renameSync(tmp, this.credPath);
  }

  hasEnvPasscode(): boolean {
    return Boolean(process.env.HIKAYA_ADMIN_PASSCODE?.trim());
  }

  isAdminConfigured(): boolean {
    return this.hasEnvPasscode() || this.credential !== null;
  }

  getAuthMode(): 'env_passcode' | 'claimed_passcode' | 'unclaimed' {
    if (this.hasEnvPasscode()) return 'env_passcode';
    if (this.credential) return 'claimed_passcode';
    return 'unclaimed';
  }

  claimFirstAdmin(passcode: string): string {
    if (this.isAdminConfigured()) {
      throw new Error('تم إعداد كلمة مرور المسؤول مسبقاً؛ استخدم تسجيل الدخول.');
    }
    const clean = passcode.trim();
    if (clean.length < 8) {
      throw new Error('يجب أن تتكون كلمة مرور المسؤول من 8 أحرف على الأقل.');
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(clean, salt, 64).toString('hex');
    this.credential = {
      salt,
      hash,
      claimedAt: new Date().toISOString(),
    };
    this.persist();
    return this.issueToken('admin');
  }

  verifyAndIssueToken(passcode: string): string {
    const clean = passcode.trim();
    if (!clean) {
      throw new Error('يرجى إدخال كلمة مرور المسؤول.');
    }

    const envPass = process.env.HIKAYA_ADMIN_PASSCODE?.trim();
    if (envPass) {
      const a = crypto.createHash('sha256').update(clean).digest();
      const b = crypto.createHash('sha256').update(envPass).digest();
      if (!crypto.timingSafeEqual(a, b)) {
        throw new Error('كلمة مرور المسؤول غير صحيحة.');
      }
      return this.issueToken('admin');
    }

    if (!this.credential) {
      throw new Error('لم يتم تعيين كلمة مرور المسؤول بعد؛ أنشئها أولاً.');
    }

    const derived = crypto.scryptSync(clean, this.credential.salt, 64);
    const expected = Buffer.from(this.credential.hash, 'hex');
    if (derived.length !== expected.length || !crypto.timingSafeEqual(derived, expected)) {
      throw new Error('كلمة مرور المسؤول غير صحيحة.');
    }
    return this.issueToken('admin');
  }

  issueToken(role: 'admin'): string {
    const { appSessionSecret } = getEnvConfig();
    const payload = {
      role,
      jti: crypto.randomBytes(12).toString('hex'),
      exp: Date.now() + 12 * 60 * 60 * 1000,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', appSessionSecret).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  }

  verifyToken(token: string): { valid: boolean; role?: string } {
    try {
      const [encoded, sig] = token.split('.');
      if (!encoded || !sig) return { valid: false };
      const { appSessionSecret } = getEnvConfig();
      const expected = crypto
        .createHmac('sha256', appSessionSecret)
        .update(encoded)
        .digest('base64url');
      const sigBuf = Buffer.from(sig);
      const expBuf = Buffer.from(expected);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return { valid: false };
      }
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (!payload?.exp || Date.now() > payload.exp) return { valid: false };
      if (payload.jti && this.revokedTokens.has(payload.jti)) return { valid: false };
      return { valid: true, role: payload.role };
    } catch {
      return { valid: false };
    }
  }

  revokeToken(token: string): void {
    try {
      const [encoded] = token.split('.');
      if (!encoded) return;
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (payload?.jti) this.revokedTokens.add(payload.jti);
    } catch {
      // Ignore malformed token on logout
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const raw = req.header('authorization') || '';
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function createRequireAdminMiddleware(authManager: StudioAdminAuthManager) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token || !authManager.verifyToken(token).valid) {
      res.status(401).json({
        error: 'يلزم تسجيل دخول المسؤول (Admin Session) لتنفيذ هذا الإجراء الحساس.',
        authRequired: true,
        authMode: authManager.getAuthMode(),
      });
      return;
    }
    next();
  };
}

export function verifyTrustedOrigin(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  const origin = req.header('origin');
  const referer = req.header('referer');
  const hostHeader = (req.header('x-forwarded-host') || req.header('host') || '').toLowerCase();

  if (!origin && !referer) {
    // Non-browser or same-origin curl/test request without browser Origin header
    next();
    return;
  }

  const candidateUrl = origin || referer || '';
  try {
    const parsed = new URL(candidateUrl);
    const parsedHost = parsed.host.toLowerCase();
    const allowedLocalHosts = new Set([hostHeader, 'localhost:3000', '127.0.0.1:3000']);
    if (hostHeader && (parsedHost === hostHeader || allowedLocalHosts.has(parsedHost))) {
      next();
      return;
    }
  } catch {
    // Invalid origin URL
  }

  res.status(403).json({
    error: 'تم رفض الطلب: مصدر غير موثوق (Untrusted Origin / CSRF protection).',
  });
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  message?: string;
}) {
  const hits = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const list = (hits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (list.length >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((list[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error:
          options.message ||
          `تم تجاوز معدل الطلبات المسموح به. يرجى الانتظار ${retryAfterSec} ثانية ثم إعادة المحاولة.`,
      });
      return;
    }

    list.push(now);
    hits.set(key, list);
    next();
  };
}

export function assertSafeFileWithinDir(baseDir: string, unsafeFileName: string): string {
  const resolvedBase = path.resolve(baseDir);
  const cleanName = path.basename(unsafeFileName);
  if (!cleanName || cleanName !== unsafeFileName) {
    throw new Error('اسم الملف غير صالح أو يحتوي مساراً غير مسموح.');
  }
  const resolvedTarget = path.resolve(resolvedBase, cleanName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('تم حظر المسار لأسباب أمنية (Path Traversal).');
  }
  return resolvedTarget;
}
