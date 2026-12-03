import { SQL } from 'bun';
import { config } from './config';

export const sql = new SQL(config.databaseUrl);

// Tables are created on startup if they don't exist yet.
const schema = `
CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS boards (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL UNIQUE,
  name       text NOT NULL,
  owner_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS board_members (
  board_id  uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);

CREATE TABLE IF NOT EXISTS elements (
  board_id   uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  id         text NOT NULL,
  data       jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, id)
);

CREATE INDEX IF NOT EXISTS board_members_user_idx ON board_members(user_id);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id)
`;

export async function migrate() {
  for (const statement of schema.split(';').map((s) => s.trim()).filter(Boolean)) {
    await sql.unsafe(statement);
  }
  await sql`DELETE FROM sessions WHERE expires_at < now()`;
}

/** jsonb may come back parsed or as text depending on the driver. */
export function parseJson<T>(value: unknown): T {
  return (typeof value === 'string' ? JSON.parse(value) : value) as T;
}
