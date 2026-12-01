import crypto from 'node:crypto';

export interface AdminClaims {
  sub: 'admin';
  exp: number;
  jti: string;
}

export interface AuthService {
  login(username: string, password: string): { token: string; expiresAt: number } | null;
  verify(token: string | undefined): AdminClaims | null;
  revoke(token: string | undefined): void;
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sign(body: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(body).digest('base64url');
}

export function createAuth(options: {
  username: string;
  password: string;
  secret: string;
  ttlMs?: number;
}): AuthService {
  const ttlMs = options.ttlMs ?? 8 * 60 * 60 * 1000;
  const active = new Map<string, number>();

  return {
    login(username, password) {
      const validUser = safeEqual(username.trim(), options.username);
      const validPass = safeEqual(password, options.password);
      if (!validUser || !validPass) return null;

      const expiresAt = Date.now() + ttlMs;
      const payload: AdminClaims = { sub: 'admin', exp: expiresAt, jti: crypto.randomUUID() };
      const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const token = `${body}.${sign(body, options.secret)}`;
      active.set(token, expiresAt);
      return { token, expiresAt };
    },

    verify(token) {
      if (!token) return null;
      for (const [key, expiry] of active) if (expiry <= Date.now()) active.delete(key);
      if (!active.has(token)) return null;
      const [body, signature, extra] = token.split('.');
      if (!body || !signature || extra) return null;
      if (!safeEqual(signature, sign(body, options.secret))) return null;
      try {
        const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AdminClaims;
        if (
          claims.sub !== 'admin' ||
          typeof claims.jti !== 'string' ||
          !Number.isFinite(claims.exp) ||
          claims.exp <= Date.now()
        )
          return null;
        return claims;
      } catch {
        return null;
      }
    },
    revoke(token) {
      if (token) active.delete(token);
    },
  };
}

export function bearerToken(header: string | undefined): string | undefined {
  if (!header?.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}
