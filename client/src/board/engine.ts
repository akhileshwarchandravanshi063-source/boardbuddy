import type {
  BoardElement,
  ClientMessage,
  PenElement,
  Presence,
  ServerMessage,
  ShapeElement,
  TextElement,
  Tool,
} from '../../../shared/types';
import { uid } from '../util';
import { containsBounds, getBounds, hitTest, moveElement, unionBounds } from './geometry';
import { drawCursor, drawElement, measureText } from './render';

export type ConnStatus = 'connecting' | 'online' | 'offline';

export interface Style {
  color: string;
  width: number;
  fill: boolean;
}

export interface TextEditState {
  id: string | null;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  text: string;
  fontSize: number;
  color: string;
  zoom: number;
}

export interface EngineEvents {
  presence(users: Presence[], you: Presence | null): void;
  status(status: ConnStatus): void;
  selection(count: number): void;
  zoom(zoom: number): void;
  history(canUndo: boolean, canRedo: boolean): void;
  textEdit(state: TextEditState | null): void;
  boardDeleted(): void;
  message(text: string): void;
}

/** One undoable step can touch several elements. `null` means "did not exist". */
type Change = { id: string; before: BoardElement | null; after: BoardElement | null };

type Action =
  | { kind: 'pan'; sx: number; sy: number; camX: number; camY: number }
  | { kind: 'draw'; id: string }
  | { kind: 'move'; sx: number; sy: number; originals: Map<string, BoardElement>; moved: boolean }
  | { kind: 'marquee'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'erase'; removed: BoardElement[] }
  | { kind: 'text'; x: number; y: number };

const LIVE_INTERVAL = 40; // ms between in-progress updates sent to others
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 5;
const MAX_PEN_POINTS = 19_998;
const ACCENT = '#f2613f';

