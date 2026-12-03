import path from 'node:path';

// In production the server also hands out the built React app.
const DIST = path.resolve(import.meta.dir, '../../client/dist');

export async function serveStatic(url: URL): Promise<Response> {
  try {
    const filePath = path.resolve(DIST, '.' + decodeURIComponent(url.pathname));
    if (filePath.startsWith(DIST + path.sep)) {
      const file = Bun.file(filePath);
      if (await file.exists()) {
        const cache = url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
        return new Response(file, { headers: { 'Cache-Control': cache } });
      }
    }
  } catch {
    // fall through to the app shell
  }
  const index = Bun.file(path.join(DIST, 'index.html'));
  if (!(await index.exists())) return new Response('Run "bun run build" first.', { status: 404 });
  return new Response(index, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
}
