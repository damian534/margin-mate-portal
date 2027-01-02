import { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Toaster as Sonner } from '@/components/ui/sonner';
import { FileText, Upload, CheckCircle2, Shield, ExternalLink, Loader2 } from 'lucide-react';
import { Tick } from '@/components/documents/DocumentCard';
import { ClientAttention, ClientPill, ClientProgress, ClientReason, ClientSection, type ClientStatus } from '@/components/documents/ClientDocuments';
import { useUploadCheck } from '@/components/documents/UploadCheck';
import { sampleDocuments, sampleNames } from '@/lib/factFindSamples';
import { extractFirstUrl, linkify } from '@/lib/extractUrl';
import { factFindCall } from '@/lib/factFindApi';
import { FactFindDocuments } from '@/components/standalone-fact-find/FactFindDocuments';
import type { DocState } from '../../supabase/functions/_shared/factFindDocuments';
import { brokerSummary, portalGroups, statusFromRequest } from '@/lib/brokerDocuments';
import { BANKSTATEMENTS_BUTTON, bankStatementsHref, isBankStatementRequest } from '../../supabase/functions/_shared/factFindDocuments';

interface DocumentRequest {
  id: string;
  name: string;
  description: string | null;
  status: string;
  file_name: string | null;
  rejection_reason: string | null;
  applicant_id?: string | null;
  section?: string | null;
  files?: { id: string; file_name: string; uploaded_at: string }[];
}

const STATUS: Record<string, ClientStatus> = { pending: 'todo', uploaded: 'uploaded', approved: 'checked', rejected: 'again' };

