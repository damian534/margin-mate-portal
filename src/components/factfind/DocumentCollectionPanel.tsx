import { useState, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DEAL_DOC_STATUSES } from '@/components/DealProgress';
import { DEAL_DOCUMENTS_CHANGED, requestedStatus } from '@/lib/dealProgress';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { DeclineDialog, DocumentCard, NotNeededDialog, RemoveDialog, type CardSelect } from '@/components/documents/DocumentCard';
import { DocumentsView, OtherTool, type DealDocuments } from '@/components/documents/DocumentsView';
import type { NewDealDocument } from '@/lib/documentRequestFlow';
import { sampleDealDocuments } from '@/lib/factFindSamples';
import { canWaive, statusFromRequest, waiverEntry, type Waiver } from '@/lib/brokerDocuments';
import { dealUploadLink, setDocumentNeeded } from '@/lib/documentNeeded';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { scanFile } from '@/lib/documentScan';
import { toast } from 'sonner';
import { Ban, Upload, CheckCircle2, Trash2, UserPlus } from 'lucide-react';
import { z } from 'zod';
import { RequestMirDialog } from './RequestMirDialog';
import { MirRequests } from '@/components/documents/MirRequests';
import { mirBatches, type MirBatch, type MirRequestRow } from '@/lib/mirRequests';
import { MirReminderPreview, type ReminderPreview } from '@/components/documents/MirDueDate';
import { dueDay, mirDocLabel } from '../../../supabase/functions/_shared/mirDue';
import { firstNameOf } from '../../../supabase/functions/_shared/documentRecipients';
import { logAudit } from '@/lib/leadAudit';
import { documentPeople } from '@/lib/documentPeople';
import type { FactFindApplicantRow } from '@/lib/factFindBroker';
import { isValidEmail } from '@/lib/email';
import { DocumentSendDialog, type DocumentSend } from './DocumentSendDialog';
import { outcomeLines, type DocumentCopy } from '@/lib/dealDocumentSend';
import { FACT_FIND_CHANGED, askedThroughChecklist, isBankStatementRequest, requestChecklistItem, requestUntouched, requestsToSend } from '../../../supabase/functions/_shared/factFindDocuments';
import { BankStatementsChip } from '@/components/standalone-fact-find/FactFindWaitingOn';

interface DocumentRequest {
  id: string;
  lead_id: string;
  name: string;
  description: string | null;
  status: string;
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  uploaded_at: string | null;
  rejection_reason: string | null;
  reviewed_at?: string | null;
  created_at: string;
  applicant_id: string | null;
  section: string | null;
  requested_at: string | null;
  fact_find_applicant_id?: string | null;
  superseded_at?: string | null;
  /** Files up to here were rejected, then replaced. */
  rejected_copies_before?: string | null;
  removed_at?: string | null;
  /** Set while it is not needed, with the status it goes back to. */
  waiver?: unknown;
  is_mir?: boolean;
  mir_batch_id?: string | null;
  mir_requested_at?: string | null;
  files?: DocumentRequestFile[];
}

interface DocumentRequestFile {
  id: string;
  document_request_id: string;
  file_path: string;
  file_name: string;
  file_size: number | null;
  uploaded_at: string;
  /** What the upload page noticed about it (documentChecks). */
  checks?: unknown;
}

interface Applicant {
  /** Their contact on the deal card. */ contact_id?: string | null;
  id: string;
  lead_id: string;
  name: string;
  employment_type: string | null;
  display_order: number;
  email?: string | null;
  phone?: string | null;
}

interface DocumentCollectionPanelProps {
  /** Everyone on the deal's fact find; null until that is known. */
  factFindApplicants?: FactFindApplicantRow[] | null;
  /** Goes up when someone was linked to the deal from its fact find while this panel was open. */
  peopleVersion?: number;
  /** Which of its two tabs is showing: the clients' documents, or the lender's requests (MIR). */
  view?: 'documents' | 'mir';
  /** Whether its tab is showing. Coming back to it quietly picks up anything the client sent meanwhile. */
  active?: boolean;
  /** Items on each applicant's fact-find checklist (by applicant order), shown above this panel. */
  checklistKeys?: Record<number, string[]>;
  leadId: string;
  isPreviewMode: boolean;
  primaryApplicantName?: string;
  primaryApplicantEmail?: string | null;
  primaryApplicantPhone?: string | null;
  /** Lays the documents out. Without it, the panel shows its own list in the same layout. */
  children?: (deal: DealDocuments) => React.ReactNode;
  /** Co-applicant contact linked on the deal card. When provided, applicant #2 is auto-synced to mirror this contact. */
  coApplicantContact?: { id: string; first_name: string; last_name: string; email?: string | null; phone?: string | null } | null;
  /** Called when a second applicant is added inside the documents panel. Should create a contact and link it to the lead, returning the new contact id. */
  onCoApplicantAdded?: (data: { firstName: string; lastName: string; email: string; phone: string }) => Promise<string | null>;
  /** Called when the second applicant is removed inside the documents panel. Should unlink the co-applicant contact from the lead. */
  onCoApplicantRemoved?: () => Promise<void> | void;
}

type TemplateItem = { section: string; name: string; description?: string; /** The name without its year, and the year or period, when the item carries one. `name` is always the full wording. */ label?: string; year?: string };
type Template = { id: string; name: string; items: TemplateItem[] };

const FALLBACK_TEMPLATES: Template[] = [
  { id: 'fallback-payg', name: 'PAYG', items: [
    { section: 'Identity', name: 'Passport (current) or Birth Certificate' },
    { section: 'Identity', name: "Driver's licence (front)" },
    { section: 'Identity', name: "Driver's licence (back)" },
    { section: 'Income', name: 'Most recent payslip' },
    { section: 'Income', name: 'Previous payslip' },
    { section: 'Bank Statements', name: '3 months — everyday spending account (must be dated within 30 days)', description: 'Use https://bankstatements.com.au' },
    { section: 'Bank Statements', name: '3 months — savings account (must be dated within 30 days)', description: 'Use https://bankstatements.com.au' },
  ]},
  { id: 'fallback-sole-trader', name: 'Sole Trader', items: [
    { section: 'Tax Returns', name: 'Most recent year tax return' },
    { section: 'Tax Returns', name: 'Previous year tax return' },
    { section: 'Tax Returns', name: 'Most recent ATO NOA (Notice of Assessment)' },
    { section: 'Tax Returns', name: 'Previous year ATO NOA (Notice of Assessment)' },
  ]},
  { id: 'fallback-company-trust', name: 'Company/Trust', items: [
    { section: 'Tax Returns', name: 'Most recent year individual tax return' },
    { section: 'Tax Returns', name: 'Previous year individual tax return' },
    { section: 'Tax Returns', name: 'Most recent year company tax return' },
    { section: 'Tax Returns', name: 'Previous year company tax return' },
    { section: 'Tax Returns', name: 'Most recent ATO NOA (Notice of Assessment)' },
    { section: 'Tax Returns', name: 'Previous year ATO NOA (Notice of Assessment)' },
  ]},
];

