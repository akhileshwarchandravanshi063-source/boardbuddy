import type { BoardElement } from '../../shared/types';

const COLOR = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
const MAX_COORD = 1e7;

export const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < MAX_COORD;

/** Checks an element sent by a client and returns a clean copy, or null if it is invalid. */
export function sanitizeElement(raw: unknown): BoardElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  if (typeof r.id !== 'string' || r.id.length < 1 || r.id.length > 64) return null;
  if (typeof r.color !== 'string' || !COLOR.test(r.color)) return null;
  if (!isNum(r.width) || r.width <= 0 || r.width > 100) return null;
  if (typeof r.z !== 'number' || !Number.isFinite(r.z)) return null;
  const base = { id: r.id, color: r.color, width: r.width, z: r.z as number };

  switch (r.type) {
    case 'pen': {
      const pts = r.points;
      if (!Array.isArray(pts) || pts.length < 2 || pts.length > 20_000 || pts.length % 2) return null;
      if (!pts.every(isNum)) return null;
      return { ...base, type: 'pen', points: pts };
    }
    case 'line':
    case 'arrow':
    case 'rect':
    case 'ellipse': {
      if (![r.x1, r.y1, r.x2, r.y2].every(isNum)) return null;
      if (r.fill != null && (typeof r.fill !== 'string' || !COLOR.test(r.fill))) return null;
      return { ...base, type: r.type, x1: r.x1, y1: r.y1, x2: r.x2, y2: r.y2, fill: r.fill ?? null };
    }
    case 'text': {
      if (![r.x, r.y, r.w, r.h, r.fontSize].every(isNum)) return null;
      if (typeof r.text !== 'string' || r.text.length > 5000) return null;
      if (r.fontSize <= 0 || r.fontSize > 400) return null;
      return { ...base, type: 'text', x: r.x, y: r.y, w: r.w, h: r.h, text: r.text, fontSize: r.fontSize };
    }
  }
  return null;
}
