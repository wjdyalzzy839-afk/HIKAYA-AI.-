import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { getEnvConfig } from './envConfig.ts';
import type { SecurityAuditEvent } from './types.ts';

interface StoredAdminCredential {
  salt: string;
  hash: string;
  claimedAt: string;
}

export const DEFAULT_WORKSPACE_ID = 'default-workspace';

export class SecurityAuditLogger {
  private readonly logPath: string;
  private events: SecurityAuditEvent[] = [];

  constructor(logPath = path.join('data', 'security_audit.jsonl')) {
    this.logPath = path.resolve(logPath);
    this.loadRecent();
  }

  private loadRecent(): void {
    try {
      if (!fs.existsSync(this.logPath)) return;
      const lines = fs
        .readFileSync(this.logPath, 'utf-8')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const recent = lines.slice(-120).reverse();
      this.events = recent
        .map((line) => {
          try {
            return JSON.parse(line) as SecurityAuditEvent;
          } catch {
            return null;
          }
        })
        .filter((x): x is SecurityAuditEvent => x !== null);
    } catch {
      this.events = [];
    }
  }

  record(entry: Omit<SecurityAuditEvent, 'id' | 'timestamp'>): SecurityAuditEvent {
    const cleanMeta = entry.meta
      ? Object.fromEntries(
          Object.entries(entry.meta).filter(
            ([k]) => !/key|secret|passcode|password|token|ciphertext/i.test(k),
          ),
        )
      : undefined;