const PRIMARY_APPLICANT_FALLBACK_ID = 'contact-card-primary-applicant';
const applicantSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required').max(50, 'First name is too long'),
  lastName: z.string().trim().min(1, 'Surname is required').max(50, 'Surname is too long'),
  email: z.string().trim().email('Please enter a valid email').max(255, 'Email is too long'),
  phone: z.string().trim().min(8, 'Mobile is required').max(20, 'Mobile is too long').regex(/^[+\d\s()-]+$/, 'Please enter a valid mobile'),
});

export function DocumentCollectionPanel({ factFindApplicants = [], peopleVersion = 0, active = true, view = 'documents', checklistKeys, leadId, isPreviewMode, primaryApplicantName, primaryApplicantEmail, primaryApplicantPhone, children, coApplicantContact, onCoApplicantAdded, onCoApplicantRemoved }: DocumentCollectionPanelProps) {
  const queryClient = useQueryClient();
  const [documents, setDocuments] = useState<DocumentRequest[]>([]);
  /** Fact-find checklist items: shown in the checklist above, kept here only so Download all still includes their files. */
  const [checklistDocuments, setChecklistDocuments] = useState<DocumentRequest[]>([]);
  /** Requests a broker took off the list: never asked for or counted, but their files stay openable. */
  const [removedDocuments, setRemovedDocuments] = useState<DocumentRequest[]>([]);
  const [declining, setDeclining] = useState<DocumentRequest | null>(null);
  const [removing, setRemoving] = useState<DocumentRequest | null>(null);
  const [waiving, setWaiving] = useState<DocumentRequest | null>(null);
  const [busyDoc, setBusyDoc] = useState('');
  const [editingDoc, setEditingDoc] = useState('');
  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [templates, setTemplates] = useState<Template[]>(FALLBACK_TEMPLATES);
  const [isLoading, setIsLoading] = useState(true);
  const [showAddApplicant, setShowAddApplicant] = useState(false);
  const [newApplicantFirstName, setNewApplicantFirstName] = useState('');
  const [newApplicantLastName, setNewApplicantLastName] = useState('');
  const [newApplicantType, setNewApplicantType] = useState<string>('PAYG');
  const [newApplicantEmail, setNewApplicantEmail] = useState('');
  const [newApplicantPhone, setNewApplicantPhone] = useState('');
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [isZipping, setIsZipping] = useState(false); const [packOpen, setPackOpen] = useState(false); /** The last read failed, so these lists may be missing something. */ const [unread, setUnread] = useState(false);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [savingDocId, setSavingDocId] = useState<string | null>(null);
  const [mirOpen, setMirOpen] = useState(false); const [mirRequests, setMirRequests] = useState<MirRequestRow[]>([]);
  const [resendingBatchId, setResendingBatchId] = useState<string | null>(null);
  // The lead broker's unique bankstatements.com.au share link, loaded from
  // profiles.bankstatements_url. Used to auto-fill the description on every
  // Bank Statements document request so clients never get the generic homepage.
  const [brokerBankUrl, setBrokerBankUrl] = useState<string>('');

  const factFindPeople = factFindApplicants ?? [];
  const primaryName = primaryApplicantName?.trim() || 'Primary Applicant';
  const primaryEmail = primaryApplicantEmail?.trim() || null;
  const primaryPhone = primaryApplicantPhone?.trim() || null;
  const isPrimaryFallback = (id: string | null) => id === PRIMARY_APPLICANT_FALLBACK_ID;
  /** Whose document it is. One saved against nobody is the main applicant's. */
  const ownerOf = (doc: { applicant_id: string | null }) => applicants.find(a => a.id === doc.applicant_id) ?? applicants.find(a => a.display_order === 0);

  useEffect(() => {
    setIsLoading(true);
    setApplicants([
      { id: PRIMARY_APPLICANT_FALLBACK_ID, lead_id: leadId, name: primaryName, employment_type: 'PAYG', display_order: 0, email: primaryEmail, phone: primaryPhone },
    ]);
    setDocuments([]); setMirRequests([]);
    setRemovedDocuments([]);
    fetchAll();
  }, [leadId, primaryName, primaryEmail, primaryPhone]);

  // The panel stays in place while another tab shows. On return, read again only if it has been a while.
  const leftAt = useRef<number | null>(null);
  useEffect(() => {
    if (!active) { leftAt.current = Date.now(); return; }
    if (leftAt.current && !isPreviewMode && Date.now() - leftAt.current > 30_000) void fetchAll();
    leftAt.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  /** On the fact find, so managed there: never renamed, re-addressed or removed from here. */
  const onFactFind = (row: { id: string; name: string }) => factFindPeople.some(person => person.source_applicant_id === row.id || (person.display_order !== 0 && person.name.trim().toLowerCase() === row.name.trim().toLowerCase()));
  // Sync from deal card → docs panel: a co-applicant contact staff link on the deal also gets a place in this list. People on
  // the fact find get theirs from the database's own sync, so they are left alone.
  useEffect(() => {
    if (isPreviewMode || !coApplicantContact || isLoading || unread || !factFindApplicants) return;
    const fullName = `${coApplicantContact.first_name ?? ''} ${coApplicantContact.last_name ?? ''}`.trim();
    if (!fullName) return;
    const email = coApplicantContact.email ?? null;
    const phone = coApplicantContact.phone ?? null;
    const others = applicants.filter(a => a.display_order !== 0); const linked = others.find(a => a.contact_id === coApplicantContact.id) ?? others.find(a => a.name.trim().toLowerCase() === fullName.toLowerCase());
    if (linked && onFactFind(linked)) return;
    const existing = linked ?? others.find(a => a.display_order === 1 && !onFactFind(a));
    if (!existing && factFindPeople.some(person => person.display_order !== 0 && ((email && person.email?.trim().toLowerCase() === email.trim().toLowerCase()) || person.name.trim().toLowerCase() === fullName.toLowerCase()))) return;
    (async () => {
      if (!existing) {
        const { data, error } = await supabase.from('lead_applicants').insert({
          lead_id: leadId, name: fullName, employment_type: 'PAYG', display_order: Math.max(0, ...applicants.map(a => a.display_order)) + 1, email, phone, contact_id: coApplicantContact.id,
        } as any).select().single();
        if (!error && data) {
          setApplicants(prev => [...prev, data as Applicant]);
        }
      } else if (existing.name !== fullName || (existing.email ?? null) !== email || (existing.phone ?? null) !== phone) {
        const { data, error } = await supabase.from('lead_applicants')
          .update({ name: fullName, email, phone } as any)
          .eq('id', existing.id).select().single();
        if (!error && data) {
          setApplicants(prev => prev.map(a => a.id === existing.id ? (data as Applicant) : a));
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coApplicantContact?.id, coApplicantContact?.first_name, coApplicantContact?.last_name, coApplicantContact?.email, coApplicantContact?.phone, isLoading, !factFindApplicants]);
  // Someone was just linked from the fact find: read the people again, keeping the page as it is.
  useEffect(() => { if (peopleVersion && !isPreviewMode) void fetchAll(); }, [peopleVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchTemplates = async (brokerId?: string | null) => {
    if (isPreviewMode) return;
    // Scope templates to the lead's broker so super-admin viewers don't see
    // duplicate checklists pulled from other tenants.
    let q = (supabase as any)
      .from('document_templates')
      .select('id, name, items, broker_id')
      .order('display_order');
    if (brokerId) q = q.eq('broker_id', brokerId);
    const { data } = await q;
    if (data && data.length) {
      setTemplates(data.map((t: any) => ({ id: t.id, name: t.name, items: (t.items as TemplateItem[]) || [] })));
    }
  };

  const fetchAll = async () => {
    if (isPreviewMode) {
      setApplicants([
        { id: PRIMARY_APPLICANT_FALLBACK_ID, lead_id: leadId, name: primaryName, employment_type: 'PAYG', display_order: 0, email: primaryEmail, phone: primaryPhone },
      ]);
      const made = sampleDealDocuments(leadId);
      if (made.applicants.length) setApplicants(current => [...current, ...made.applicants]);
      setDocuments([...made.documents, ...made.mir.documents]); setMirRequests(made.mir.requests);
      setIsLoading(false);
      return;
    }
    let missed = false; const [{ data: apps, error: appsError }, { data: docs, error: docsError }, { data: leadRow }, { data: mirRows, error: mirError }] = await Promise.all([
      supabase.from('lead_applicants').select('*').eq('lead_id', leadId).order('display_order'),
      supabase.from('document_requests').select('*').eq('lead_id', leadId).order('created_at').order('id'),
      supabase.from('leads').select('broker_id').eq('id', leadId).maybeSingle(),
      supabase.from('mir_requests').select('id, lender, message, requested_at, due_date').eq('lead_id', leadId).order('requested_at', { ascending: false }).order('id').limit(1000),
    ]);
    if (appsError || docsError || mirError) missed = true;
    if (mirRows) setMirRequests(mirRows);
    const brokerId = (leadRow as any)?.broker_id;
    if (brokerId) {
      const { data: brokerProfile } = await supabase
        .from('profiles')
        .select('bankstatements_url')
        .eq('user_id', brokerId)
        .maybeSingle();
      setBrokerBankUrl(((brokerProfile as any)?.bankstatements_url as string) || '');
    }
    await fetchTemplates(brokerId);
    let appList = ((apps as Applicant[]) || []).map(app => app.display_order === 0 ? {
      ...app,
      email: app.email || primaryEmail,
      phone: app.phone || primaryPhone,
    } : app);
    // Applicant 1 always comes from the contact card, even before it is saved to lead_applicants.
    const hasPrimaryApplicant = appList.some(app => app.display_order === 0);
    if (!hasPrimaryApplicant && primaryName) {
      const fallbackApplicant: Applicant = {
        id: PRIMARY_APPLICANT_FALLBACK_ID,
        lead_id: leadId,
        name: primaryName,
        employment_type: 'PAYG',
        display_order: 0,
        email: primaryEmail,
        phone: primaryPhone,
      };
      appList = [fallbackApplicant, ...appList];
    }
    setApplicants(appList);
    // Fetch all uploaded files for these document requests
    // Fact-find checklist items are listed, with their files, in the requested-documents checklist above this panel;
    // only superseded ID files stay here so they remain viewable.
    const docList = (docs as DocumentRequest[]) || [];
    const onChecklist = (d: DocumentRequest) => !!d.fact_find_applicant_id && !d.superseded_at;
    const docIds = docList.map(d => d.id);
    let filesByDoc: Record<string, DocumentRequestFile[]> = {};
    if (docIds.length > 0) {
      const { data: files, error: filesError } = await (supabase as any)
        .from('document_request_files')
        .select('id, document_request_id, file_path, file_name, file_size, uploaded_at, checks')
        .in('document_request_id', docIds)
        .order('uploaded_at', { ascending: true });
      if (filesError) missed = true;
      for (const f of (files || []) as DocumentRequestFile[]) {
        (filesByDoc[f.document_request_id] ||= []).push(f);
      }
    }
    const withFiles = docList.map(d => ({ ...d, files: filesByDoc[d.id] || [] }));
    setDocuments(withFiles.filter(d => !d.removed_at && !onChecklist(d)));
    setChecklistDocuments(withFiles.filter(d => !d.removed_at && onChecklist(d)));
    setRemovedDocuments(withFiles.filter(d => d.removed_at && !d.fact_find_applicant_id));
    setUnread(missed); setIsLoading(false);
  };

  /** After a change here: reload this list, and every progress figure for the deal. */
  const refreshAll = async () => {
    await fetchAll();
    if (isPreviewMode) return;
    void queryClient.invalidateQueries({ queryKey: [DEAL_DOC_STATUSES, leadId] });
    window.dispatchEvent(new Event(DEAL_DOCUMENTS_CHANGED));
  };

  const ensurePersistedApplicantId = async (applicantId: string | null) => {
    if (!isPrimaryFallback(applicantId) || isPreviewMode) return applicantId;

    const { data: existing } = await supabase
      .from('lead_applicants')
      .select('*')
      .eq('lead_id', leadId)
      .eq('display_order', 0)
      .limit(1)
      .maybeSingle();

    if (existing) {
      const savedApplicant = existing as Applicant;
      if (!savedApplicant.email || !savedApplicant.phone) {
        const contactUpdates: Partial<Applicant> = {};
        if (!savedApplicant.email && primaryEmail) contactUpdates.email = primaryEmail;
        if (!savedApplicant.phone && primaryPhone) contactUpdates.phone = primaryPhone;
        if (Object.keys(contactUpdates).length) {
          await supabase.from('lead_applicants').update(contactUpdates as any).eq('id', savedApplicant.id);
        }
        savedApplicant.email = savedApplicant.email || primaryEmail;
        savedApplicant.phone = savedApplicant.phone || primaryPhone;
      }
      setApplicants(prev => prev.map(app => isPrimaryFallback(app.id) ? savedApplicant : app));
      return savedApplicant.id;
    }

    const { data, error } = await supabase.from('lead_applicants').insert({
      lead_id: leadId, name: primaryName, employment_type: 'PAYG', display_order: 0, email: primaryEmail, phone: primaryPhone,
    }).select().single();

    if (error || !data) {
      toast.error('Could not save the contact card applicant');
      return null;
    }

    const savedApplicant = data as Applicant;
    setApplicants(prev => prev.map(app => isPrimaryFallback(app.id) ? savedApplicant : app));
    return savedApplicant.id;
  };

  const addApplicant = async () => {
    const parsed = applicantSchema.safeParse({
      firstName: newApplicantFirstName,
      lastName: newApplicantLastName,
      email: newApplicantEmail,
      phone: newApplicantPhone,
    });
    if (!parsed.success) {
      toast.error(parsed.error.errors[0]?.message || 'Please enter the applicant details');
      return;
    }
    const applicantName = `${parsed.data.firstName} ${parsed.data.lastName}`.trim();
    const order = applicants.length;
    if (!isPreviewMode && applicants.some(app => isPrimaryFallback(app.id))) {
      const primaryApplicantId = await ensurePersistedApplicantId(PRIMARY_APPLICANT_FALLBACK_ID);
      if (!primaryApplicantId) return;
    }
    if (isPreviewMode) {
      const newApp = { id: `prev-${Date.now()}`, lead_id: leadId, name: applicantName, employment_type: newApplicantType, display_order: order, email: parsed.data.email, phone: parsed.data.phone };
      setApplicants(prev => [...prev, newApp]);
    } else {
      const { data, error } = await supabase.from('lead_applicants').insert({
        lead_id: leadId, name: applicantName, employment_type: newApplicantType, display_order: order,
        email: parsed.data.email, phone: parsed.data.phone,
      } as any).select().single();
      if (error) { toast.error('Failed: ' + error.message); return; }
      setApplicants(prev => [...prev, data as Applicant]);
      // Sync to deal card: if this is the second applicant and no co-applicant is linked yet, create the contact and link it.
      if (order === 1 && onCoApplicantAdded && !coApplicantContact) {
        try {
          await onCoApplicantAdded({
            firstName: parsed.data.firstName,
            lastName: parsed.data.lastName,
            email: parsed.data.email,
            phone: parsed.data.phone,
          });
        } catch (e) {
          console.warn('Co-applicant sync to deal card failed', e);
        }
      }
    }
    toast.success('Applicant added');
    setNewApplicantFirstName('');
    setNewApplicantLastName('');
    setNewApplicantEmail('');
    setNewApplicantPhone('');
    setShowAddApplicant(false);
  };

  const removeApplicant = async (id: string) => {
    const applicant = applicants.find(a => a.id === id);
    if (applicant?.display_order === 0) {
      toast.error('The first applicant comes from the contact card');
      return;
    }
    if (!confirm('Remove this applicant and all their document requests?')) return;
    if (!isPreviewMode) {
      const docsToRemove = documents.filter(d => d.applicant_id === id);
      for (const d of docsToRemove) {
        if (d.file_path) await supabase.storage.from('client-documents').remove([d.file_path]);
      }
      await supabase.from('document_requests').delete().eq('applicant_id', id);
      await supabase.from('lead_applicants').delete().eq('id', id);
    }
    setApplicants(prev => prev.filter(a => a.id !== id));
    setDocuments(prev => prev.filter(d => d.applicant_id !== id));
    // Sync to deal card: if removing applicant 2, also unlink the co-applicant contact from the lead.
    const onCard = !!coApplicantContact && (applicant?.contact_id === coApplicantContact.id || applicant?.name.trim().toLowerCase() === `${coApplicantContact.first_name} ${coApplicantContact.last_name}`.trim().toLowerCase());
    if (onCard && onCoApplicantRemoved) {
      try { await onCoApplicantRemoved(); } catch (e) { console.warn('Co-applicant unlink failed', e); }
    }
    toast.success('Applicant removed');
  };

  /** Saves the documents of a confirmed request, not requested until their email has gone. Returns the way back, for when the rest of the request cannot be saved. */
  const createDocuments = async (rows: NewDealDocument[]) => {
    if (isPreviewMode) {
      setDocuments(prev => [...prev, ...rows.map(row => ({ ...row, lead_id: leadId, status: 'pending', file_path: null, file_name: null, file_size: null, uploaded_at: null, rejection_reason: null, created_at: new Date().toISOString(), requested_at: null }))]);
      return async () => setDocuments(prev => prev.filter(d => !rows.some(row => row.id === d.id)));
    }
    // The main applicant may not have a saved row on the deal yet.
    const primaryId = rows.some(row => isPrimaryFallback(row.applicant_id)) ? await ensurePersistedApplicantId(PRIMARY_APPLICANT_FALLBACK_ID) : null;
    if (rows.some(row => isPrimaryFallback(row.applicant_id)) && !primaryId) throw new Error('The main applicant could not be saved.');
    const { error } = await supabase.from('document_requests').insert(rows.map(row => ({ ...row, lead_id: leadId, applicant_id: isPrimaryFallback(row.applicant_id) ? primaryId : row.applicant_id })));
    if (error) throw new Error('The documents could not be saved.');
    return async () => { await supabase.from('document_requests').delete().in('id', rows.map(row => row.id)); };
  };

  /** Takes one request off the client's list and the counts. The row and its files are kept, and nothing is sent. */
  const removeDocumentRequest = async (doc: DocumentRequest) => {
    const removedAt = new Date().toISOString();
    if (isPreviewMode) {
      setDocuments(prev => prev.filter(d => d.id !== doc.id));
      setRemovedDocuments(prev => [...prev, { ...doc, removed_at: removedAt }]);
      setRemoving(null);
      toast.success('Request removed. Sample — nothing saved or sent.');
      return;
    }
    setBusyDoc(doc.id);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const { data, error } = await supabase.from('document_requests').update({ removed_at: removedAt, removed_by: auth?.user?.id ?? null }).eq('id', doc.id).is('removed_at', null).select('id');
      if (error) { toast.error('Could not remove this request. Please try again.'); return; }
      if (data?.length) {
        const applicant = ownerOf(doc); const kept = filesOf(doc).length;
        await logAudit(leadId, `📄 Document request removed: "${doc.name}"${applicant ? ` (${applicant.name})` : ''}${kept ? ` — ${kept} uploaded file${kept === 1 ? '' : 's'} kept on record` : ''}. Nothing was sent to the client.`, { isPreview: isPreviewMode });
      }
      setRemoving(null);
      toast.success('Request removed. Nothing was sent to the client.');
      await refreshAll();
    } finally { setBusyDoc(''); }
  };

  /** Marks one document as not needed, or needed again. The database records who and why; nothing is ever sent. */
  const setNeeded = async (doc: DocumentRequest, needed: boolean, reason = '') => {
    const done = needed ? 'Back on their list. Nothing was sent.' : 'Marked as not needed. Nothing was sent to the client.';
    if (isPreviewMode) {
      setDocuments(prev => prev.map(d => d.id !== doc.id ? d : needed ? { ...d, status: (d.waiver as { from?: string } | null)?.from ?? 'pending', waiver: null } : { ...d, status: 'waived', waiver: { at: new Date().toISOString(), by_name: 'Sample Broker', reason, from: d.status } }));
      onSampleHistory.current?.(waiverEntry(ownerOf(doc)?.name ?? primaryName, doc.name, needed, reason, 'Sample Broker')); setWaiving(null); toast.success(`${done} Sample — nothing saved.`); return;
    }
    setBusyDoc(doc.id);
    try { await setDocumentNeeded({ requestId: doc.id }, needed, reason); setWaiving(null); toast.success(done); window.dispatchEvent(new Event(FACT_FIND_CHANGED)); await refreshAll(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusyDoc(''); }
  };
  /** Sample mode: how the screen showing the fact find's history is told about a change made on this list. */
  const onSampleHistory = useRef<((entry: ReturnType<typeof waiverEntry>) => void) | null>(null);

  const handleFileUpload = async (docId: string, files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    // The same advice as a client's upload gets, shown on the row. Staff are never stopped or asked.
    const asked = documents.find(d => d.id === docId); const found = await Promise.all(list.map(file => scanFile(file, { name: asked?.name ?? '', hint: asked?.description })));
    if (isPreviewMode) {
      setDocuments(prev => prev.map(d => d.id === docId ? {
        ...d, status: 'uploaded', rejected_copies_before: d.status === 'rejected' ? d.reviewed_at ?? new Date().toISOString() : d.rejected_copies_before,
        file_name: list[list.length - 1].name,
        file_size: list[list.length - 1].size,
        uploaded_at: new Date().toISOString(),
        files: [...(d.files || []), ...list.map((f, i) => ({
          id: `prev-${Date.now()}-${i}`,
          document_request_id: docId,
          file_path: URL.createObjectURL(f),
          file_name: f.name,
          file_size: f.size,
          uploaded_at: new Date().toISOString(),
          checks: found[i],
        }))],
      } : d));
      return;
    }
    let lastPath = '';
    let lastFile: File | null = null;
    let uploadedCount = 0;
    for (const file of list) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const uniquePrefix = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const filePath = `${leadId}/${docId}/${uniquePrefix}-${safeName}`;
      const { error } = await supabase.storage.from('client-documents').upload(filePath, file, { upsert: false });
      if (error) { toast.error(`${file.name}: ${error.message}`); continue; }
      await (supabase as any).from('document_request_files').insert({
        document_request_id: docId, lead_id: leadId, file_path: filePath,
        file_name: file.name, file_size: file.size, content_type: file.type || null,
        uploaded_by_client: false, ...(found[list.indexOf(file)] ? { checks: found[list.indexOf(file)] } : {}),
      });
      lastPath = filePath; lastFile = file; uploadedCount++;
    }
    if (uploadedCount === 0) return;
    await supabase.from('document_requests').update({
      file_path: lastPath, file_name: lastFile!.name, file_size: lastFile!.size,
      status: 'uploaded', uploaded_at: new Date().toISOString(),
    }).eq('id', docId);
    const doc = documents.find(d => d.id === docId);
    const applicant = doc ? ownerOf(doc) : null;
    await logAudit(leadId, `📄 Uploaded ${uploadedCount} file(s) for "${doc?.name || 'document'}"${applicant ? ` — ${applicant.name}` : ''}`, { isPreview: isPreviewMode });
    toast.success(uploadedCount === 1 ? 'Uploaded' : `${uploadedCount} files uploaded`);
    refreshAll();
  };

  /** The files a request holds, including an older request that kept a single file on itself. */
  const filesOf = (doc: DocumentRequest) => doc.files?.length ? doc.files : doc.file_path ? [{ id: doc.id, document_request_id: doc.id, file_path: doc.file_path, file_name: doc.file_name || 'Document', file_size: doc.file_size, uploaded_at: doc.uploaded_at || '' }] : [];

  const updateStatus = async (docId: string, status: string, rejectionReason?: string) => {
    const reviewed = status === 'approved' || status === 'rejected';
    const reason = status === 'rejected' ? rejectionReason || null : null;
    if (isPreviewMode) {
      setDocuments(prev => prev.map(d => d.id === docId ? { ...d, status, rejection_reason: reason, reviewed_at: reviewed ? new Date().toISOString() : null } : d));
      return;
    }
    setBusyDoc(docId);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await supabase.from('document_requests').update({ status, rejection_reason: reason, reviewed_by: reviewed ? auth?.user?.id ?? null : null, reviewed_at: reviewed ? new Date().toISOString() : null }).eq('id', docId);
      if (error) { toast.error('Could not save this. Please try again.'); return; }
      const doc = documents.find(d => d.id === docId);
      if (doc && reviewed) {
        const applicant = ownerOf(doc);
        await logAudit(leadId, `📄 ${status === 'approved' ? 'Approved' : 'Rejected — needs re-upload:'} "${doc.name}"${applicant ? ` (${applicant.name})` : ''}${reason ? `\nReason: ${reason}` : ''}`, { isPreview: isPreviewMode });
      }
      if (reviewed) toast.success(status === 'approved' ? 'Approved.' : 'Rejected. No email was sent.');
      await refreshAll();
    } finally { setBusyDoc(''); }
  };

  /** Every uploaded file across all document requests. */
  const allUploadedFiles = [...documents, ...checklistDocuments].flatMap(d => {
    const files = (d.files || []).map(f => ({ path: f.file_path, name: f.file_name, label: d.name }));
    if (!files.length && d.file_path) files.push({ path: d.file_path, name: d.file_name || 'document', label: d.name });
    return files;
  });
  const uploadedFileCount = allUploadedFiles.length;

  /**
   * Build the ZIP server-side (edge function, service-role storage access) so the
   * download can never silently produce an empty archive because of storage RLS.
   */
  const downloadAllAsZip = async () => {
    if (isPreviewMode) { toast.info('Not available in preview'); return; }
    if (!uploadedFileCount) { toast.error('No uploaded documents'); return; }
    setIsZipping(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) { toast.error('Please sign in again'); return; }

      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/download-documents-zip`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string,
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ leadId }),
        },
      );

      if (!res.ok) {
        let message = 'Failed to build ZIP';
        try { message = (await res.json()).error || message; } catch { /* non-JSON */ }
        toast.error(message);
        return;
      }

      const blob = await res.blob();
      if (!blob.size) { toast.error('The ZIP came back empty — please try again'); return; }

      const failed = Number(res.headers.get('X-Zip-Failed-Count') || 0);
      const included = Number(res.headers.get('X-Zip-File-Count') || 0);

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(primaryApplicantName || 'client').replace(/[^a-z0-9]+/gi, '_')}_documents.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);

      if (failed > 0) toast.warning(`Downloaded ${included} file${included === 1 ? '' : 's'} · ${failed} could not be read`);
      else toast.success(`Downloaded ${included} file${included === 1 ? '' : 's'}`);
    } catch (e) {
      console.error(e);
      toast.error('Failed to build ZIP');
    } finally {
      setIsZipping(false);
    }
  };




  const deleteUploadedFile = async (docId: string, file: DocumentRequestFile) => {
    if (!confirm(`Delete the file “${file.file_name}”? This cannot be undone.`)) return;
    if (isPreviewMode) {
      setDocuments(prev => prev.map(d => d.id === docId ? { ...d, files: (d.files || []).filter(f => f.id !== file.id) } : d));
      return;
    }
    await supabase.storage.from('client-documents').remove([file.file_path]);
    await (supabase as any).from('document_request_files').delete().eq('id', file.id);
    // If the deleted file was the "latest" pointer on the parent, update it
    const doc = documents.find(d => d.id === docId);
    if (doc?.file_path === file.file_path) {
      const remaining = (doc.files || []).filter(f => f.id !== file.id);
      const newest = remaining[remaining.length - 1];
      await supabase.from('document_requests').update({
        file_path: newest?.file_path ?? null,
        file_name: newest?.file_name ?? null,
        file_size: newest?.file_size ?? null,
        status: newest ? 'uploaded' : 'pending',
        uploaded_at: newest?.uploaded_at ?? null,
      }).eq('id', docId);
    }
    refreshAll();
  };

  const updateDocumentName = (docId: string, value: string) => {
    setDocuments(prev => prev.map(d => d.id === docId ? { ...d, name: value } : d));
  };

  const saveDocumentName = async (docId: string) => {
    const current = documents.find(d => d.id === docId);
    const trimmed = current?.name.trim() || '';
    if (!trimmed) {
      toast.error('Document name is required');
      return;
    }
    updateDocumentName(docId, trimmed);
    if (!isPreviewMode) {
      setSavingDocId(docId);
      const { error } = await supabase.from('document_requests').update({ name: trimmed }).eq('id', docId);
      setSavingDocId(null);
      if (error) { toast.error('Rename failed'); refreshAll(); return; }
    }
  };

  const updateDocumentDescription = (docId: string, value: string) => {
    setDocuments(prev => prev.map(d => d.id === docId ? { ...d, description: value } : d));
  };

  const saveDocumentDescription = async (docId: string) => {
    const current = documents.find(d => d.id === docId);
    const value = (current?.description ?? '').trim();
    if (isPreviewMode) return;
    const { error } = await supabase
      .from('document_requests')
      .update({ description: value || null })
      .eq('id', docId);
    if (error) toast.error('Could not save note');
  };

  // A deal document that asks for something already on the fact-find checklist above: the checklist item is the one
  // shown. Only documents nobody has acted on are hidden, so files, sent requests and reminders always stay in view.
  const checklistItemFor = (d: DocumentRequest) => requestChecklistItem(d, id => applicants.find(a => a.id === id)?.display_order, checklistKeys);
  // Lender requests live on their own MIR tab: never in the client documents, their counts or what can be re-requested.
  const clientDocs = documents.filter(d => !d.is_mir);
  const duplicateDocs = clientDocs.filter(d => requestUntouched(d) && !!checklistItemFor(d));
  const hiddenIds = new Set(showDuplicates ? [] : duplicateDocs.map(d => d.id));
  const listedDocs = clientDocs.filter(d => !hiddenIds.has(d.id));

  // A document the client is asked for through the fact-find checklist is counted there, not twice.
  const counted = (d: DocumentRequest) => !askedThroughChecklist(d, !!checklistItemFor(d));
  // Duplicates of a fact-find checklist item are never sent, shown or not: the client is asked for those through the checklist.
  const toSend = requestsToSend(clientDocs, d => !!checklistItemFor(d));

  /** The request waiting for its last check, if any. Nothing is saved or sent while it is only open. */
  const [sending, setSending] = useState<(DocumentSend & { batchId?: string; lender?: string | null }) | null>(null);
  /** Splits documents between the applicants they are for: each gets their own email, address and link. */
  const copiesFor = (docs: DocumentRequest[], payload: (docs: DocumentRequest[]) => Record<string, unknown>): DocumentCopy[] => {
    const people = new Map<string, DocumentRequest[]>();
    for (const doc of docs) { const applicant = ownerOf(doc); const id = applicant?.id ?? PRIMARY_APPLICANT_FALLBACK_ID; people.set(id, [...(people.get(id) ?? []), doc]); }
    return [...people].map(([id, own]) => {
      const applicant = applicants.find(a => a.id === id); const primary = !applicant || applicant.display_order === 0;
      return { id, name: applicant?.name || primaryName, email: isValidEmail(applicant?.email) ? applicant!.email!.trim() : primary && isValidEmail(primaryEmail) ? primaryEmail : null, count: own.length, docIds: own.map(d => d.id), payload: { lead_id: leadId, app_url: 'https://connect.margin.com.au', applicant_id: isPrimaryFallback(id) ? null : id, ...payload(own) } };
    });
  };
  /** Each person's own email content: what is waiting, then what was sent back with the reason. */
  const requestCopies = (list: DocumentRequest[]) => copiesFor(list, docs => {
    // Rejected documents go in their own "action required" section with reasons.
    const waiting = docs.filter(d => d.status !== 'rejected'); const sections = [...new Set(waiting.map(d => d.section || 'Other'))];
    return { mode: 'documents', document_names: waiting.map(d => d.name), document_groups: sections.map(section => ({ section, names: waiting.filter(d => (d.section || 'Other') === section).map(d => d.name) })), rejected_documents: docs.filter(d => d.status === 'rejected').map(d => ({ name: d.name, reason: d.rejection_reason || '', section: d.section || 'Other' })) };
  });
  const openMirResend = async (batchId: string, docs: DocumentRequest[]) => {
    if (isPreviewMode) { toast.success('Sample mode — no email was sent'); return; }
    setResendingBatchId(batchId);
    try {
      const { data: batch, error } = await (supabase as any).from('mir_requests').select('*').eq('id', batchId).maybeSingle();
      if (error || !batch) { toast.error('Could not load original MIR'); return; }
      const copies = copiesFor(docs, own => ({ document_names: own.map(d => d.name), lender: batch.lender || undefined, message: batch.message || undefined, from_email: batch.from_email, from_name: batch.from_name || undefined, reply_to: batch.from_email })).map(copy => ({ ...copy, payload: { ...copy.payload, applicant_id: copy.id } }));
      setSending({ title: 'Resend the lender document request?', sender: 'send-mir-request', copies, batchId, lender: batch.lender });
    } finally { setResendingBatchId(null); }
  };
  const [reminder, setReminder] = useState<ReminderPreview | null>(null); const brokerName = useRef<string | null>(null);
  /** Saves when the lender needs a request by. Nothing is sent; the change is noted on the deal. */
  const saveDueDate = async (id: string, due: string | null): Promise<boolean> => {
    if (!isPreviewMode) {
      const { data, error } = await supabase.from('mir_requests').update({ due_date: due }).eq('id', id).select('id');
      if (error || !data?.length) { toast.error('Could not save the due date. Please try again.'); return false; }
      const lender = mirRequests.find(row => row.id === id)?.lender?.trim();
      await logAudit(leadId, `📨 MIR due date${lender ? ` (${lender})` : ''} ${due ? `set to ${dueDay(due)}` : 'cleared'}. Nothing was sent.`);
    }
    setMirRequests(rows => rows.map(row => row.id === id ? { ...row, due_date: due } : row));
    toast.success(isPreviewMode ? 'Due date changed. Sample — not saved.' : due ? 'Due date saved.' : 'Due date cleared.');
    return true;
  };
  /** The reminder's own words for everyone who still owes something on this request. */
  const previewReminder = async (batch: MirBatch<DocumentRequest>) => {
    if (!brokerName.current && !isPreviewMode) { const { data: lead } = await supabase.from('leads').select('broker_id').eq('id', leadId).maybeSingle(); if (lead?.broker_id) brokerName.current = (await supabase.from('profiles').select('full_name').eq('user_id', lead.broker_id).maybeSingle()).data?.full_name ?? null; }
    const owing = batch.documents.filter(doc => doc.status === 'pending' || doc.status === 'rejected'); const names = [...new Set(owing.map(doc => ownerOf(doc)?.name ?? primaryName))];
    setReminder({ lender: batch.lender, due: batch.dueDate!, brokerName: isPreviewMode ? 'Sample Broker' : brokerName.current, people: names.map(name => ({ name, firstName: firstNameOf(name), documents: owing.filter(doc => (ownerOf(doc)?.name ?? primaryName) === name).map(mirDocLabel) })) });
  };
  /** Marks and records only what went: someone whose email failed keeps their documents as they were, ready to retry. */
  const afterSend = async (copies: DocumentCopy[], results: Record<string, { status: string; error?: string }>, sentNow: DocumentCopy[]) => {
    const mir = sending?.sender === 'send-mir-request'; const nowIso = new Date().toISOString();
    // With no address saved the request is still marked, as before, so the document shows on a link staff share themselves.
    // An unconfirmed email may have arrived, so its documents must be there when the client opens the link.
    if (isPreviewMode) { setDocuments(prev => prev.map(d => sentNow.some(copy => copy.docIds.includes(d.id)) ? { ...d, requested_at: nowIso } : d)); return; }
    const reached = [...sentNow, ...copies.filter(copy => results[copy.id]?.status === 'unknown')];
    const marked = reached.length ? [...reached, ...copies.filter(copy => !copy.email)].flatMap(copy => copy.docIds) : [];
    if (marked.length) {
      const { error } = await supabase.from('document_requests').update({ requested_at: nowIso, ...(mir ? { mir_requested_at: nowIso } : {}) } as any).in('id', marked);
      if (error) toast.error('The email was sent, but the documents could not be marked as requested.');
    }
    const { data: userData } = await supabase.auth.getUser(); const total = copies.reduce((sum, copy) => sum + copy.count, 0);
    const heading = mir ? `📨 MIR resent${sending?.lender ? ` (${sending.lender})` : ''}` : `📄 Document request: ${total} outstanding document${total === 1 ? '' : 's'}`;
    await supabase.from('notes').insert({ lead_id: leadId, content: `${heading}\n${outcomeLines(copies, results).join('\n')}`, author_id: userData?.user?.id ?? null } as any);
    await refreshAll();
  };

  // Sample mode has no saved rows to count, so the header's figure is given this list's own.
  const sampleStatuses = isPreviewMode ? JSON.stringify(listedDocs.filter(counted).map(requestedStatus)) : '';
  useEffect(() => { if (sampleStatuses) queryClient.setQueryData([DEAL_DOC_STATUSES, leadId], JSON.parse(sampleStatuses)); }, [sampleStatuses, leadId, queryClient]);

  const documentCard = (doc: DocumentRequest, options?: { select?: CardSelect; group?: string; who?: string }) => {
        const files = filesOf(doc); const status = statusFromRequest(doc);
        // Marked complete by the client through a link: something has arrived, but no file is held here.
        const marked = !files.length && !!doc.file_name && doc.status !== 'pending';
        const provided = files.length > 0 || marked;
        const quiet = 'h-10 sm:h-9 gap-2';
        return <DocumentCard key={doc.id} testId={`deal-doc-${doc.id}`} name={doc.name} group={options?.group} who={options?.who} select={options?.select} description={doc.description}
          status={status} unsent={!doc.requested_at} requestedAt={doc.mir_requested_at || doc.requested_at} uploadedAt={provided ? doc.uploaded_at : null} files={files} reviewedAt={doc.reviewed_at} reason={doc.rejection_reason} sample={isPreviewMode}
          busy={busyDoc === doc.id} disabled={!!busyDoc}
          badges={<>
            {isBankStatementRequest(doc) && <BankStatementsChip />}
            {!doc.is_mir && checklistItemFor(doc) && <Badge variant="outline" data-testid="also-on-checklist" className="text-[11px] text-muted-foreground">{doc.requested_at && askedThroughChecklist(doc, true) ? 'Asked for through their fact find link — not chased here' : 'Also on their fact find list'}</Badge>}
          </>}
          note={marked ? <p className="text-xs text-muted-foreground">{doc.file_name} — no file is held in Connect.</p> : undefined}
          onDeleteFile={doc.files?.length ? file => void deleteUploadedFile(doc.id, file as DocumentRequestFile) : undefined}
          waiver={doc.waiver as Waiver | null} onRestore={status === 'waived' ? () => void setNeeded(doc, true) : undefined}
          onApprove={provided && status !== 'checked' && status !== 'waived' ? () => void updateStatus(doc.id, 'approved') : undefined}
          onDecline={provided && status !== 'reupload' && status !== 'waived' ? () => setDeclining(doc) : undefined}
          onRemove={() => setRemoving(doc)}
          more={status === 'waived' ? undefined : <>
            {!doc.is_mir && canWaive(status) && <Button variant="ghost" size="sm" className={quiet} disabled={!!busyDoc} onClick={() => setWaiving(doc)}><Ban className="w-4 h-4" />Not needed</Button>}
            {doc.status !== 'approved' && <>
              <Button variant="ghost" size="sm" className={quiet} onClick={() => fileInputRefs.current[doc.id]?.click()}><Upload className="w-4 h-4" />{provided ? 'Add file' : 'Upload'}</Button>
              {!provided && <Button variant="ghost" size="sm" className={quiet} disabled={!!busyDoc} title="You already have it another way" onClick={() => void updateStatus(doc.id, 'approved')}><CheckCircle2 className="w-4 h-4" />Mark provided</Button>}
            </>}
            {doc.status === 'approved' && !doc.file_path && <Button variant="ghost" size="sm" className={quiet} disabled={!!busyDoc} onClick={() => void updateStatus(doc.id, 'pending')}>Undo</Button>}
            <Button variant="ghost" size="sm" className={quiet} aria-expanded={editingDoc === doc.id} onClick={() => setEditingDoc(current => current === doc.id ? '' : doc.id)}>{editingDoc === doc.id ? 'Done' : 'Edit wording'}</Button>
          </>}>
          {doc.status !== 'approved' && doc.status !== 'waived' && <input type="file" multiple className="hidden" aria-label={`Upload ${doc.name}`} ref={el => { fileInputRefs.current[doc.id] = el; }}
            onChange={e => { const fs = e.target.files; if (fs && fs.length > 0) void handleFileUpload(doc.id, fs); e.target.value = ''; }} />}
          {editingDoc === doc.id && <div className="mt-2 grid gap-2 rounded-lg bg-muted/50 p-3">
            <Input value={doc.name} onChange={e => updateDocumentName(doc.id, e.target.value)} onBlur={() => saveDocumentName(doc.id)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} disabled={savingDocId === doc.id} aria-label="Document name" />
            <Input value={doc.description ?? ''} onChange={e => updateDocumentDescription(doc.id, e.target.value)} onBlur={() => saveDocumentDescription(doc.id)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} placeholder="Note or instructions" aria-label="Note or instructions, shown to the client" />
            <p className="text-xs text-muted-foreground">The client sees both of these on their upload page.</p>
          </div>}
        </DocumentCard>;
  };
  const removable = applicants.filter(a => a.display_order !== 0 && !onFactFind(a));
  const listed = documentPeople(factFindPeople, applicants); const unknown = isLoading || unread;
  const tools = <>
    <OtherTool title="People on this deal" about="Add someone here, then use Request documents to choose what they need to send.">
      <p className="text-sm" data-testid="deal-people">{isLoading ? 'Loading people…' : unread ? 'The people on this deal could not be read. Refresh to try again.' : listed.map(person => `${person.name}${person.primary ? ' (primary)' : ''}`).join(' · ')}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" className="h-11 sm:h-9 gap-1.5" disabled={unknown} onClick={() => setShowAddApplicant(!showAddApplicant)}><UserPlus className="w-4 h-4" />{!unknown && listed.length === 1 ? 'Add second applicant' : 'Add applicant'}</Button>
        {removable.map(a => <Button key={a.id} variant="ghost" size="sm" className="h-11 sm:h-9 gap-1.5 text-muted-foreground" onClick={() => void removeApplicant(a.id)}><Trash2 className="w-4 h-4" />Remove {a.name}</Button>)}
      </div>
      {showAddApplicant && (
        <div className="bg-muted/50 rounded-lg p-3 space-y-2">
          <p className="text-xs font-medium">Add applicant {applicants.length + 1}</p>
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="First name *" value={newApplicantFirstName} onChange={e => setNewApplicantFirstName(e.target.value)} className="h-8 text-sm" />
            <Input placeholder="Surname *" value={newApplicantLastName} onChange={e => setNewApplicantLastName(e.target.value)} className="h-8 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input type="email" placeholder="Email *" value={newApplicantEmail} onChange={e => setNewApplicantEmail(e.target.value)} className="h-8 text-sm" />
            <Input type="tel" placeholder="Mobile *" value={newApplicantPhone} onChange={e => setNewApplicantPhone(e.target.value)} className="h-8 text-sm" />
          </div>
          <div className="flex gap-2">
            <Select value={newApplicantType} onValueChange={setNewApplicantType}>
              <SelectTrigger className="h-8 text-sm w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="PAYG">PAYG</SelectItem>
                <SelectItem value="Sole Trader">Sole Trader</SelectItem>
                <SelectItem value="Company/Trust">Company/Trust</SelectItem>
                <SelectItem value="Other">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex gap-2">
            <Button size="sm" className="h-8 text-xs" onClick={addApplicant} disabled={!newApplicantFirstName.trim() || !newApplicantLastName.trim() || !newApplicantEmail.trim() || !newApplicantPhone.trim()}>Add Applicant</Button>
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => { setShowAddApplicant(false); setNewApplicantFirstName(''); setNewApplicantLastName(''); setNewApplicantEmail(''); setNewApplicantPhone(''); }}>Cancel</Button>
          </div>
        </div>
      )}
    </OtherTool>
  </>;
  const removedRow = (d: DocumentRequest) => ({ id: d.id, name: d.name, removedAt: d.removed_at, files: filesOf(d) });
  const deal: DealDocuments = {
    loading: isLoading, applicants, docs: listedDocs, card: (id, options) => { const doc = documents.find(d => d.id === id); return doc ? documentCard(doc, options) : null; },
    statuses: docs => docs.filter(d => counted(d as DocumentRequest)).map(requestedStatus), removed: removedDocuments.filter(d => !d.is_mir).map(d => ({ ...removedRow(d), applicant_id: d.applicant_id })),
    onSampleHistory, uploadLink: id => dealUploadLink(leadId, isPrimaryFallback(id) ? null : id, isPreviewMode), mir: documents.filter(d => d.is_mir).map(d => ({ name: d.name, status: d.status, applicant_id: d.applicant_id, rejection_reason: d.rejection_reason, lender: mirRequests.find(row => row.id === d.mir_batch_id)?.lender ?? null, due: mirRequests.find(row => row.id === d.mir_batch_id)?.due_date ?? null })),
    needed: toSend.all, copies: (ids, unsaved = []) => requestCopies([...toSend.all, ...unsaved.map(row => ({ ...row, status: 'pending', rejection_reason: null }) as DocumentRequest)].filter(d => ids.includes(d.id))), create: createDocuments, afterSend,
    pack: { leadId, open: packOpen, setOpen: setPackOpen, unread, refresh: fetchAll, rows: [...listedDocs, ...documents.filter(d => d.is_mir)].filter(d => !d.superseded_at).map(d => { const request = mirRequests.find(row => row.id === d.mir_batch_id);
      return { id: d.id, name: d.name, description: d.description, section: d.section, status: d.status, requested_at: d.requested_at, applicant_id: d.applicant_id, rejection_reason: d.rejection_reason, waiver: d.waiver as Waiver | null, rejected_copies_before: d.rejected_copies_before, files: filesOf(d), mir: d.is_mir ? { lender: request?.lender?.trim() || null, requestedAt: d.mir_requested_at || d.requested_at, due: request?.due_date?.slice(0, 10) ?? null } : null }; }) },
    templates, bankUrl: brokerBankUrl, download: { count: uploadedFileCount, busy: isZipping, run: () => void downloadAllAsZip() }, tools,
    duplicates: duplicateDocs.length > 0 ? <p className="text-sm text-muted-foreground" data-testid="checklist-duplicates">
      {duplicateDocs.length} {duplicateDocs.length === 1 ? 'item here is' : 'items here are'} already on the fact-find checklist above, so {duplicateDocs.length === 1 ? 'it is' : 'they are'} {showDuplicates ? 'shown as well' : 'hidden here and not requested twice'}.{' '}
      <button type="button" className="underline underline-offset-2 text-foreground" onClick={() => setShowDuplicates(v => !v)}>{showDuplicates ? 'Hide' : 'Show'}</button></p> : null,
  };

  return <>
    <div hidden={view === 'mir'}>{children ? children(deal) : <DocumentsView find={null} sample={isPreviewMode} overall={null} deal={deal} />}</div>
    <div hidden={view !== 'mir'}><MirRequests loading={isLoading} sample={isPreviewMode} batches={mirBatches(documents.filter(d => d.is_mir), mirRequests)} removed={removedDocuments.filter(d => d.is_mir).map(d => ({ ...removedRow(d), who: ownerOf(d)?.name }))}
      card={doc => documentCard(doc, { who: ownerOf(doc)?.name })} onRequest={() => setMirOpen(true)} onResend={(id, docs) => void openMirResend(id, docs)} resending={resendingBatchId} onLenderPack={() => setPackOpen(true)} onDueDate={saveDueDate} onReminder={batch => void previewReminder(batch)} /><MirReminderPreview preview={reminder} onClose={() => setReminder(null)} /></div>
      <RequestMirDialog open={mirOpen} onOpenChange={setMirOpen} leadId={leadId} applicants={applicants} isPreviewMode={isPreviewMode} onSent={() => { if (!isPreviewMode) void refreshAll(); }}
        onSample={made => { setMirRequests(rows => [...rows, made.request]); setDocuments(rows => [...rows, ...made.documents.map(doc => ({ ...doc, lead_id: leadId, description: null, file_path: null, file_name: null, file_size: null, uploaded_at: null, rejection_reason: null, created_at: made.request.requested_at }))]); }} />
      <DocumentSendDialog send={sending} sample={isPreviewMode} onClose={() => setSending(null)} onResult={afterSend} />
      <DeclineDialog name={declining?.name ?? null} onCancel={() => setDeclining(null)} onConfirm={reason => { const doc = declining; setDeclining(null); if (doc) void updateStatus(doc.id, 'rejected', reason); }} />
      <NotNeededDialog target={waiving ? { name: waiving.name, who: ownerOf(waiving)?.name } : null} busy={!!busyDoc} onCancel={() => setWaiving(null)} onConfirm={reason => { if (waiving) void setNeeded(waiving, false, reason); }} />
      <RemoveDialog target={removing ? { name: removing.name, who: ownerOf(removing)?.name, files: filesOf(removing).length } : null} busy={!!busyDoc} onCancel={() => setRemoving(null)} onConfirm={() => { if (removing) void removeDocumentRequest(removing); }} />
  </>;
}
