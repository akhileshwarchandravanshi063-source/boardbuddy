import { handleApi } from './api';
import { config } from './config';
import { migrate } from './db';
import { error } from './http';
import { serveStatic } from './static';
import { setServer, upgradeToBoard, websocket, type WsData } from './ws';

await migrate();

const server = Bun.serve({
  port: config.port,
  async fetch(req, srv) {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/ws') return await upgradeToBoard(req, url, srv);
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(req, url, srv.requestIP(req)?.address ?? 'unknown');
      }
      if (config.production) return await serveStatic(url);
      return error(404, 'Not found (the website runs on Vite in development: http://localhost:5173)');
    } catch (err) {
      console.error(err);
      return error(500, 'Something went wrong on the server.');
    }
  },
  websocket: { ...websocket, data: {} as WsData },
});

setServer(server);
console.log(`BoardBuddy server listening on http://localhost:${server.port}`);
