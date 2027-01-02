import type { ReactNode } from 'react';

// Extract the first URL from a string (returns absolute href or null).
// Used by ClientPortal to surface a prominent "Open link" button whenever a
// broker has included a URL in a document request description (e.g. a
// bankstatements.com.au share link). This guarantees clients never miss the
// link by it being buried as small body text.
export function extractFirstUrl(text: string | null | undefined): string | null {
  if (!text) return null;
  const regex = /((?:https?:\/\/|www\.)[^\s]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\.(?:com\.au|com|au|net|org|io|co)(?:\/[^\s]*)?)/i;
  const m = text.match(regex);
  if (!m) return null;
  const raw = m[0].replace(/[.,;:!?)]+$/, '');
  return raw.startsWith('http') ? raw : `https://${raw}`;
}
// Render text with URLs (and bare domains like bankstatements.com.au) as clickable links
export function linkify(text: string): ReactNode {
  const regex = /((?:https?:\/\/|www\.)[^\s]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\.(?:com\.au|com|au|net|org|io|co)(?:\/[^\s]*)?)/gi;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
    const raw = match[0];
    const href = raw.startsWith('http') ? raw : `https://${raw}`;
    parts.push(
      <a
        key={match.index}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary underline underline-offset-2 hover:opacity-80"
      >
        {raw}
      </a>
    );
    lastIndex = match.index + raw.length;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}
