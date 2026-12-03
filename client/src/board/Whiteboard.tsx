import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { BoardSummary, Presence, Tool } from '../../../shared/types';
import {
  ArrowIcon, BackIcon, DownloadIcon, EllipseIcon, EraserIcon, FitIcon, HandIcon, LineIcon, LinkIcon,
  MinusIcon, PenIcon, PlusIcon, RectIcon, RedoIcon, SelectIcon, TextIcon, TrashIcon, UndoIcon,
} from '../components/Icons';
import { initials } from '../util';
import { BoardEngine, type ConnStatus, type TextEditState } from './engine';
import { FONT, LINE_HEIGHT } from './render';

const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode }[] = [
  { id: 'select', label: 'Select', key: 'v', icon: <SelectIcon /> },
  { id: 'hand', label: 'Pan', key: 'h', icon: <HandIcon /> },
  { id: 'pen', label: 'Pen', key: 'p', icon: <PenIcon /> },
  { id: 'line', label: 'Line', key: 'l', icon: <LineIcon /> },
  { id: 'arrow', label: 'Arrow', key: 'a', icon: <ArrowIcon /> },
  { id: 'rect', label: 'Rectangle', key: 'r', icon: <RectIcon /> },
  { id: 'ellipse', label: 'Ellipse', key: 'o', icon: <EllipseIcon /> },
  { id: 'text', label: 'Text', key: 't', icon: <TextIcon /> },
  { id: 'eraser', label: 'Eraser', key: 'e', icon: <EraserIcon /> },
];

const COLORS = ['#1d2130', '#e03131', '#f08c00', '#2f9e44', '#1971c2', '#9c36b5'];
const WIDTHS = [
  { value: 2, label: 'S' },
  { value: 4, label: 'M' },
  { value: 8, label: 'L' },
];

const STATUS_TEXT: Record<ConnStatus, string> = {
  connecting: 'Connecting…',
  online: 'Live',
  offline: 'Offline — reconnecting',
};

interface Props {
  board: BoardSummary;
  onBoardDeleted(): void;
}

