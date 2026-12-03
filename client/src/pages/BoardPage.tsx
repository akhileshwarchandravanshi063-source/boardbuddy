import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { BoardSummary } from '../../../shared/types';
import { api } from '../api';
import { useAuth } from '../auth';
import { Whiteboard } from '../board/Whiteboard';

export function BoardPage() {
  const { code = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [board, setBoard] = useState<BoardSummary | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setBoard(null);
    setError('');
    api<{ board: BoardSummary }>('/boards/join', { method: 'POST', body: { code } })
      .then((r) => {
        setBoard(r.board);
        document.title = `${r.board.name} · BoardBuddy`;
      })
      .catch((e) => setError(e.message));
    return () => {
      document.title = 'BoardBuddy — draw together, live';
    };
  }, [code]);

  if (error) {
    return (
      <div className="page-center">
        <h1>Can’t open this board</h1>
        <p className="muted">{error}</p>
        <Link className="btn btn-primary" to="/boards">Back to your boards</Link>
      </div>
    );
  }
  if (!board || !user) return <div className="page-center muted">Opening board…</div>;

  return (
    <Whiteboard
      key={board.code}
      board={board}
      onBoardDeleted={() => {
        alert('This board was deleted by its owner.');
        navigate('/boards');
      }}
    />
  );
}