    const event: SecurityAuditEvent = {
      id: `sec-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
      action: entry.action,
      outcome: entry.outcome,
      actor: entry.actor,
      workspaceId: entry.workspaceId,
      targetId: entry.targetId,
      details: entry.details,
      meta: cleanMeta,
    };

    this.events.unshift(event);
    this.events = this.events.slice(0, 150);

    try {
      fs.mkdirSync(path.dirname(this.logPath), { recursive: true });
      fs.appendFileSync(this.logPath, `${JSON.stringify(event)}\n`, {
        encoding: 'utf-8',
        mode: 0o600,
      });
    } catch {
      // Ignore write failures in read-only containers
    }

    return event;
  }

  list(limit = 50): SecurityAuditEvent[] {
    return this.events.slice(0, Math.max(1, Math.min(150, limit)));
  }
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
    return this.issueToken('admin', DEFAULT_WORKSPACE_ID);
  }

  verifyAndIssueToken(passcode: string, workspaceId = DEFAULT_WORKSPACE_ID): string {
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
      return this.issueToken('admin', sanitizeWorkspaceId(workspaceId));
    }

    if (!this.credential) {
      throw new Error('لم يتم تعيين كلمة مرور المسؤول بعد؛ أنشئها أولاً.');
    }

    const derived = crypto.scryptSync(clean, this.credential.salt, 64);
    const expected = Buffer.from(this.credential.hash, 'hex');
    if (derived.length !== expected.length || !crypto.timingSafeEqual(derived, expected)) {
      throw new Error('كلمة مرور المسؤول غير صحيحة.');
    }
    return this.issueToken('admin', sanitizeWorkspaceId(workspaceId));
  }

  issueToken(role: 'admin' | 'member', workspaceId = DEFAULT_WORKSPACE_ID): string {
    const { appSessionSecret } = getEnvConfig();
    const payload = {
      role,
      workspaceId: sanitizeWorkspaceId(workspaceId),
      jti: crypto.randomBytes(12).toString('hex'),
      exp: Date.now() + 12 * 60 * 60 * 1000,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', appSessionSecret).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  }

  verifyToken(token: string): { valid: boolean; role?: string; workspaceId?: string } {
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
      return {
        valid: true,
        role: payload.role,
        workspaceId: sanitizeWorkspaceId(payload.workspaceId),
      };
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

export function sanitizeWorkspaceId(raw?: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_WORKSPACE_ID;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleaned.length < 3 || cleaned.length > 48) return DEFAULT_WORKSPACE_ID;
  return cleaned;
}

export function resolveCallerContext(
  req: Request,
  authManager: StudioAdminAuthManager,
): {
  isAdmin: boolean;
  workspaceId: string;
  actor: string;
  authenticated: boolean;
} {
  const token = extractBearerToken(req);
  const verified = token ? authManager.verifyToken(token) : { valid: false };
  const headerWs = req.header('x-hikaya-workspace');
  const workspaceId = verified.valid
    ? sanitizeWorkspaceId(verified.workspaceId || headerWs)
    : sanitizeWorkspaceId(headerWs);
  const isAdmin = Boolean(verified.valid && verified.role === 'admin');
  return {
    isAdmin,
    workspaceId,
    authenticated: verified.valid,
    actor: isAdmin ? 'admin' : `workspace:${workspaceId}`,
  };
}

export function canAccessProject(
  projectOwnerWorkspaceId: string | undefined,
  caller: { isAdmin: boolean; workspaceId: string },
): boolean {
  if (caller.isAdmin) return true;
  const owner = sanitizeWorkspaceId(projectOwnerWorkspaceId);
  return owner === caller.workspaceId;
}

export function extractBearerToken(req: Request): string | null {
  const raw = req.header('authorization') || '';
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function createRequireAdminMiddleware(
  authManager: StudioAdminAuthManager,
  securityLogger?: SecurityAuditLogger,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    const verified = token ? authManager.verifyToken(token) : { valid: false };
    if (!verified.valid) {
      securityLogger?.record({
        action: 'admin_auth_denied',
        outcome: 'denied',
        actor: 'anonymous',
        details: `محاولة وصول غير مصرح بها إلى ${req.method} ${req.path}`,
      });
      res.status(401).json({
        error: 'يلزم تسجيل دخول المسؤول (Admin Session) لتنفيذ هذا الإجراء الحساس.',
        authRequired: true,
        authMode: authManager.getAuthMode(),
      });
      return;
    }
    if (verified.role !== 'admin') {
      securityLogger?.record({
        action: 'admin_role_forbidden',
        outcome: 'denied',
        actor: `workspace:${verified.workspaceId || DEFAULT_WORKSPACE_ID}`,
        workspaceId: verified.workspaceId,
        details: `رفض صلاحيات المسؤول لعضو محدود الصلاحيات (${verified.role}) على ${req.method} ${req.path}`,
      });
      res.status(403).json({
        error: 'هذا الإجراء مقتصر على دور المسؤول (Admin) فقط ولا يُسمح به لدور المستخدم/العضو.',
        requiredRole: 'admin',
        currentRole: verified.role,
      });
      return;
    }
    next();
  };
}

export function createRequireAuthIfConfiguredMiddleware(
  authManager: StudioAdminAuthManager,
  securityLogger?: SecurityAuditLogger,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!authManager.isAdminConfigured()) {
      next();
      return;
    }
    const token = extractBearerToken(req);
    const verified = token ? authManager.verifyToken(token) : { valid: false };
    if (!verified.valid) {
      securityLogger?.record({
        action: 'mutation_auth_denied',
        outcome: 'denied',
        actor: 'anonymous',
        details: `رفض تعديل محمي بدون رمز جلسة صالح: ${req.method} ${req.path}`,
      });
      res.status(401).json({
        error: 'هذه العملية محمية: يرجى تسجيل الدخول أولاً باستخدام رمز الجلسة (Bearer Token).',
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

function isPrivateOrLoopbackIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function validateExternalHttpUrl(
  rawUrl: string,
  options?: { allowLoopback?: boolean },
): { valid: boolean; parsed?: URL; reason?: string } {
  const clean = (rawUrl || '').trim();
  if (!clean) {
    return { valid: false, reason: 'الرابط فارغ.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    return { valid: false, reason: 'صيغة الرابط غير صالحة.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'يُسمح فقط ببروتوكول http أو https.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) {
    return { valid: false, reason: 'المضيف مفقود في الرابط.' };
  }

  const isLocalHostName =
    host === 'localhost' || host.endsWith('.local') || host === '::1' || host === '127.0.0.1';
  if (isLocalHostName && !options?.allowLoopback) {
    return { valid: false, reason: 'تم حظر الوصول إلى العناوين المحلية (Loopback) لأسباب أمنية.' };
  }

  if (host === 'metadata.google.internal' || host === '169.254.169.254') {
    return { valid: false, reason: 'تم حظر الوصول إلى عنوان بيانات السحابة الداخلية.' };
  }

  const ipType = net.isIP(host);
  if (ipType === 4 && isPrivateOrLoopbackIPv4(host)) {
    if (!(options?.allowLoopback && host === '127.0.0.1')) {
      return { valid: false, reason: 'تم حظر عناوين الشبكات الخاصة أو الداخلية (SSRF Protection).' };
    }
  }
  if (ipType === 6) {
    const norm = host.toLowerCase();
    if (norm === '::1' || norm.startsWith('fc') || norm.startsWith('fd') || norm.startsWith('fe80')) {
      return { valid: false, reason: 'تم حظر عناوين IPv6 الداخلية أو المحلية.' };
    }
  }

  return { valid: true, parsed };
}

function hasDangerousKeysOrPaths(node: unknown, depth = 0): string | null {
  if (depth > 25 || node === null || node === undefined) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = hasDangerousKeysOrPaths(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof node === 'object') {
    for (const key of Object.getOwnPropertyNames(node)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return `تم رفض الملف لاحتوائه على مفتاح غير آمن (${key}).`;
      }
      const val = (node as Record<string, unknown>)[key];
      if (
        typeof val === 'string' &&
        /fileName|imageUrl|videoUrl|referenceImageUrl|generatedImageUrl/i.test(key) &&
        (val.includes('..') || val.includes('\0') || val.includes('\\'))
      ) {
        return `تم رفض الملف لاحتوائه على مسار ملف غير آمن في الحقل ${key}.`;
      }
      const hit = hasDangerousKeysOrPaths(val, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

export function validateUploadedBackupPayload(
  payload: unknown,
  maxBytes = 10 * 1024 * 1024,
): { valid: boolean; reason?: string } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, reason: 'صيغة الملف المرفوع يجب أن تكون كائن JSON صالحاً.' };
  }
  const serialized = JSON.stringify(payload);
  if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
    return { valid: false, reason: 'تجاوز ملف النسخة الاحتياطية الحد الأقصى المسموح به (10 MB).' };
  }
  const securityHit = hasDangerousKeysOrPaths(payload);
  if (securityHit) {
    return { valid: false, reason: securityHit };
  }
  const obj = payload as Record<string, unknown>;
  if (
    obj.format !== 'HIKAYA-PROJECT-BACKUP-V1' &&
    obj.format !== 'HIKAYA-ENCRYPTED-BACKUP-V2'
  ) {
    return {
      valid: false,
      reason: 'تنسيق النسخة الاحتياطية غير مدعوم (يدعم V1 الموثق أو V2 المشفر AES-256-GCM فقط).',
    };
  }
  return { valid: true };
}
