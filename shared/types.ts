// Types shared by the server and the browser client.

export type Tool = 'select' | 'hand' | 'pen' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'text' | 'eraser';

interface BaseElement {
  id: string;
  color: string; // #rrggbb
  width: number; // stroke width in world units
  z: number; // stacking order (higher draws on top)
}

export interface PenElement extends BaseElement {
  type: 'pen';
  points: number[]; // flat list: x0, y0, x1, y1, ...
}

export interface ShapeElement extends BaseElement {
  type: 'line' | 'arrow' | 'rect' | 'ellipse';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  fill: string | null; // #rrggbbaa or null
}

export interface TextElement extends BaseElement {
  type: 'text';
  x: number;
  y: number;
  text: string;
  fontSize: number;
  w: number;
  h: number;
}

export type BoardElement = PenElement | ShapeElement | TextElement;

/** One open connection (a user can have several tabs open). */
export interface Presence {
  cid: string;
  userId: string;
  name: string;
  color: string;
}

export type ClientMessage =
  | { t: 'upsert'; el: BoardElement; final: boolean }
  | { t: 'delete'; ids: string[] }
  | { t: 'cursor'; x: number; y: number }
  | { t: 'clear' };

export type ServerMessage =
  | { t: 'init'; elements: BoardElement[]; users: Presence[]; you: Presence }
  | { t: 'upsert'; el: BoardElement }
  | { t: 'delete'; ids: string[] }
  | { t: 'cursor'; cid: string; x: number; y: number }
  | { t: 'presence'; users: Presence[] }
  | { t: 'clear'; by: string }
  | { t: 'board_deleted' }
  | { t: 'error'; message: string };

export interface PublicUser {
  id: string;
  name: string;
  email: string;
}

export interface BoardSummary {
  id: string;
  code: string;
  name: string;
  isOwner: boolean;
  ownerName: string;
  elementCount: number;
  createdAt: string;
  updatedAt: string;
}
