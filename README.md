# BoardBuddy

A real-time collaborative whiteboard. Create a board, share the link, and draw together live.

**Live demo: https://boardbuddy-eh8l.onrender.com**

It runs on Render's free plan, so if nobody has used it recently, the first load can take about a minute while it wakes up.

![BoardBuddy: two people planning a product launch on the same board, with a live cursor showing where Riya is](docs/screenshot.png)

## Features

- **Accounts:** sign up and log in. Passwords are hashed and sessions use secure cookies.
- **Dashboard:** create, rename, delete and leave boards, or join one with a code or link.
- **Drawing tools:** pen, line, arrow, rectangle, ellipse, text and eraser, with 6 colors plus a custom color, 3 sizes and an optional tinted fill.
- **Editing:** select (click, Shift-click or drag a box), move, restyle, delete, and undo/redo.
- **Live collaboration:** everyone's strokes and named cursors appear as they draw, and avatars show who is on the board.
- **Saving:** every change is stored in Postgres, and changes made while offline are sent once you reconnect.
- **Canvas controls:** pan, zoom, zoom to fit, and download the board as a PNG.

## Tech stack

| Part | Tech |
| --- | --- |
| Frontend | React 19, Vite, TypeScript, plain CSS, HTML canvas |
| Server | [Bun](https://bun.sh): HTTP API and WebSockets in one process |
| Database | PostgreSQL, using Bun's built-in SQL client |

```
BoardBuddy/
├── client/     React app (pages, canvas engine, styles)
├── server/     Bun API + WebSocket server
├── shared/     Types used by both
└── docker-compose.yml   Local Postgres
```

## Run it locally

You need [Bun](https://bun.sh) and [Docker](https://www.docker.com/).

```sh
cp .env.example .env     # first time only
bun install
bun run db:up            # start Postgres in Docker (port 5433)
bun run dev              # server on :4000, website on :5173
```

Open **http://localhost:5173**. The server creates the database tables on startup.

To try live collaboration, open the board in a second browser, or in a private window logged in as another user.

## Production

```sh
bun run build    # builds the React app into client/dist
bun run start    # one server on $PORT serving the site, API and WebSockets
```

Set `DATABASE_URL` to your Postgres database, and serve the app over HTTPS. In production, session cookies are marked `Secure`.

### Deploy for free (Render + Neon)

1. Create a free Postgres database on [Neon](https://neon.tech) and copy its connection string.
2. On [Render](https://render.com), choose **New → Blueprint**, pick this repo, and paste the connection string as `DATABASE_URL`.
3. Render builds the [Dockerfile](Dockerfile) using [render.yaml](render.yaml) and gives you an `https://….onrender.com` URL.

The free Render plan sleeps after 15 minutes without visitors, so the first visit afterwards takes about a minute.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| V / H / P / L / A / R / O / T / E | Select, pan, pen, line, arrow, rectangle, ellipse, text, eraser |
| Space + drag | Pan |
| Ctrl/⌘ + scroll, or pinch | Zoom |
| Ctrl/⌘ Z, Ctrl/⌘ Shift Z | Undo, redo |
| Delete / Backspace | Delete selection |
| Ctrl/⌘ A | Select everything |
| Shift while drawing | Straight 45° lines, perfect squares and circles |
| Double-click text | Edit it |

## License

[MIT](LICENSE) © 2026 Akhileshwar Chandravanshi
