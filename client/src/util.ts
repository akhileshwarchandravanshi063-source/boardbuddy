export function uid(): string {
  if (typeof crypto.randomUUID === 'function' && window.isSecureContext) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  const units: [number, string][] = [
    [60, 'minute'],
    [3600, 'hour'],
    [86400, 'day'],
    [604800, 'week'],
    [2592000, 'month'],
    [31536000, 'year'],
  ];
  let [size, label] = units[0]!;
  for (const u of units) if (s >= u[0]) [size, label] = u;
  const n = Math.floor(s / size);
  return `${n} ${label}${n === 1 ? '' : 's'} ago`;
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

/** Only allow redirects to our own pages. */
export function safeNext(next: string | null, fallback = '/boards') {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : fallback;
}
