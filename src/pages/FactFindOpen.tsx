import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { factFindCall } from '@/lib/factFindApi';

/**
 * Broker-only "Open client view": personal links are never stored, so this issues one for the applicant (the same
 * way Copy personal link does) and lands on the client's own page.
 */
export default function FactFindOpen() {
  const { applicantId } = useParams(); const [error, setError] = useState(''); const started = useRef(false);
  useEffect(() => {
    if (started.current || !applicantId) return; started.current = true;
    factFindCall({ action: 'link', applicant_id: applicantId })
      .then(result => window.location.replace(`/fact-find/${result.token}`))
      .catch(e => setError((e as Error).message || 'Could not open the client view.'));
  }, [applicantId]);
  return <main className="min-h-dvh flex items-center justify-center p-6 text-sm text-muted-foreground">
    {error ? <p role="alert" className="text-destructive">{error}</p> : <p role="status">Opening the client view…</p>}
  </main>;
}