export default function ClientPortal() {
  const { token } = useParams<{ token: string }>();
  const demo = token === 'preview'; const check = useUploadCheck();
  /** Set when this link names someone on the fact find: it opens the same one page their personal link does, on their documents. */
  const [person, setPerson] = useState<{ name: string; business: string; applicant: string; documents: DocState } | null>(null);
  const [loading, setLoading] = useState(true); const [sending, setSending] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [leadName, setLeadName] = useState('');
  const [applicantName, setApplicantName] = useState<string | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  const [leadEmail, setLeadEmail] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadFirstName, setLeadFirstName] = useState('');
  const [leadLastName, setLeadLastName] = useState('');
  const [documents, setDocuments] = useState<DocumentRequest[]>([]);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [marking, setMarking] = useState<Record<string, boolean>>({});
  /** The brokerage's BankStatements link; bank statement requests use it as their main action. */
  const [bankLink, setBankLink] = useState<string | null>(null);
  const [uploadShown, setUploadShown] = useState<Record<string, boolean>>({});

  useEffect(() => {
    validateAndLoad();
  }, [token]);

  const validateAndLoad = async () => {
    if (!token) { setError('Invalid link'); setLoading(false); return; }

    const urlParams = new URLSearchParams(window.location.search);
    const applicantId = urlParams.get('applicant');
    const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/client-portal?token=${encodeURIComponent(token)}${applicantId ? `&applicant=${encodeURIComponent(applicantId)}` : ''}`;
    if (demo) {
      const who = /riley/i.test(applicantId ?? '') ? 'riley' : 'jordan';
      setPerson({ name: sampleNames[who], business: 'Your broker', applicant: who, documents: sampleDocuments(who) }); setLoading(false);
      return;
    }
    if (applicantId) {
      // If this cannot be read, the page below still opens on the deal's own documents for this person.
      const own = await factFindCall({ action: 'portal_load', portal_token: token, applicant: applicantId }).catch(() => null);
      if (own?.documents) { setPerson({ name: own.name, business: own.business, applicant: applicantId, documents: own.documents }); setLoading(false); return; }
    }
    const res = await fetch(apiUrl);

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      setError(errData.error || 'This link is invalid or has expired.');
      setLoading(false);
      return;
    }

    const data = await res.json();
    setLeadId(data.lead_id);
    setLeadName(data.lead_name);
    setApplicantName(data.applicant_name || null);
    setLeadEmail(('lead_email' in data && data.lead_email) || '');
    setBankLink(bankStatementsHref(data.bank_link));
    setLeadPhone(('lead_phone' in data && data.lead_phone) || '');
    // Split lead_name into first/last
    const nameParts = (data.lead_name || '').split(' ');
    setLeadFirstName(nameParts[0] || '');
    setLeadLastName(nameParts.slice(1).join(' ') || '');
    const loadedDocuments = (data.documents || []) as DocumentRequest[];
    setDocuments(loadedDocuments);
    setLoading(false);
  };

  const handleFileUpload = async (docId: string, files: FileList | File[]) => {
    if (!leadId) return;
    const list = Array.from(files);
    if (list.length === 0) return;

    setSending(docId); let successCount = 0;
    const newFileEntries: { id: string; file_name: string; uploaded_at: string }[] = [];
    const asked = documents.find(d => d.id === docId);
    for (const picked of list) {
      const ready = await check.review(picked, { name: asked?.name ?? '', hint: asked?.description, multiple: true }); if (!ready) continue;
      const { file, checks } = ready;
      const formData = new FormData();
      formData.append('file', file);
      formData.append('token', token!);
      formData.append('document_id', docId); if (checks) formData.append('checks', JSON.stringify(checks));

      // A dropped connection is said plainly and never leaves the buttons locked.
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/client-portal-upload`, { method: 'POST', body: formData }).catch(() => null);
      if (!res) { toast.error(`We couldn’t upload “${file.name}”. Please check your connection and try again.`); continue; }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        toast.error(`${file.name}: ${errData.error || 'Upload failed'}`);
        continue;
      }
      successCount++;
      newFileEntries.push({ id: crypto.randomUUID(), file_name: file.name, uploaded_at: new Date().toISOString() });
    }

    setSending('');
    if (successCount > 0) {
      toast.success(successCount === 1 ? 'File uploaded' : `${successCount} files uploaded`);
      setDocuments(prev => prev.map(d => d.id === docId
        ? { ...d, status: 'uploaded', file_name: newFileEntries[newFileEntries.length - 1]?.file_name ?? d.file_name, files: [...(d.files || []), ...newFileEntries] }
        : d));
    }
  };

  const handleMarkComplete = async (docId: string) => {
    setMarking(prev => ({ ...prev, [docId]: true }));
    const res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/client-portal-mark-complete`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, document_id: docId }),
      }
    );
    setMarking(prev => ({ ...prev, [docId]: false }));
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      toast.error(errData.error || 'Failed to mark as completed');
      return;
    }
    toast.success('Marked as completed');
    setDocuments(prev => prev.map(d => d.id === docId
      ? { ...d, status: 'uploaded', file_name: 'Completed via bankstatements.com.au' }
      : d));
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <p className="text-muted-foreground font-[Poppins,sans-serif]">Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-md w-full">
          <CardHeader className="text-center">
            <Shield className="w-12 h-12 text-muted-foreground mx-auto mb-2" />
            <CardTitle>Link Unavailable</CardTitle>
            <CardDescription>{error}</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  if (person) return <FactFindDocuments demo={demo} door={{ portalToken: token!, applicant: person.applicant, name: person.name }} answers={{}} signed={null} business={person.business} initial={person.documents} team={[]} onDemoChange={() => undefined} onRestartDemo={() => undefined} />;
  if (!leadId) return null;

  const measure = brokerSummary(documents.map(doc => statusFromRequest({ status: doc.status, requested_at: 'sent' })));
  const again = documents.filter(doc => doc.status === 'rejected');
  // The server lists only this person's own documents.
  const own = documents.filter(doc => doc.status !== 'rejected');
  const nextId = [...again, ...portalGroups(own).flatMap(group => group.items)].find(doc => doc.status === 'rejected' || doc.status === 'pending')?.id;
  const card = (doc: DocumentRequest) => {
    // Bank statements go through the brokerage's BankStatements link, with uploading kept as the fallback.
    const bankHref = isBankStatementRequest(doc) ? (bankLink ?? bankStatementsHref(extractFirstUrl(doc.description))) : null;
    const uploadOpen = !bankHref || !!uploadShown[doc.id] || doc.status === 'rejected' || (doc.files?.length ?? 0) > 0;
    const next = doc.id === nextId; const status = STATUS[doc.status] ?? 'todo'; const files = doc.files?.length ? doc.files : doc.file_name ? [{ id: doc.id, file_name: doc.file_name, uploaded_at: '' }] : [];
    return <div key={doc.id} className="docs-card rounded-xl border border-border bg-card p-4 space-y-3" data-testid={`portal-doc-${doc.id}`}>
      <div className="space-y-1.5"><div className="flex items-start justify-between gap-3"><h3 className="min-w-0 text-base font-semibold leading-6 break-words">{doc.name}</h3>{status === 'checked' && <Tick label="Checked" />}</div><ClientPill status={status} />
        {doc.description && doc.status !== 'approved' && <p className="text-sm leading-5 text-muted-foreground whitespace-pre-wrap break-words">{linkify(doc.description)}</p>}</div>
      {doc.status === 'rejected' && <ClientReason testId="portal-reason" reason={doc.rejection_reason} />}
      {files.length > 0 && <ul className="space-y-2">{files.map(f => <li key={f.id} className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm"><FileText className="w-4 h-4 shrink-0 text-muted-foreground" /><span className="truncate">{f.file_name}</span></li>)}</ul>}
      {doc.status !== 'approved' && <>
        {bankHref && (
          <div className="space-y-2" data-testid="portal-bank-link">
            <Button asChild variant={next ? 'default' : 'outline'} className="w-full min-h-12 h-auto py-3 text-base gap-2 whitespace-normal text-center">
              <a href={bankHref} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                {BANKSTATEMENTS_BUTTON}
              </a>
            </Button>
            <p className="text-sm text-muted-foreground leading-6">Use this secure link so we get the right statements first time. You’ll sign in to your bank on BankStatements’ secure site and pick the accounts — your statements come straight to us. Once you’ve sent them, we’ll mark this received when they arrive.</p>
            {!uploadOpen && <button type="button" className="min-h-11 text-sm text-muted-foreground underline underline-offset-4" onClick={() => setUploadShown(prev => ({ ...prev, [doc.id]: true }))}>or upload a PDF instead</button>}
          </div>
        )}
        {(() => {
          const linkHref = bankHref ? null : extractFirstUrl(doc.description);
          if (!linkHref) return null;
          const isBankStatements = /bankstatements/i.test(`${doc.name} ${doc.description ?? ''}`);
          return (
            <Button
              asChild
              variant="outline"
              className="w-full h-12 text-base gap-2"
            >
              <a href={linkHref} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="w-3.5 h-3.5" />
                {isBankStatements ? 'Open bankstatements.com.au' : 'Open link'}
              </a>
            </Button>
          );
        })()}
        <input
          type="file"
          multiple
          className="hidden"
          aria-label={`Upload ${doc.name}`}
          ref={(el) => { fileInputRefs.current[doc.id] = el; }}
          onChange={(e) => {
            const files = e.target.files;
            if (files && files.length > 0) handleFileUpload(doc.id, files);
            e.target.value = '';
          }}
        />
        {uploadOpen && <Button
          variant={next && !bankHref ? 'default' : 'outline'}
          className="w-full h-12 text-base gap-2"
          disabled={!!sending}
          onClick={() => fileInputRefs.current[doc.id]?.click()}
        >
          {sending === doc.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          {sending === doc.id ? 'Uploading…' : doc.status === 'rejected'
            ? 'Upload again'
            : (doc.files && doc.files.length > 0) || doc.file_name
              ? 'Add another file'
              : 'Upload'}
        </Button>}
        {/(bankstatements\.com\.au|bankstatements)/i.test(`${doc.name} ${doc.description ?? ''}`) && (
          <Button
            variant="secondary"
            className="w-full h-12 text-base gap-2"
            disabled={!!marking[doc.id]}
            onClick={() => handleMarkComplete(doc.id)}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {marking[doc.id] ? 'Saving…' : "I've completed this via the link"}
          </Button>
        )}
      </>}
    </div>;
  };
  return <main className="ff-paper min-h-dvh font-[Poppins,sans-serif] pb-16">
    <Sonner />{check.dialog}
    <section className="docs-calm mx-auto max-w-xl space-y-7 px-5 pt-6">
      {!applicantName && <p className="rounded-xl bg-muted/70 px-4 py-3 text-sm leading-6 text-muted-foreground" data-testid="unnamed-link">This link opens {leadName}’s documents. If that isn’t you, please ask your broker for your own link.</p>}
      <ClientProgress name={`Welcome, ${applicantName || leadName}`} docs={measure} business="Your broker" {...(documents.length ? {} : { title: 'Nothing to do yet.', hint: 'No documents have been requested yet.' })} />
      <ClientAttention count={again.length}>{again.map(card)}</ClientAttention>
      {(['outstanding', 'approved'] as const).map(section => { const here = (doc: DocumentRequest) => (doc.status === 'approved') === (section === 'approved'); const mine = portalGroups(own.filter(here)); 
        return mine.length > 0 && <ClientSection key={section} section={section}>{mine.map(({ title, items }) => <div key={title} className="space-y-2"><p className="text-[13px] font-semibold text-muted-foreground">{title === 'Identity' ? 'Your ID' : title}</p>{items.map(card)}</div>)}</ClientSection>; })}
      <p className="text-sm leading-6 text-muted-foreground">Your information is sent and stored securely. If you have any questions, please contact your broker.</p>
    </section>
  </main>;
}
