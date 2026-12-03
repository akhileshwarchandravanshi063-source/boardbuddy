import type { Server, ServerWebSocket } from 'bun';
import type { Presence, PublicUser, ServerMessage } from '../../shared/types';
import { getUser } from './auth';
import { parseJson, sql } from './db';
import { error } from './http';
import { isNum, sanitizeElement } from './validate';

export interface WsData {
  cid: string;
  user: PublicUser;
  boardId: string;
  ownerId: string;
  color: string;
}

const CURSOR_COLORS = ['#e03131', '#1971c2', '#2f9e44', '#f08c00', '#9c36b5', '#0c8599', '#e8590c', '#c2255c'];

function colorFor(userId: string) {
  let h = 0;
  for (const ch of userId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CURSOR_COLORS[h % CURSOR_COLORS.length]!;
}

let server: Server<WsData> | null = null;
export const setServer = (s: Server<WsData>) => (server = s);

const topic = (boardId: string) => `board:${boardId}`;
const rooms = new Map<string, Map<string, Presence>>(); // boardId -> connection id -> presence

function publish(boardId: string, msg: ServerMessage) {
  server?.publish(topic(boardId), JSON.stringify(msg));
}

function presenceList(boardId: string) {
  return [...(rooms.get(boardId)?.values() ?? [])];
}

// Writes for one board run one after another, so a delete can't overtake the save it follows.
const queues = new Map<string, Promise<void>>();
function enqueue(boardId: string, task: () => Promise<unknown>) {
  const next = (queues.get(boardId) ?? Promise.resolve())
    .then(task)
    .then(() => undefined)
    .catch((err) => console.error('[ws] failed to save board change:', err));
  queues.set(boardId, next);
  next.finally(() => {
    if (queues.get(boardId) === next) queues.delete(boardId);
  });
}

export async function upgradeToBoard(req: Request, url: URL, srv: Server<WsData>) {
  // Only accept connections started by our own pages.
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== req.headers.get('host')) return error(403, 'Bad origin');

  const user = await getUser(req);
  if (!user) return error(401, 'Not signed in');

  const code = url.searchParams.get('board') ?? '';
  const rows = await sql`
    SELECT b.id, b.owner_id FROM boards b
    JOIN board_members m ON m.board_id = b.id AND m.user_id = ${user.id}
    WHERE b.code = ${code}`;
  const board = rows[0] as { id: string; owner_id: string } | undefined;
  if (!board) return error(404, 'Board not found');

  const data: WsData = {
    cid: crypto.randomUUID(),
    user,
    boardId: board.id,
    ownerId: board.owner_id,
    color: colorFor(user.id),
  };
  if (srv.upgrade(req, { data })) return undefined;
  return error(400, 'Expected a WebSocket request');
}

export function notifyBoardDeleted(boardId: string) {
  publish(boardId, { t: 'board_deleted' });
}

function send(ws: ServerWebSocket<WsData>, msg: ServerMessage) {
  ws.send(JSON.stringify(msg));
}

export const websocket = {
  maxPayloadLength: 2 * 1024 * 1024,
  idleTimeout: 120,
  sendPings: true,

  async open(ws: ServerWebSocket<WsData>) {
    const { boardId, cid, user, color } = ws.data;
    const me: Presence = { cid, userId: user.id, name: user.name, color };
    let room = rooms.get(boardId);
    if (!room) rooms.set(boardId, (room = new Map()));
    room.set(cid, me);
    ws.subscribe(topic(boardId));

    await queues.get(boardId); // let pending saves land first
    const rows = await sql`SELECT data FROM elements WHERE board_id = ${boardId}`;
    send(ws, {
      t: 'init',
      elements: rows.map((r: { data: unknown }) => parseJson(r.data)),
      users: presenceList(boardId),
      you: me,
    });
    publish(boardId, { t: 'presence', users: presenceList(boardId) });
  },

  message(ws: ServerWebSocket<WsData>, raw: string | Buffer) {
    let msg: any;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    const { boardId, cid, user, ownerId } = ws.data;
    const others = (m: ServerMessage) => ws.publish(topic(boardId), JSON.stringify(m)); // everyone but the sender

    switch (msg?.t) {
      case 'cursor': {
        if (isNum(msg.x) && isNum(msg.y)) others({ t: 'cursor', cid, x: msg.x, y: msg.y });
        return;
      }
      case 'upsert': {
        const el = sanitizeElement(msg.el);
        if (!el) return send(ws, { t: 'error', message: 'That change could not be saved.' });
        others({ t: 'upsert', el });
        // In-progress strokes are only relayed; the finished version is saved.
        if (msg.final === true) {
          enqueue(boardId, async () => {
            await sql`
              INSERT INTO elements (board_id, id, data) VALUES (${boardId}, ${el.id}, ${JSON.stringify(el)}::jsonb)
              ON CONFLICT (board_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
            await sql`UPDATE boards SET updated_at = now() WHERE id = ${boardId}`;
          });
        }
        return;
      }
      case 'delete': {
        const ids: string[] = Array.isArray(msg.ids)
          ? msg.ids.filter((id: unknown) => typeof id === 'string' && id.length <= 64).slice(0, 2000)
          : [];
        if (!ids.length) return;
        others({ t: 'delete', ids });
        enqueue(boardId, async () => {
          for (const id of ids) await sql`DELETE FROM elements WHERE board_id = ${boardId} AND id = ${id}`;
          await sql`UPDATE boards SET updated_at = now() WHERE id = ${boardId}`;
        });
        return;
      }
      case 'clear': {
        if (user.id !== ownerId) return send(ws, { t: 'error', message: 'Only the board owner can clear it.' });
        enqueue(boardId, async () => {
          await sql`DELETE FROM elements WHERE board_id = ${boardId}`;
          await sql`UPDATE boards SET updated_at = now() WHERE id = ${boardId}`;
        });
        publish(boardId, { t: 'clear', by: user.id });
        return;
      }
    }
  },

  close(ws: ServerWebSocket<WsData>) {
    const { boardId, cid } = ws.data;
    const room = rooms.get(boardId);
    room?.delete(cid);
    if (room && room.size === 0) rooms.delete(boardId);
    publish(boardId, { t: 'presence', users: presenceList(boardId) });
  },
};
