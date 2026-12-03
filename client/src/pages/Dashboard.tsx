import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { BoardSummary } from '../../../shared/types';
import { api } from '../api';
import { useAuth } from '../auth';
import { Footer } from '../components/Footer';
import { PlusIcon } from '../components/Icons';
import { Logo } from '../components/Logo';
import { initials, timeAgo } from '../util';

const CARD_TINTS = ['#fde8e1', '#e3effb', '#e5f5e8', '#fdf1dc', '#f2e6f8', '#def3f5'];

export function Dashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    api<{ boards: BoardSummary[] }>('/boards')
      .then((r) => setBoards(r.boards))
      .catch((e) => setError(e.message));

  useEffect(() => {
    load();
  }, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { board } = await api<{ board: BoardSummary }>('/boards', { method: 'POST', body: { name: newName.trim() || 'Untitled board' } });
      navigate(`/b/${board.code}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  function join(e: FormEvent) {
    e.preventDefault();
    // Accept a bare code or a full pasted link.
    const code = joinCode.trim().split('/').filter(Boolean).pop()?.toLowerCase() ?? '';
    if (code) navigate(`/b/${encodeURIComponent(code)}`);
  }

  async function rename(board: BoardSummary) {
    const name = prompt('Rename board', board.name)?.trim();
    if (!name || name === board.name) return;
    try {
      await api(`/boards/${board.id}`, { method: 'PATCH', body: { name } });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(board: BoardSummary) {
    const question = board.isOwner
      ? `Delete "${board.name}" for everyone? This can't be undone.`
      : `Leave "${board.name}"? You can rejoin with its link.`;
    if (!confirm(question)) return;
    try {
      await api(`/boards/${board.id}`, { method: 'DELETE' });
      setBoards((list) => list?.filter((b) => b.id !== board.id) ?? null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="dashboard">
      <header className="container nav">
        <Logo to="/boards" />
        <div className="nav-links">
          <span className="avatar" title={user?.email}>{initials(user?.name ?? '?')}</span>
          <span className="hide-sm">{user?.name}</span>
          <button className="btn btn-ghost" onClick={() => logout().then(() => navigate('/'))}>Log out</button>
        </div>
      </header>

      <main className="container dash-main">
        <h1>Your boards</h1>

        <div className="dash-actions">
          <form className="card inline-form" onSubmit={create}>
            <h2>New board</h2>
            <div className="row">
              <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} placeholder="e.g. Sprint planning" aria-label="Board name" />
              <button className="btn btn-primary" disabled={busy}><PlusIcon /> Create</button>
            </div>
          </form>
          <form className="card inline-form" onSubmit={join}>
            <h2>Join a board</h2>
            <div className="row">
              <input value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="Paste a code or link" aria-label="Board code or link" />
              <button className="btn btn-secondary" disabled={!joinCode.trim()}>Join</button>
            </div>
          </form>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}

        {boards === null ? (
          <p className="muted">Loading your boards…</p>
        ) : boards.length === 0 ? (
          <div className="empty card">
            <h2>No boards yet</h2>
            <p className="muted">Create your first board above, or join a friend’s board with their link.</p>
          </div>
        ) : (
          <ul className="board-grid">
            {boards.map((b, i) => (
              <li key={b.id} className="card board-card">
                <Link to={`/b/${b.code}`} className="board-thumb" style={{ background: CARD_TINTS[i % CARD_TINTS.length] }}>
                  <span>{b.name.slice(0, 1).toUpperCase()}</span>
                </Link>
                <div className="board-info">
                  <Link to={`/b/${b.code}`} className="board-name">{b.name}</Link>
                  <p className="muted small">
                    {b.isOwner ? 'Owned by you' : `Shared by ${b.ownerName}`} · {b.elementCount} item{b.elementCount === 1 ? '' : 's'} · {timeAgo(b.updatedAt)}
                  </p>
                  <p className="small"><span className="code">{b.code}</span></p>
                </div>
                <div className="board-actions">
                  <Link className="btn btn-secondary btn-sm" to={`/b/${b.code}`}>Open</Link>
                  {b.isOwner && <button className="btn btn-ghost btn-sm" onClick={() => rename(b)}>Rename</button>}
                  <button className="btn btn-ghost btn-sm danger" onClick={() => remove(b)}>{b.isOwner ? 'Delete' : 'Leave'}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
      <Footer />
    </div>
  );
}
