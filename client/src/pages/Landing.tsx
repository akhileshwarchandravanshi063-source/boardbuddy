import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { Footer } from '../components/Footer';
import { BrushIcon, LinkIcon, SaveIcon, UsersIcon } from '../components/Icons';
import { Logo } from '../components/Logo';

const features: { icon: ReactNode; title: string; text: string }[] = [
  { icon: <UsersIcon />, title: 'Draw together, live', text: "See everyone's strokes and cursors the moment they happen, with names attached." },
  { icon: <BrushIcon />, title: 'All the basics', text: 'Pen, lines, arrows, boxes, circles, text, eraser, colors and sizes, plus undo and redo.' },
  { icon: <LinkIcon />, title: 'Share with a link', text: 'Every board gets a short code. Send the link and your friends can join right away.' },
  { icon: <SaveIcon />, title: 'Saved automatically', text: 'Every change is stored, so your boards are waiting for you next time you log in.' },
];

export function Landing() {
  const { user } = useAuth();
  return (
    <div className="landing">
      <header className="container nav">
        <Logo />
        <nav className="nav-links">
          {user ? (
            <Link className="btn btn-primary" to="/boards">Your boards</Link>
          ) : (
            <>
              <Link className="btn btn-ghost" to="/login">Log in</Link>
              <Link className="btn btn-primary" to="/signup">Sign up free</Link>
            </>
          )}
        </nav>
      </header>

      <main>
        <section className="container hero">
          <div className="hero-copy">
            <span className="pill">Real-time collaborative whiteboard</span>
            <h1>
              Sketch ideas <span className="scribble">together</span>, in real time.
            </h1>
            <p className="lead">
              BoardBuddy is a shared canvas for your team, class or friends. Create a board, send the link,
              and everyone draws on the same page — live.
            </p>
            <div className="hero-actions">
              <Link className="btn btn-primary btn-lg" to={user ? '/boards' : '/signup'}>
                {user ? 'Open your boards' : 'Start drawing — it’s free'}
              </Link>
              {!user && <Link className="btn btn-ghost btn-lg" to="/login">I have an account</Link>}
            </div>
          </div>
          <HeroIllustration />
        </section>

        <section className="container features">
          {features.map((f) => (
            <article key={f.title} className="feature">
              <div className="feature-icon">{f.icon}</div>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </article>
          ))}
        </section>

        <section className="container steps">
          <h2>How it works</h2>
          <ol>
            <li><strong>Create a board</strong><span>Give it a name from your dashboard.</span></li>
            <li><strong>Share the link</strong><span>Friends sign in and land on the same board.</span></li>
            <li><strong>Draw together</strong><span>Everything syncs instantly and is saved.</span></li>
          </ol>
        </section>
      </main>

      <Footer />
    </div>
  );
}

function HeroIllustration() {
  return (
    <div className="hero-art" aria-hidden="true">
      <svg viewBox="0 0 480 360" width="100%">
        <defs>
          <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.2" fill="#ddd6cc" />
          </pattern>
        </defs>
        <rect width="480" height="360" rx="20" fill="#fff" />
        <rect width="480" height="360" rx="20" fill="url(#dots)" />
        <rect x="48" y="56" width="150" height="86" rx="10" fill="#1971c233" stroke="#1971c2" strokeWidth="3" />
        <text x="72" y="106" fontFamily="'Comic Sans MS', cursive" fontSize="20" fill="#1971c2">Idea</text>
        <ellipse cx="350" cy="96" rx="76" ry="46" fill="#2f9e4433" stroke="#2f9e44" strokeWidth="3" />
        <text x="312" y="103" fontFamily="'Comic Sans MS', cursive" fontSize="20" fill="#2f9e44">Plan</text>
        <path d="M200 100 C 240 80, 250 90, 270 96" fill="none" stroke="#1d2130" strokeWidth="3" strokeLinecap="round" />
        <path d="M258 86 L272 96 L258 106" fill="none" stroke="#1d2130" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M90 250 C 120 200, 160 290, 200 240 S 270 210, 300 260 S 380 280, 410 230" fill="none" stroke="#f2613f" strokeWidth="5" strokeLinecap="round" />
        <path d="M350 140 L 330 205" fill="none" stroke="#1d2130" strokeWidth="3" strokeLinecap="round" />
        <path d="M326 190 L330 206 L342 195" fill="none" stroke="#1d2130" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <g transform="translate(300 214)">
          <path d="M0 0 L0 17 L4.6 12.8 L11.8 12.4 Z" fill="#9c36b5" stroke="#fff" strokeWidth="1.5" />
          <rect x="10" y="18" width="52" height="20" rx="6" fill="#9c36b5" />
          <text x="16" y="32" fontSize="12" fontWeight="600" fill="#fff" fontFamily="system-ui">Priya</text>
        </g>
        <g transform="translate(150 150)">
          <path d="M0 0 L0 17 L4.6 12.8 L11.8 12.4 Z" fill="#e8590c" stroke="#fff" strokeWidth="1.5" />
          <rect x="10" y="18" width="46" height="20" rx="6" fill="#e8590c" />
          <text x="16" y="32" fontSize="12" fontWeight="600" fill="#fff" fontFamily="system-ui">Sam</text>
        </g>
      </svg>
    </div>
  );
}
