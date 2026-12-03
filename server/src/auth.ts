import type { PublicUser } from '../../shared/types';
import { config } from './config';
import { sql } from './db';

const COOKIE = 'bb_session';

function newToken() {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
}

// Only a hash of the session token is stored, so a database leak can't be used to log in.
function hashToken(token: string) {
  return new Bun.CryptoHasher('sha256').update(token).digest('hex');
}

export const hashPassword = (password: string) => Bun.password.hash(password);
export const verifyPassword = (password: string, hash: string) => Bun.password.verify(password, hash);

export async function createSession(userId: string) {
  const token = newToken();
  const expires = new Date(Date.now() + config.sessionDays * 86_400_000);
  await sql`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (${hashToken(token)}, ${userId}, ${expires})`;
  return sessionCookie(token, expires);
}

export async function destroySession(req: Request) {
  const token = readToken(req);
  if (token) await sql`DELETE FROM sessions WHERE token_hash = ${hashToken(token)}`;
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function sessionCookie(token: string, expires: Date) {
  const secure = config.production ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${expires.toUTCString()}${secure}`;
}

function readToken(req: Request): string | null {
  const header = req.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE) return rest.join('=') || null;
  }
  return null;
}

export async function getUser(req: Request): Promise<PublicUser | null> {
  const token = readToken(req);
  if (!token) return null;
  const rows = await sql`
    SELECT u.id, u.name, u.email
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${hashToken(token)} AND s.expires_at > now()`;
  return (rows[0] as PublicUser | undefined) ?? null;
}