export function Whiteboard({ board, onBoardDeleted }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<BoardEngine | null>(null);
  const onDeletedRef = useRef(onBoardDeleted);
  onDeletedRef.current = onBoardDeleted;

  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(COLORS[0]!);
  const [width, setWidth] = useState(4);
  const [fill, setFill] = useState(false);
  const [users, setUsers] = useState<Presence[]>([]);
  const [you, setYou] = useState<Presence | null>(null);
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [selection, setSelection] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [history, setHistory] = useState({ undo: false, redo: false });
  const [textEdit, setTextEdit] = useState<TextEditState | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef(0);

  const showToast = (text: string) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    const engine = new BoardEngine(canvasRef.current!, board.code, {
      presence: (list, me) => {
        setUsers(list);
        setYou(me);
      },
      status: setStatus,
      selection: setSelection,
      zoom: setZoom,
      history: (undo, redo) => setHistory({ undo, redo }),
      textEdit: setTextEdit,
      boardDeleted: () => onDeletedRef.current(),
      message: showToast,
    });
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [board.code]);

  const engine = () => engineRef.current;

  const chooseTool = (t: Tool) => {
    setTool(t);
    engine()?.setTool(t);
  };
  const chooseColor = (c: string) => {
    setColor(c);
    engine()?.setStyle({ color: c });
  };
  const chooseWidth = (w: number) => {
    setWidth(w);
    engine()?.setStyle({ width: w });
  };
  const toggleFill = () => {
    setFill(!fill);
    engine()?.setStyle({ fill: !fill });
  };

  // Keyboard shortcuts
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable;
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const eng = engineRef.current;
      if (!eng) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) eng.redo();
        else eng.undo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        eng.redo();
      } else if (mod && key === 'a') {
        e.preventDefault();
        chooseTool('select');
        eng.selectAll();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        eng.deleteSelected();
      } else if (e.key === 'Escape') {
        eng.clearSelection();
      } else if (e.key === ' ') {
        e.preventDefault();
        eng.setSpaceHeld(true);
      } else if (mod && (key === '=' || key === '+')) {
        e.preventDefault();
        eng.zoomBy(1.2);
      } else if (mod && key === '-') {
        e.preventDefault();
        eng.zoomBy(1 / 1.2);
      } else if (mod && key === '0') {
        e.preventDefault();
        eng.resetZoom();
      } else if (!mod && !e.altKey) {
        const match = TOOLS.find((t) => t.key === key);
        if (match) chooseTool(match.id);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') engineRef.current?.setSpaceHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  async function copyLink() {
    const url = `${location.origin}/b/${board.code}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Link copied — send it to anyone you want to draw with.');
    } catch {
      prompt('Copy this link:', url);
    }
  }

  function clearBoard() {
    if (confirm('Clear everything on this board for everyone? This cannot be undone.')) engine()?.clearBoard();
  }

  // One avatar per person, even if they have several tabs open.
  const people = [...new Map(users.map((u) => [u.userId, u])).values()];
  const showFillToggle = tool === 'rect' || tool === 'ellipse' || selection > 0;

  return (
    <div className="board">
      <canvas ref={canvasRef} className="board-canvas" />

      {textEdit && (
        <textarea
          className="text-editor"
          autoFocus
          defaultValue={textEdit.text}
          spellCheck={false}
          wrap="off"
          ref={(el) => {
            if (el) autoSize(el);
          }}
          onInput={(e) => autoSize(e.currentTarget)}
          style={{
            left: textEdit.screenX,
            top: textEdit.screenY,
            fontSize: textEdit.fontSize * textEdit.zoom,
            lineHeight: LINE_HEIGHT,
            color: textEdit.color,
            fontFamily: FONT,
          }}
          onBlur={(e) => engine()?.commitText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) e.currentTarget.blur();
          }}
        />
      )}

      <header className="board-top">
        <div className="panel board-title">
          <Link to="/boards" className="icon-btn" title="Back to your boards" aria-label="Back to your boards"><BackIcon /></Link>
          <div>
            <strong>{board.name}</strong>
            <span className={`status status-${status}`}>{STATUS_TEXT[status]}</span>
          </div>
        </div>

        <nav className="panel toolbar" aria-label="Tools">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              className={`icon-btn ${tool === t.id ? 'active' : ''}`}
              onClick={() => chooseTool(t.id)}
              title={`${t.label} (${t.key.toUpperCase()})`}
              aria-label={t.label}
              aria-pressed={tool === t.id}
            >
              {t.icon}
              <kbd>{t.key.toUpperCase()}</kbd>
            </button>
          ))}
        </nav>

        <div className="panel board-people">
          <div className="avatars">
            {people.slice(0, 5).map((u) => (
              <span key={u.userId} className="avatar" style={{ background: u.color }} title={u.userId === you?.userId ? `${u.name} (you)` : u.name}>
                {initials(u.name)}
              </span>
            ))}
            {people.length > 5 && <span className="avatar more">+{people.length - 5}</span>}
          </div>
          <button className="btn btn-primary btn-sm" onClick={copyLink}><LinkIcon /> Share</button>
        </div>
      </header>

      <aside className="panel style-panel" aria-label="Style">
        <div className="style-group">
          <span className="style-label">Color</span>
          <div className="swatches">
            {COLORS.map((c) => (
              <button
                key={c}
                className={`swatch ${color === c ? 'active' : ''}`}
                style={{ background: c }}
                onClick={() => chooseColor(c)}
                aria-label={`Color ${c}`}
              />
            ))}
            <label className="swatch custom" title="Pick any color" style={{ background: COLORS.includes(color) ? undefined : color }}>
              <input type="color" value={color} onChange={(e) => chooseColor(e.target.value)} aria-label="Custom color" />
            </label>
          </div>
        </div>
        <div className="style-group">
          <span className="style-label">Size</span>
          <div className="segmented">
            {WIDTHS.map((w) => (
              <button key={w.value} className={width === w.value ? 'active' : ''} onClick={() => chooseWidth(w.value)}>
                {w.label}
              </button>
            ))}
          </div>
        </div>
        {showFillToggle && (
          <div className="style-group">
            <span className="style-label">Fill</span>
            <div className="segmented">
              <button className={!fill ? 'active' : ''} onClick={() => fill && toggleFill()}>None</button>
              <button className={fill ? 'active' : ''} onClick={() => !fill && toggleFill()}>Tint</button>
            </div>
          </div>
        )}
        {selection > 0 && (
          <button className="btn btn-ghost btn-sm danger" onClick={() => engine()?.deleteSelected()}>
            <TrashIcon /> Delete {selection > 1 ? `${selection} items` : 'item'}
          </button>
        )}
      </aside>

      <footer className="board-bottom">
        <div className="panel">
          <button className="icon-btn" onClick={() => engine()?.zoomBy(1 / 1.2)} title="Zoom out (Ctrl −)" aria-label="Zoom out"><MinusIcon /></button>
          <button className="zoom-label" onClick={() => engine()?.resetZoom()} title="Reset to 100%">{Math.round(zoom * 100)}%</button>
          <button className="icon-btn" onClick={() => engine()?.zoomBy(1.2)} title="Zoom in (Ctrl +)" aria-label="Zoom in"><PlusIcon /></button>
          <button className="icon-btn" onClick={() => engine()?.zoomToFit()} title="Fit everything on screen" aria-label="Zoom to fit"><FitIcon /></button>
        </div>
        <div className="panel">
          <button className="icon-btn" disabled={!history.undo} onClick={() => engine()?.undo()} title="Undo (Ctrl Z)" aria-label="Undo"><UndoIcon /></button>
          <button className="icon-btn" disabled={!history.redo} onClick={() => engine()?.redo()} title="Redo (Ctrl Shift Z)" aria-label="Redo"><RedoIcon /></button>
        </div>
        <div className="panel">
          <button className="icon-btn" onClick={() => engine()?.exportPng(board.name)} title="Download as PNG" aria-label="Download as PNG"><DownloadIcon /></button>
          {board.isOwner && (
            <button className="icon-btn danger" onClick={clearBoard} title="Clear the board" aria-label="Clear the board"><TrashIcon /></button>
          )}
        </div>
      </footer>

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function autoSize(el: HTMLTextAreaElement) {
  el.style.height = '0px';
  el.style.width = '0px';
  el.style.height = `${el.scrollHeight}px`;
  el.style.width = `${Math.max(el.scrollWidth + 4, 24)}px`;
}
