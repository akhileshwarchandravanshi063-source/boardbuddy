// Hosted Postgres URLs (e.g. Neon) may include `channel_binding`, which Bun's client doesn't use.
function cleanDatabaseUrl(raw: string) {
  try {
    const url = new URL(raw);
    url.searchParams.delete('channel_binding');
    return url.toString();
  } catch {
    return raw;
  }
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: cleanDatabaseUrl(
    process.env.DATABASE_URL ?? 'postgres://boardbuddy:boardbuddy@localhost:5433/boardbuddy',
  ),
  production: process.env.NODE_ENV === 'production',
  // Behind a hosting proxy (Render, Railway, ...) the visitor's IP is in X-Forwarded-For.
  trustProxy: process.env.TRUST_PROXY === '1',
  sessionDays: 30,
};