export const fontSizeFor = (width: number) => (width <= 2 ? 20 : width <= 4 ? 28 : 44);
const withAlpha = (color: string) => color.slice(0, 7) + '33';
const isFillable = (el: BoardElement): el is ShapeElement => el.type === 'rect' || el.type === 'ellipse';
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class BoardEngine {
  private ctx: CanvasRenderingContext2D;
  private elements = new Map<string, BoardElement>();
  private cam = { x: 0, y: 0, zoom: 1 }; // screen = world * zoom + (x, y)
  private dpr = 1;
  private tool: Tool = 'pen';
  private style: Style = { color: '#1d2130', width: 4, fill: false };
  private selected = new Set<string>();
  private undoStack: Change[][] = [];
  private redoStack: Change[][] = [];
  private action: Action | null = null;
  private spaceHeld = false;
  private textEdit: TextEditState | null = null;
  private raf = 0;
  private resizeObserver: ResizeObserver;

  // collaboration
  private ws: WebSocket | null = null;
  private ready = false;
  private closed = false;
  private retries = 0;
  private reconnectTimer = 0;
  private pending: ClientMessage[] = []; // saved changes made while offline
  private liveIds = new Set<string>();
  private liveTimer = 0;
  private lastCursorSent = 0;
  private you: Presence | null = null;
  private presence = new Map<string, Presence>();
  private cursors = new Map<string, { x: number; y: number }>();

  constructor(
    private canvas: HTMLCanvasElement,
    private boardCode: string,
    private events: EngineEvents,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('dblclick', this.onDoubleClick);
    this.resize();
    this.updateCursor();
    this.connect();
  }

  destroy() {
    this.closed = true;
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.liveTimer);
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    this.ws?.close();
    this.ws = null;
  }

  // ---------------------------------------------------------------- public API

  setTool(tool: Tool) {
    this.tool = tool;
    if (tool !== 'select' && this.selected.size) {
      this.selected.clear();
      this.emitSelection();
    }
    this.updateCursor();
    this.render();
  }

  /** Changes the style for new elements, and restyles whatever is selected. */
  setStyle(patch: Partial<Style>) {
    this.style = { ...this.style, ...patch };
    if (!this.selected.size) return;
    const changes: Change[] = [];
    for (const id of this.selected) {
      const el = this.elements.get(id);
      if (!el) continue;
      const next = this.restyle(el, patch);
      if (next === el) continue;
      this.elements.set(id, next);
      this.commit(next);
      changes.push({ id, before: el, after: next });
    }
    this.pushHistory(changes);
    this.render();
  }

  setSpaceHeld(held: boolean) {
    if (this.spaceHeld === held) return;
    this.spaceHeld = held;
    this.updateCursor();
  }

  undo() {
    const entry = this.undoStack.pop();
    if (!entry) return;
    this.applyStates([...entry].reverse(), 'before');
    this.redoStack.push(entry);
    this.emitHistory();
  }

  redo() {
    const entry = this.redoStack.pop();
    if (!entry) return;
    this.applyStates(entry, 'after');
    this.undoStack.push(entry);
    this.emitHistory();
  }

  deleteSelected() {
    const changes: Change[] = [];
    for (const id of this.selected) {
      const el = this.elements.get(id);
      if (!el) continue;
      this.remove(id);
      changes.push({ id, before: el, after: null });
    }
    this.selected.clear();
    this.emitSelection();
    this.pushHistory(changes);
    this.render();
  }

  selectAll() {
    this.selected = new Set(this.elements.keys());
    this.emitSelection();
    this.render();
  }

  clearSelection() {
    if (!this.selected.size) return;
    this.selected.clear();
    this.emitSelection();
    this.render();
  }

  clearBoard() {
    this.send({ t: 'clear' });
  }

  zoomBy(factor: number) {
    const r = this.canvas.getBoundingClientRect();
    this.zoomAt(factor, r.width / 2, r.height / 2);
  }

  resetZoom() {
    this.zoomBy(1 / this.cam.zoom);
  }

  /** Fit everything on the board into view. */
  zoomToFit() {
    const b = unionBounds(this.elements.values());
    const r = this.canvas.getBoundingClientRect();
    if (!b) {
      this.cam = { x: 0, y: 0, zoom: 1 };
    } else {
      const w = Math.max(b.maxX - b.minX, 1), h = Math.max(b.maxY - b.minY, 1);
      const zoom = clamp(Math.min((r.width - 120) / w, (r.height - 160) / h), MIN_ZOOM, 2);
      this.cam = {
        zoom,
        x: r.width / 2 - ((b.minX + b.maxX) / 2) * zoom,
        y: r.height / 2 - ((b.minY + b.maxY) / 2) * zoom,
      };
    }
    this.events.zoom(this.cam.zoom);
    this.render();
  }

  /** Download the whole board as a PNG image. */
  exportPng(fileName: string) {
    const b = unionBounds(this.elements.values());
    if (!b) return this.events.message('Draw something first — the board is empty.');
    const pad = 40, scale = 2;
    const w = b.maxX - b.minX + pad * 2, h = b.maxY - b.minY + pad * 2;
    const out = document.createElement('canvas');
    out.width = Math.min(Math.ceil(w * scale), 16_000);
    out.height = Math.min(Math.ceil(h * scale), 16_000);
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.setTransform(scale, 0, 0, scale, (pad - b.minX) * scale, (pad - b.minY) * scale);
    for (const el of this.sorted()) drawElement(ctx, el);
    out.toBlob((blob) => {
      if (!blob) return this.events.message('Could not create the image.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${fileName.replace(/[^\w\- ]+/g, '').trim() || 'board'}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }

  /** Called when the on-screen text box closes. */
  commitText(raw: string) {
    const t = this.textEdit;
    if (!t) return;
    this.textEdit = null;
    this.events.textEdit(null);
    const text = raw.replace(/\s+$/, '');
    const existing = t.id ? this.elements.get(t.id) : undefined;

    if (!text.trim()) {
      if (existing) {
        this.remove(existing.id);
        this.pushHistory([{ id: existing.id, before: existing, after: null }]);
      }
    } else if (existing && existing.type === 'text') {
      if (existing.text !== text) {
        const next: TextElement = { ...existing, text, ...measureText(this.ctx, text, existing.fontSize) };
        this.elements.set(next.id, next);
        this.commit(next);
        this.pushHistory([{ id: next.id, before: existing, after: next }]);
      }
    } else {
      const el: TextElement = {
        id: uid(),
        type: 'text',
        x: t.x,
        y: t.y,
        text,
        fontSize: t.fontSize,
        color: t.color,
        width: this.style.width,
        z: this.nextZ(),
        ...measureText(this.ctx, text, t.fontSize),
      };
      this.elements.set(el.id, el);
      this.commit(el);
      this.pushHistory([{ id: el.id, before: null, after: el }]);
    }
    this.render();
  }

  // ------------------------------------------------------------- networking

  private connect() {
    if (this.closed) return;
    this.events.status('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws?board=${encodeURIComponent(this.boardCode)}`);
    this.ws = ws;
    ws.onmessage = (e) => {
      try {
        this.handle(JSON.parse(e.data) as ServerMessage);
      } catch (err) {
        console.error('Bad message from server', err);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.ready = false;
      this.cursors.clear();
      if (this.closed) return;
      this.events.status('offline');
      const delay = Math.min(10_000, 500 * 2 ** this.retries++);
      this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
    };
  }

  private send(msg: ClientMessage) {
    if (this.ws && this.ready && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else if (msg.t === 'delete' || (msg.t === 'upsert' && msg.final)) {
      this.pending.push(msg); // resend once we're back online
    }
  }

  private handle(msg: ServerMessage) {
    switch (msg.t) {
      case 'init': {
        this.elements = new Map(msg.elements.map((el) => [el.id, el]));
        this.you = msg.you;
        this.ready = true;
        this.retries = 0;
        this.setPresence(msg.users);
        this.events.status('online');
        const queued = this.pending;
        this.pending = [];
        for (const m of queued) {
          if (m.t === 'upsert') this.elements.set(m.el.id, m.el);
          if (m.t === 'delete') m.ids.forEach((id) => this.elements.delete(id));
          this.send(m);
        }
        for (const id of this.selected) if (!this.elements.has(id)) this.selected.delete(id);
        this.emitSelection();
        break;
      }
      case 'upsert':
        this.elements.set(msg.el.id, msg.el);
        break;
      case 'delete':
        for (const id of msg.ids) {
          this.elements.delete(id);
          this.selected.delete(id);
        }
        this.emitSelection();
        break;
      case 'cursor':
        this.cursors.set(msg.cid, { x: msg.x, y: msg.y });
        break;
      case 'presence':
        this.setPresence(msg.users);
        break;
      case 'clear':
        this.elements.clear();
        this.selected.clear();
        this.undoStack = [];
        this.redoStack = [];
        this.emitSelection();
        this.emitHistory();
        if (msg.by !== this.you?.userId) this.events.message('The board owner cleared the board.');
        break;
      case 'board_deleted':
        this.closed = true;
        this.ws?.close();
        this.events.boardDeleted();
        return;
      case 'error':
        this.events.message(msg.message);
        return;
    }
    this.render();
  }

  private setPresence(users: Presence[]) {
    this.presence = new Map(users.map((u) => [u.cid, u]));
    for (const cid of this.cursors.keys()) if (!this.presence.has(cid)) this.cursors.delete(cid);
    this.events.presence(users, this.you);
  }

  /** Queue an in-progress element to be sent to others shortly. */
  private live(id: string) {
    this.liveIds.add(id);
    if (!this.liveTimer) this.liveTimer = window.setTimeout(this.flushLive, LIVE_INTERVAL);
  }

  private flushLive = () => {
    this.liveTimer = 0;
    for (const id of this.liveIds) {
      const el = this.elements.get(id);
      if (el) this.send({ t: 'upsert', el, final: false });
    }
    this.liveIds.clear();
  };

  /** Send the finished version of an element (this one is saved). */
  private commit(el: BoardElement) {
    this.liveIds.delete(el.id);
    this.send({ t: 'upsert', el, final: true });
  }

  private remove(id: string) {
    this.elements.delete(id);
    this.liveIds.delete(id);
    this.selected.delete(id);
    this.send({ t: 'delete', ids: [id] });
  }

  private sendCursor(x: number, y: number) {
    const now = performance.now();
    if (now - this.lastCursorSent < LIVE_INTERVAL) return;
    this.lastCursorSent = now;
    this.send({ t: 'cursor', x, y });
  }

  // ---------------------------------------------------------------- history

  private pushHistory(changes: Change[]) {
    if (!changes.length) return;
    this.undoStack.push(changes);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.emitHistory();
  }

  private applyStates(changes: Change[], key: 'before' | 'after') {
    for (const c of changes) {
      const el = c[key];
      if (el) {
        this.elements.set(c.id, el);
        this.commit(el);
      } else if (this.elements.has(c.id)) {
        this.remove(c.id);
      }
    }
    this.emitSelection();
    this.render();
  }

  // ------------------------------------------------------------------ input

  private toWorld(e: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    return { x: (sx - this.cam.x) / this.cam.zoom, y: (sy - this.cam.y) / this.cam.zoom, sx, sy };
  }

  private onPointerDown = (e: PointerEvent) => {
    // A click while typing just closes the text box (the box commits itself on blur).
    if (this.textEdit || this.action) return;
    const p = this.toWorld(e);

    if (e.button === 1 || this.tool === 'hand' || this.spaceHeld) {
      this.canvas.setPointerCapture(e.pointerId);
      this.action = { kind: 'pan', sx: e.clientX, sy: e.clientY, camX: this.cam.x, camY: this.cam.y };
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    const { color, width, fill } = this.style;

    switch (this.tool) {
      case 'select': {
        const hit = this.topHit(p.x, p.y);
        if (hit) {
          if (e.shiftKey && this.selected.has(hit.id)) {
            this.selected.delete(hit.id);
            this.emitSelection();
            break;
          }
          if (!this.selected.has(hit.id)) {
            if (!e.shiftKey) this.selected.clear();
            this.selected.add(hit.id);
            this.emitSelection();
          }
          const originals = new Map<string, BoardElement>();
          for (const id of this.selected) {
            const el = this.elements.get(id);
            if (el) originals.set(id, el);
          }
          this.action = { kind: 'move', sx: p.x, sy: p.y, originals, moved: false };
        } else {
          if (!e.shiftKey) this.clearSelection();
          this.action = { kind: 'marquee', x1: p.x, y1: p.y, x2: p.x, y2: p.y };
        }
        break;
      }
      case 'pen': {
        const el: PenElement = { id: uid(), type: 'pen', points: [p.x, p.y], color, width, z: this.nextZ() };
        this.elements.set(el.id, el);
        this.live(el.id);
        this.action = { kind: 'draw', id: el.id };
        break;
      }
      case 'line':
      case 'arrow':
      case 'rect':
      case 'ellipse': {
        const el: ShapeElement = {
          id: uid(),
          type: this.tool,
          x1: p.x,
          y1: p.y,
          x2: p.x,
          y2: p.y,
          fill: fill && (this.tool === 'rect' || this.tool === 'ellipse') ? withAlpha(color) : null,
          color,
          width,
          z: this.nextZ(),
        };
        this.elements.set(el.id, el);
        this.action = { kind: 'draw', id: el.id };
        break;
      }
      case 'text':
        // Opened on pointer-up so the browser doesn't steal focus from the new text box.
        this.action = { kind: 'text', x: p.x, y: p.y };
        break;
      case 'eraser':
        this.action = { kind: 'erase', removed: [] };
        this.eraseAt(p.x, p.y, this.action.removed);
        break;
    }
    this.render();
  };

  private onPointerMove = (e: PointerEvent) => {
    const p = this.toWorld(e);
    this.sendCursor(p.x, p.y);
    const a = this.action;
    if (!a) return;

    switch (a.kind) {
      case 'pan':
        this.cam.x = a.camX + e.clientX - a.sx;
        this.cam.y = a.camY + e.clientY - a.sy;
        break;
      case 'draw': {
        const el = this.elements.get(a.id);
        if (!el) {
          this.action = null;
          return;
        }
        if (el.type === 'pen') {
          const samples = e.getCoalescedEvents?.() ?? [e];
          for (const s of samples.length ? samples : [e]) {
            const q = this.toWorld(s);
            const n = el.points.length;
            if (Math.hypot(q.x - el.points[n - 2]!, q.y - el.points[n - 1]!) * this.cam.zoom < 1.5) continue;
            el.points.push(q.x, q.y);
          }
          if (el.points.length >= MAX_PEN_POINTS) {
            this.finishAction();
            return;
          }
        } else if (el.type !== 'text') {
          let x2 = p.x, y2 = p.y;
          if (e.shiftKey) [x2, y2] = constrain(el, x2, y2);
          el.x2 = x2;
          el.y2 = y2;
        }
        this.live(el.id);
        break;
      }
      case 'move': {
        const dx = p.x - a.sx, dy = p.y - a.sy;
        a.moved = true;
        for (const [id, original] of a.originals) {
          if (!this.elements.has(id)) continue;
          this.elements.set(id, moveElement(original, dx, dy));
          this.live(id);
        }
        break;
      }
      case 'marquee': {
        a.x2 = p.x;
        a.y2 = p.y;
        const box = {
          minX: Math.min(a.x1, a.x2),
          minY: Math.min(a.y1, a.y2),
          maxX: Math.max(a.x1, a.x2),
          maxY: Math.max(a.y1, a.y2),
        };
        this.selected = new Set([...this.elements.values()].filter((el) => containsBounds(box, getBounds(el))).map((el) => el.id));
        this.emitSelection();
        break;
      }
      case 'erase':
        this.eraseAt(p.x, p.y, a.removed);
        break;
      case 'text':
        return;
    }
    this.render();
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    this.finishAction();
  };

  private finishAction() {
    const a = this.action;
    this.action = null;
    if (!a) return;

    switch (a.kind) {
      case 'pan':
        this.updateCursor();
        break;
      case 'draw': {
        const el = this.elements.get(a.id);
        if (!el) break;
        const tiny = el.type !== 'pen' && el.type !== 'text' && Math.hypot(el.x2 - el.x1, el.y2 - el.y1) * this.cam.zoom < 3;
        if (tiny) {
          this.remove(el.id); // a click without dragging: don't leave an invisible shape behind
        } else {
          this.commit(el);
          this.pushHistory([{ id: el.id, before: null, after: el }]);
        }
        break;
      }
      case 'move': {
        if (!a.moved) break;
        const changes: Change[] = [];
        for (const [id, before] of a.originals) {
          const after = this.elements.get(id);
          if (!after) continue;
          this.commit(after);
          changes.push({ id, before, after });
        }
        this.pushHistory(changes);
        break;
      }
      case 'erase':
        this.pushHistory(a.removed.map((el) => ({ id: el.id, before: el, after: null })));
        break;
      case 'text': {
        const hit = this.topHit(a.x, a.y);
        if (hit?.type === 'text') this.openText(hit);
        else this.openText(null, a.x, a.y);
        break;
      }
      case 'marquee':
        break;
    }
    this.render();
  }

  private onDoubleClick = (e: MouseEvent) => {
    if (this.tool !== 'select' || this.textEdit) return;
    const p = this.toWorld(e);
    const hit = this.topHit(p.x, p.y);
    if (hit?.type === 'text') this.openText(hit);
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (this.textEdit) return;
    const p = this.toWorld(e);
    if (e.ctrlKey || e.metaKey) {
      this.zoomAt(Math.exp(-e.deltaY * 0.01), p.sx, p.sy); // pinch or ctrl+scroll
    } else {
      this.cam.x -= e.deltaX;
      this.cam.y -= e.deltaY;
      this.render();
    }
  };

  private zoomAt(factor: number, sx: number, sy: number) {
    const zoom = clamp(this.cam.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const wx = (sx - this.cam.x) / this.cam.zoom, wy = (sy - this.cam.y) / this.cam.zoom;
    this.cam = { zoom, x: sx - wx * zoom, y: sy - wy * zoom };
    this.events.zoom(zoom);
    this.render();
  }

  private openText(existing: TextElement | null, x = 0, y = 0) {
    const state = {
      id: existing?.id ?? null,
      x: existing?.x ?? x,
      y: existing?.y ?? y,
      text: existing?.text ?? '',
      fontSize: existing?.fontSize ?? fontSizeFor(this.style.width),
      color: existing?.color ?? this.style.color,
    };
    this.textEdit = {
      ...state,
      screenX: state.x * this.cam.zoom + this.cam.x,
      screenY: state.y * this.cam.zoom + this.cam.y,
      zoom: this.cam.zoom,
    };
    this.events.textEdit(this.textEdit);
    this.render();
  }

  private eraseAt(x: number, y: number, removed: BoardElement[]) {
    const tol = 6 / this.cam.zoom;
    for (const el of this.sorted().reverse()) {
      if (!hitTest(el, x, y, tol)) continue;
      this.remove(el.id);
      removed.push(el);
    }
    this.emitSelection();
  }

  private restyle(el: BoardElement, patch: Partial<Style>): BoardElement {
    let next: BoardElement = el;
    if (patch.color && patch.color !== el.color) {
      next = { ...next, color: patch.color };
      if (isFillable(next) && next.fill) next.fill = withAlpha(patch.color);
    }
    if (patch.width !== undefined) {
      if (next.type === 'text') {
        const fontSize = fontSizeFor(patch.width);
        if (fontSize !== next.fontSize) next = { ...next, fontSize, ...measureText(this.ctx, next.text, fontSize) };
      } else if (patch.width !== next.width) {
        next = { ...next, width: patch.width };
      }
    }
    if (patch.fill !== undefined && isFillable(next) && !!next.fill !== patch.fill) {
      next = { ...next, fill: patch.fill ? withAlpha(next.color) : null };
    }
    return next;
  }

  // ---------------------------------------------------------------- drawing

  private resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
    this.draw();
  }

  render() {
    if (!this.raf) this.raf = requestAnimationFrame(this.draw);
  }

  private draw = () => {
    this.raf = 0;
    const { ctx, cam, dpr } = this;
    const w = this.canvas.width / dpr, h = this.canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // dot grid
    const gap = 24 * cam.zoom;
    if (gap >= 10) {
      ctx.fillStyle = '#d9d4cc';
      ctx.beginPath();
      for (let x = ((cam.x % gap) + gap) % gap; x < w; x += gap) {
        for (let y = ((cam.y % gap) + gap) % gap; y < h; y += gap) ctx.rect(x - 0.8, y - 0.8, 1.6, 1.6);
      }
      ctx.fill();
    }

    ctx.setTransform(dpr * cam.zoom, 0, 0, dpr * cam.zoom, dpr * cam.x, dpr * cam.y);
    for (const el of this.sorted()) {
      if (this.textEdit && el.id === this.textEdit.id) continue;
      drawElement(ctx, el);
    }

    if (this.selected.size) {
      ctx.save();
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1.5 / cam.zoom;
      ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]);
      const pad = 6 / cam.zoom;
      for (const id of this.selected) {
        const el = this.elements.get(id);
        if (!el) continue;
        const b = getBounds(el);
        ctx.strokeRect(b.minX - pad, b.minY - pad, b.maxX - b.minX + pad * 2, b.maxY - b.minY + pad * 2);
      }
      ctx.restore();
    }

    const a = this.action;
    if (a?.kind === 'marquee') {
      ctx.save();
      ctx.fillStyle = 'rgba(242, 97, 63, 0.08)';
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1 / cam.zoom;
      const x = Math.min(a.x1, a.x2), y = Math.min(a.y1, a.y2);
      ctx.fillRect(x, y, Math.abs(a.x2 - a.x1), Math.abs(a.y2 - a.y1));
      ctx.strokeRect(x, y, Math.abs(a.x2 - a.x1), Math.abs(a.y2 - a.y1));
      ctx.restore();
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const [cid, c] of this.cursors) {
      const who = this.presence.get(cid);
      if (who) drawCursor(ctx, c.x * cam.zoom + cam.x, c.y * cam.zoom + cam.y, who.color, who.name);
    }
  };

  // ---------------------------------------------------------------- helpers

  private sorted() {
    return [...this.elements.values()].sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1));
  }

  private nextZ() {
    let max = 0;
    for (const el of this.elements.values()) if (el.z > max) max = el.z;
    return Math.max(Date.now(), Math.floor(max) + 1) + Math.random() * 0.5;
  }

  private topHit(x: number, y: number) {
    const tol = 6 / this.cam.zoom;
    return this.sorted().reverse().find((el) => hitTest(el, x, y, tol)) ?? null;
  }

  private updateCursor() {
    const map: Record<Tool, string> = {
      select: 'default',
      hand: 'grab',
      pen: 'crosshair',
      line: 'crosshair',
      arrow: 'crosshair',
      rect: 'crosshair',
      ellipse: 'crosshair',
      text: 'text',
      eraser: 'cell',
    };
    this.canvas.style.cursor = this.spaceHeld ? 'grab' : map[this.tool];
  }

  private emitSelection() {
    this.events.selection(this.selected.size);
  }

  private emitHistory() {
    this.events.history(this.undoStack.length > 0, this.redoStack.length > 0);
  }
}

/** Shift-drag: lines snap to 45°, boxes become squares/circles. */
function constrain(el: ShapeElement, x2: number, y2: number): [number, number] {
  const dx = x2 - el.x1, dy = y2 - el.y1;
  if (el.type === 'line' || el.type === 'arrow') {
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    return [el.x1 + Math.cos(angle) * len, el.y1 + Math.sin(angle) * len];
  }
  const s = Math.max(Math.abs(dx), Math.abs(dy));
  return [el.x1 + Math.sign(dx || 1) * s, el.y1 + Math.sign(dy || 1) * s];
}
