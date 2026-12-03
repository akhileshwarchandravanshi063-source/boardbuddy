import type { BoardSummary, PublicUser } from '../../shared/types';
import { createSession, destroySession, getUser, hashPassword, verifyPassword } from './auth';
import { sql } from './db';
import { error, json, rateLimiter, readJson, str } from './http';
import { notifyBoardDeleted } from './ws';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const authLimit = rateLimiter(20, 15 * 60_000);

function newBoardCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

function toSummary(r: any): BoardSummary {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    isOwner: r.is_owner,
    ownerName: r.owner_name,
    elementCount: Number(r.element_count ?? 0),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

async function boardSummary(where: { code?: string; id?: string }, userId: string) {
  const rows = await sql`
    SELECT b.id, b.code, b.name, b.owner_id = ${userId} AS is_owner, u.name AS owner_name,
           b.created_at, b.updated_at,
           (SELECT count(*)::int FROM elements e WHERE e.board_id = b.id) AS element_count
    FROM boards b JOIN users u ON u.id = b.owner_id
    WHERE ${where.code ? sql`b.code = ${where.code}` : sql`b.id = ${where.id ?? ''}`}`;
  return rows[0] ? toSummary(rows[0]) : null;
}

const validName = (name: string) => name.length >= 1 && name.length <= 60;

export async function handleApi(req: Request, url: URL, ip: string): Promise<Response> {
  const { pathname: path } = url;
  const method = req.method;

  // Every write must be JSON, which a cross-site form cannot send (basic CSRF protection).
  if (method !== 'GET' && !req.headers.get('content-type')?.startsWith('application/json')) {
    return error(415, 'Expected a JSON request');
  }

  // ---- Accounts ----------------------------------------------------------
  if (path === '/api/auth/signup' && method === 'POST') {
    if (!authLimit(ip)) return error(429, 'Too many attempts. Try again in a few minutes.');
    const body = await readJson(req);
    const name = str(body.name);
    const email = str(body.email).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    if (!validName(name)) return error(400, 'Please enter your name (up to 60 characters).');
    if (!EMAIL.test(email) || email.length > 200) return error(400, 'Please enter a valid email address.');
    if (password.length < 8 || password.length > 200) return error(400, 'Password must be at least 8 characters.');

    const existing = await sql`SELECT 1 FROM users WHERE email = ${email}`;
    if (existing.length) return error(409, 'An account with this email already exists. Try logging in.');
    const [user] = await sql`
      INSERT INTO users (name, email, password_hash) VALUES (${name}, ${email}, ${await hashPassword(password)})
      RETURNING id, name, email`;
    const cookie = await createSession(user.id);
    return json({ user }, 201, { 'Set-Cookie': cookie });
  }

  if (path === '/api/auth/login' && method === 'POST') {
    if (!authLimit(ip)) return error(429, 'Too many attempts. Try again in a few minutes.');
    const body = await readJson(req);
    const email = str(body.email).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const [row] = await sql`SELECT id, name, email, password_hash FROM users WHERE email = ${email}`;
    if (!row || !(await verifyPassword(password, row.password_hash))) {
      return error(401, 'Wrong email or password.');
    }
    const user: PublicUser = { id: row.id, name: row.name, email: row.email };
    return json({ user }, 200, { 'Set-Cookie': await createSession(user.id) });
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': await destroySession(req) });
  }

  if (path === '/api/auth/me' && method === 'GET') {
    return json({ user: await getUser(req) });
  }

  // ---- Boards (signed-in only) ------------------------------------------
  if (!path.startsWith('/api/boards')) return error(404, 'Not found');
  const user = await getUser(req);
  if (!user) return error(401, 'Please log in.');

  if (path === '/api/boards' && method === 'GET') {
    const rows = await sql`
      SELECT b.id, b.code, b.name, b.owner_id = ${user.id} AS is_owner, u.name AS owner_name,
             b.created_at, b.updated_at,
             (SELECT count(*)::int FROM elements e WHERE e.board_id = b.id) AS element_count
      FROM board_members m
      JOIN boards b ON b.id = m.board_id
      JOIN users u ON u.id = b.owner_id
      WHERE m.user_id = ${user.id}
      ORDER BY b.updated_at DESC`;
    return json({ boards: rows.map(toSummary) });
  }

  if (path === '/api/boards' && method === 'POST') {
    const name = str((await readJson(req)).name) || 'Untitled board';
    if (!validName(name)) return error(400, 'Board names can be up to 60 characters.');
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newBoardCode();
      try {
        const [board] = await sql`
          INSERT INTO boards (code, name, owner_id) VALUES (${code}, ${name}, ${user.id}) RETURNING id`;
        await sql`INSERT INTO board_members (board_id, user_id) VALUES (${board.id}, ${user.id})`;
        return json({ board: await boardSummary({ id: board.id }, user.id) }, 201);
      } catch (err) {
        if (attempt === 4) throw err; // retry only in the rare case the code was taken
      }
    }
  }

  // Opening a board's link (or typing its code) makes you a member.
  if (path === '/api/boards/join' && method === 'POST') {
    const code = str((await readJson(req)).code).toLowerCase();
    const board = code ? await boardSummary({ code }, user.id) : null;
    if (!board) return error(404, 'No board found with that code.');
    await sql`
      INSERT INTO board_members (board_id, user_id) VALUES (${board.id}, ${user.id})
      ON CONFLICT DO NOTHING`;
    return json({ board });
  }

  const match = path.match(/^\/api\/boards\/([0-9a-f-]{36})$/);
  if (match) {
    const id = match[1]!;
    const board = await boardSummary({ id }, user.id);
    const [member] = await sql`SELECT 1 FROM board_members WHERE board_id = ${id} AND user_id = ${user.id}`;
    if (!board || !member) return error(404, 'Board not found.');

    if (method === 'PATCH') {
      if (!board.isOwner) return error(403, 'Only the owner can rename this board.');
      const name = str((await readJson(req)).name);
      if (!validName(name)) return error(400, 'Board names must be 1–60 characters.');
      await sql`UPDATE boards SET name = ${name}, updated_at = now() WHERE id = ${id}`;
      return json({ board: { ...board, name } });
    }

    if (method === 'DELETE') {
      if (board.isOwner) {
        notifyBoardDeleted(id);
        await sql`DELETE FROM boards WHERE id = ${id}`;
        return json({ result: 'deleted' });
      }
      await sql`DELETE FROM board_members WHERE board_id = ${id} AND user_id = ${user.id}`;
      return json({ result: 'left' });
    }
  }

  return error(404, 'Not found');
}
