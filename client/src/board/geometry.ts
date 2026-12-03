import type { BoardElement } from '../../../shared/types';

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function getBounds(el: BoardElement): Bounds {
  const pad = el.width / 2;
  switch (el.type) {
    case 'pen': {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < el.points.length; i += 2) {
        const x = el.points[i]!, y = el.points[i + 1]!;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
    }
    case 'text':
      return { minX: el.x, minY: el.y, maxX: el.x + el.w, maxY: el.y + el.h };
    default: {
      const extra = el.type === 'arrow' ? arrowHeadSize(el.width) : 0;
      return {
        minX: Math.min(el.x1, el.x2) - pad - extra,
        minY: Math.min(el.y1, el.y2) - pad - extra,
        maxX: Math.max(el.x1, el.x2) + pad + extra,
        maxY: Math.max(el.y1, el.y2) + pad + extra,
      };
    }
  }
}

export const arrowHeadSize = (width: number) => Math.max(12, width * 3.5);

export function unionBounds(els: Iterable<BoardElement>): Bounds | null {
  let b: Bounds | null = null;
  for (const el of els) {
    const e = getBounds(el);
    b = b
      ? { minX: Math.min(b.minX, e.minX), minY: Math.min(b.minY, e.minY), maxX: Math.max(b.maxX, e.maxX), maxY: Math.max(b.maxY, e.maxY) }
      : e;
  }
  return b;
}

export const containsBounds = (outer: Bounds, inner: Bounds) =>
  inner.minX >= outer.minX && inner.maxX <= outer.maxX && inner.minY >= outer.minY && inner.maxY <= outer.maxY;

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Is the point (x, y) on the element, allowing `tol` world units of slack? */
export function hitTest(el: BoardElement, x: number, y: number, tol: number): boolean {
  const t = tol + el.width / 2;
  switch (el.type) {
    case 'pen': {
      const p = el.points;
      if (p.length === 2) return Math.hypot(x - p[0]!, y - p[1]!) <= t;
      for (let i = 0; i + 3 < p.length; i += 2) {
        if (distToSegment(x, y, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!) <= t) return true;
      }
      return false;
    }
    case 'line':
    case 'arrow':
      return distToSegment(x, y, el.x1, el.y1, el.x2, el.y2) <= t;
    case 'rect': {
      const minX = Math.min(el.x1, el.x2), maxX = Math.max(el.x1, el.x2);
      const minY = Math.min(el.y1, el.y2), maxY = Math.max(el.y1, el.y2);
      if (x < minX - t || x > maxX + t || y < minY - t || y > maxY + t) return false;
      if (el.fill) return true;
      return x - minX <= t || maxX - x <= t || y - minY <= t || maxY - y <= t;
    }
    case 'ellipse': {
      const cx = (el.x1 + el.x2) / 2, cy = (el.y1 + el.y2) / 2;
      const rx = Math.abs(el.x2 - el.x1) / 2, ry = Math.abs(el.y2 - el.y1) / 2;
      if (rx < 1 || ry < 1) return distToSegment(x, y, el.x1, el.y1, el.x2, el.y2) <= t;
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
      if (el.fill && d <= 1) return true;
      return Math.abs(d - 1) * Math.min(rx, ry) <= t;
    }
    case 'text':
      return x >= el.x - tol && x <= el.x + el.w + tol && y >= el.y - tol && y <= el.y + el.h + tol;
  }
}

export function moveElement(el: BoardElement, dx: number, dy: number): BoardElement {
  switch (el.type) {
    case 'pen':
      return { ...el, points: el.points.map((v, i) => (i % 2 ? v + dy : v + dx)) };
    case 'text':
      return { ...el, x: el.x + dx, y: el.y + dy };
    default:
      return { ...el, x1: el.x1 + dx, y1: el.y1 + dy, x2: el.x2 + dx, y2: el.y2 + dy };
  }
}
