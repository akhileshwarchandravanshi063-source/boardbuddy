import { site } from '../site';
import { LinkedInLogo, MailIcon, XLogo } from './Icons';
import { Logo } from './Logo';

export function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <div className="footer-brand">
          <Logo />
          <p className="muted">A shared whiteboard for sketching ideas together, live.</p>
        </div>
        <div className="footer-contact">
          <h3>Get in touch</h3>
          <div className="social">
            <a href={site.x} target="_blank" rel="noreferrer" aria-label="X (Twitter)"><XLogo /></a>
            <a href={site.linkedIn} target="_blank" rel="noreferrer" aria-label="LinkedIn"><LinkedInLogo /></a>
            <a href={`mailto:${site.email}`} aria-label="Email"><MailIcon /></a>
          </div>
          <a className="footer-email" href={`mailto:${site.email}`}>{site.email}</a>
        </div>
      </div>
      <div className="container footer-bottom">
        © {new Date().getFullYear()} {site.name} · Built by {site.author}
      </div>
    </footer>
  );
}
