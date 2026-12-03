import type { BoardElement } from '../../../shared/types';
import { arrowHeadSize } from './geometry';

export const FONT = '"Segoe Print", "Bradley Hand", "Chalkboard SE", "Comic Sans MS", cursive';
export const LINE_HEIGHT = 1.3;

export function drawElement(ctx: CanvasRenderingContext2D, el: BoardElement) {
  ctx.strokeStyle = el.color;
  ctx.fillStyle = el.color;
  ctx.lineWidth = el.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (el.type) {
    case 'pen': {
      const p = el.points;
      if (p.length === 2) {
        ctx.beginPath();
        ctx.arc(p[0]!, p[1]!, el.width / 2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      // Smooth the stroke by curving through the midpoints between samples.
      ctx.beginPath();
      ctx.moveTo(p[0]!, p[1]!);
      for (let i = 2; i + 3 < p.length; i += 2) {
        const mx = (p[i]! + p[i + 2]!) / 2, my = (p[i + 1]! + p[i + 3]!) / 2;
        ctx.quadraticCurveTo(p[i]!, p[i + 1]!, mx, my);
      }
      ctx.lineTo(p[p.length - 2]!, p[p.length - 1]!);
      ctx.stroke();
      return;
    }
    case 'line':
    case 'arrow': {
      ctx.beginPath();
      ctx.moveTo(el.x1, el.y1);
      ctx.lineTo(el.x2, el.y2);
      if (el.type === 'arrow' && (el.x1 !== el.x2 || el.y1 !== el.y2)) {
        const a = Math.atan2(el.y2 - el.y1, el.x2 - el.x1);
        const h = arrowHeadSize(el.width);
        ctx.moveTo(el.x2 - h * Math.cos(a - Math.PI / 7), el.y2 - h * Math.sin(a - Math.PI / 7));
        ctx.lineTo(el.x2, el.y2);
        ctx.lineTo(el.x2 - h * Math.cos(a + Math.PI / 7), el.y2 - h * Math.sin(a + Math.PI / 7));
      }
      ctx.stroke();
      return;
    }
    case 'rect': {
      const x = Math.min(el.x1, el.x2), y = Math.min(el.y1, el.y2);
      const w = Math.abs(el.x2 - el.x1), h = Math.abs(el.y2 - el.y1);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, Math.min(8, w / 4, h / 4));
      else ctx.rect(x, y, w, h);
      if (el.fill) {
        ctx.fillStyle = el.fill;
        ctx.fill();
      }
      ctx.stroke();
      return;
    }
    case 'ellipse': {
      ctx.beginPath();
      ctx.ellipse((el.x1 + el.x2) / 2, (el.y1 + el.y2) / 2, Math.abs(el.x2 - el.x1) / 2, Math.abs(el.y2 - el.y1) / 2, 0, 0, Math.PI * 2);
      if (el.fill) {
        ctx.fillStyle = el.fill;
        ctx.fill();
      }
      ctx.stroke();
      return;
    }
    case 'text': {
      ctx.font = `${el.fontSize}px ${FONT}`;
      ctx.textBaseline = 'top';
      el.text.split('\n').forEach((line, i) => {
        ctx.fillText(line, el.x, el.y + i * el.fontSize * LINE_HEIGHT + el.fontSize * 0.1);
      });
      return;
    }
  }
}

export function measureText(ctx: CanvasRenderingContext2D, text: string, fontSize: number) {
  ctx.save();
  ctx.font = `${fontSize}px ${FONT}`;
  const lines = text.split('\n');
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width), fontSize * 0.5);
  ctx.restore();
  return { w, h: lines.length * fontSize * LINE_HEIGHT };
}

/** Another person's pointer, drawn in screen space. */
export function drawCursor(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, name: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 17);
  ctx.lineTo(4.6, 12.8);
  ctx.lineTo(11.8, 12.4);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.fill();
  ctx.stroke();

  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(name).width + 12;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(10, 18, w, 20, 6);
  else ctx.rect(10, 18, w, 20);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText(name, 16, 28.5);
  ctx.restore();
}
