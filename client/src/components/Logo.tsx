import { Link } from 'react-router-dom';

export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="logo" aria-label="BoardBuddy home">
      <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#f2613f" />
        <path d="M8 21c3-6 6-9 8-6s4 2 8-5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="24" cy="10" r="2.5" fill="#1d2130" />
      </svg>
      <span>BoardBuddy</span>
    </Link>
  );
}
