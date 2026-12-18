import { useState, useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Plus, Upload, FileText, CheckCircle2, XCircle, Clock, Trash2, Download, UserPlus, Users, Sparkles, Send, Mail, AlertTriangle, FileDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { z } from 'zod';
import { RequestMirDialog } from './RequestMirDialog';
import { logAudit } from '@/lib/leadAudit';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { TemplateYearDialog, applyYears, yearItems } from './TemplateYearDialog';
import { isValidEmail } from '@/lib/email';
import { askedThroughChecklist, isBankStatementRequest, requestChecklistItem, requestUntouched, requestsToSend } from '../../../supabase/functions/_shared/factFindDocuments';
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
  created_at: string;
  applicant_id: string | null;
  section: string | null;
  requested_at: string | null;
  fact_find_applicant_id?: string | null;
  superseded_at?: string | null;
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
}

interface Applicant {
  id: string;
  lead_id: string;
  name: string;
  employment_type: string | null;
  display_order: number;
  email?: string | null;
  phone?: string | null;
}

interface DocumentCollectionPanelProps {
  /** Items on each applicant's fact-find checklist (by applicant order), shown above this panel. */
  checklistKeys?: Record<number, string[]>;
  leadId: string;
  isPreviewMode: boolean;
  primaryApplicantName?: string;
  primaryApplicantEmail?: string | null;
  primaryApplicantPhone?: string | null;
  actionsSlot?: React.ReactNode;
  /** Co-applicant contact linked on the deal card. When provided, applicant #2 is auto-synced to mirror this contact. */
  coApplicantContact?: { id: string; first_name: string; last_name: string; email?: string | null; phone?: string | null } | null;
  /** Called when a second applicant is added inside the documents panel. Should create a contact and link it to the lead, returning the new contact id. */
  onCoApplicantAdded?: (data: { firstName: string; lastName: string; email: string; phone: string }) => Promise<string | null>;
  /** Called when the second applicant is removed inside the documents panel. Should unlink the co-applicant contact from the lead. */
  onCoApplicantRemoved?: () => Promise<void> | void;
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  pending: { label: 'Not Collected', color: 'bg-slate-100 text-slate-600 border-slate-200', icon: <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> },
  uploaded: { label: 'Uploaded', color: 'bg-blue-50 text-blue-700 border-blue-200', icon: <span className="w-1.5 h-1.5 rounded-full bg-blue-500" /> },
  approved: { label: 'Approved', color: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> },
  rejected: { label: 'Rejected', color: 'bg-red-50 text-red-700 border-red-200', icon: <span className="w-1.5 h-1.5 rounded-full bg-red-500" /> },
};

const SECTION_ORDER = ['Identity', 'Income', 'Bank Statements', 'Tax Returns', 'Additional', 'Other'];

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

export function DocumentCollectionPanel({ checklistKeys, leadId, isPreviewMode, primaryApplicantName, primaryApplicantEmail, primaryApplicantPhone, actionsSlot, coApplicantContact, onCoApplicantAdded, onCoApplicantRemoved }: DocumentCollectionPanelProps) {
  const [documents, setDocuments] = useState<DocumentRequest[]>([]);
  /** Fact-find checklist items: shown in the checklist above, kept here only so Download all still includes their files. */
  const [checklistDocuments, setChecklistDocuments] = useState<DocumentRequest[]>([]);
  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [templates, setTemplates] = useState<Template[]>(FALLBACK_TEMPLATES);
  const [isLoading, setIsLoading] = useState(true);
  const [activeApplicantId, setActiveApplicantId] = useState<string>('all');
  const [showAddApplicant, setShowAddApplicant] = useState(false);
  const [newApplicantFirstName, setNewApplicantFirstName] = useState('');
  const [newApplicantLastName, setNewApplicantLastName] = useState('');
  const [newApplicantType, setNewApplicantType] = useState<string>('PAYG');
  const [newApplicantEmail, setNewApplicantEmail] = useState('');
  const [newApplicantPhone, setNewApplicantPhone] = useState('');
  const [isRequesting, setIsRequesting] = useState(false);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [addingTo, setAddingTo] = useState<{ section: string; applicantId: string | null } | null>(null);
  const [newDocName, setNewDocName] = useState('');
  const [newDocDescription, setNewDocDescription] = useState('');
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [savingDocId, setSavingDocId] = useState<string | null>(null);
  const [mirOpen, setMirOpen] = useState(false);
  const [resendingBatchId, setResendingBatchId] = useState<string | null>(null);
  // The lead broker's unique bankstatements.com.au share link, loaded from
  // profiles.bankstatements_url. Used to auto-fill the description on every
  // Bank Statements document request so clients never get the generic homepage.
  const [brokerBankUrl, setBrokerBankUrl] = useState<string>('');

  const primaryName = primaryApplicantName?.trim() || 'Primary Applicant';
  const primaryEmail = primaryApplicantEmail?.trim() || null;
  const primaryPhone = primaryApplicantPhone?.trim() || null;
  const isPrimaryFallback = (id: string | null) => id === PRIMARY_APPLICANT_FALLBACK_ID;

  useEffect(() => {
    setIsLoading(true);
    setApplicants([
      { id: PRIMARY_APPLICANT_FALLBACK_ID, lead_id: leadId, name: primaryName, employment_type: 'PAYG', display_order: 0, email: primaryEmail, phone: primaryPhone },
    ]);
    setDocuments([]);
    setActiveApplicantId(PRIMARY_APPLICANT_FALLBACK_ID);
    fetchAll();
  }, [leadId, primaryName, primaryEmail, primaryPhone]);

  // Sync from deal card → docs panel: when a co-applicant contact is linked on the lead,
  // ensure a lead_applicants row at display_order=1 mirroring that contact's details.
  useEffect(() => {
    if (isPreviewMode || !coApplicantContact || isLoading) return;
    const fullName = `${coApplicantContact.first_name ?? ''} ${coApplicantContact.last_name ?? ''}`.trim();
    if (!fullName) return;
    const email = coApplicantContact.email ?? null;
    const phone = coApplicantContact.phone ?? null;
    const existing = applicants.find(a => a.display_order === 1);
    (async () => {
      if (!existing) {
        const { data, error } = await supabase.from('lead_applicants').insert({
          lead_id: leadId, name: fullName, employment_type: 'PAYG', display_order: 1, email, phone,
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
  }, [coApplicantContact?.id, coApplicantContact?.first_name, coApplicantContact?.last_name, coApplicantContact?.email, coApplicantContact?.phone, isLoading]);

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
      setDocuments([]);
      setActiveApplicantId(PRIMARY_APPLICANT_FALLBACK_ID);
      setIsLoading(false);
      return;
    }
    const [{ data: apps }, { data: docs }, { data: leadRow }] = await Promise.all([
      supabase.from('lead_applicants').select('*').eq('lead_id', leadId).order('display_order'),
      supabase.from('document_requests').select('*').eq('lead_id', leadId).order('created_at'),
      supabase.from('leads').select('broker_id').eq('id', leadId).maybeSingle(),
    ]);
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
    if (appList.length > 0) {
      setActiveApplicantId(current => appList.some(app => app.id === current) ? current : appList[0].id);
    }
    // Fetch all uploaded files for these document requests
    // Fact-find checklist items are listed, with their files, in the requested-documents checklist above this panel;
    // only superseded ID files stay here so they remain viewable.
    const docList = (docs as DocumentRequest[]) || [];
    const onChecklist = (d: DocumentRequest) => !!d.fact_find_applicant_id && !d.superseded_at;
    const docIds = docList.map(d => d.id);
    let filesByDoc: Record<string, DocumentRequestFile[]> = {};
    if (docIds.length > 0) {
      const { data: files } = await (supabase as any)
        .from('document_request_files')
        .select('id, document_request_id, file_path, file_name, file_size, uploaded_at')
        .in('document_request_id', docIds)
        .order('uploaded_at', { ascending: true });
      for (const f of (files || []) as DocumentRequestFile[]) {
        (filesByDoc[f.document_request_id] ||= []).push(f);
      }
    }
    const withFiles = docList.map(d => ({ ...d, files: filesByDoc[d.id] || [] }));
    setDocuments(withFiles.filter(d => !onChecklist(d)));
    setChecklistDocuments(withFiles.filter(onChecklist));
    setIsLoading(false);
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
      setActiveApplicantId(current => isPrimaryFallback(current) ? savedApplicant.id : current);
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
    setActiveApplicantId(current => isPrimaryFallback(current) ? savedApplicant.id : current);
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
      // auto-load template for this applicant (match by name)
      const tpl = templates.find(t => t.name === newApplicantType);
      if (tpl) await loadTemplate(tpl, (data as Applicant).id);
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
    if (activeApplicantId === id) setActiveApplicantId('all');
    // Sync to deal card: if removing applicant 2, also unlink the co-applicant contact from the lead.
    if (applicant?.display_order === 1 && onCoApplicantRemoved) {
      try { await onCoApplicantRemoved(); } catch (e) { console.warn('Co-applicant unlink failed', e); }
    }
    toast.success('Applicant removed');
  };

  /** A checklist with year-bearing documents: the year is confirmed (and can be changed for this request) before it is added. */
  const [yearCheck, setYearCheck] = useState<{ template: Template; applicantId: string | null } | null>(null);
  const chooseTemplate = (template: Template, applicantId: string | null) => {
    if (yearItems(template.items ?? []).length) setYearCheck({ template, applicantId }); else void loadTemplate(template, applicantId);
  };
  const confirmYears = async (years: Record<number, string>) => {
    if (!yearCheck) return;
    const { template, applicantId } = yearCheck; const applied = applyYears(template.items, years);
    setYearCheck(null);
    await loadTemplate({ ...template, items: applied.items }, applicantId);
    // The year chosen is saved on the request itself; a change from the template's year is recorded on the deal.
    if (applied.changes.length) await logAudit(leadId, `📄 Document year changed for this request (${template.name} checklist): ${applied.changes.join('; ')}`, { isPreview: isPreviewMode });
  };
  const loadTemplate = async (template: Template, applicantId: string | null) => {
    const tpl = template.items;
    if (!tpl || tpl.length === 0) { toast.error('This template has no documents'); return; }
    const persistedApplicantId = await ensurePersistedApplicantId(applicantId);
    if (isPrimaryFallback(applicantId) && !persistedApplicantId) return;
    // Substitute the broker's unique bankstatements.com.au URL into every
    // Bank Statements description so clients always see the right link.
    const itemsWithBrokerUrl = tpl.map(t =>
      t.section === 'Bank Statements' && brokerBankUrl
        ? { ...t, description: `Use ${brokerBankUrl}` }
        : t,
    );
    if (isPreviewMode) {
      const items = itemsWithBrokerUrl.map((t, i) => ({
        id: `prev-${Date.now()}-${i}`, lead_id: leadId, name: t.name, description: t.description || null,
        status: 'pending', file_path: null, file_name: null, file_size: null, uploaded_at: null,
        rejection_reason: null, created_at: new Date().toISOString(),
        applicant_id: persistedApplicantId, section: t.section, requested_at: null,
      }));
      setDocuments(prev => [...prev, ...items]);
    } else {
      const rows = itemsWithBrokerUrl.map(t => ({
        lead_id: leadId, name: t.name, description: t.description || null,
        applicant_id: persistedApplicantId, section: t.section,
      }));
      const { error } = await supabase.from('document_requests').insert(rows);
      if (error) { toast.error('Template failed: ' + error.message); return; }
      fetchAll();
      const applicant = applicants.find(a => a.id === persistedApplicantId);
      await logAudit(leadId, `📄 Loaded "${template.name}" checklist (${tpl.length} doc${tpl.length === 1 ? '' : 's'})${applicant ? ` for ${applicant.name}` : ''}`, { isPreview: isPreviewMode });
    }
    toast.success(`${template.name} checklist added`);
  };

  const addDocumentRequest = async () => {
    if (!newDocName.trim() || !addingTo) return;
    const applicantId = await ensurePersistedApplicantId(addingTo.applicantId);
    if (isPrimaryFallback(addingTo.applicantId) && !applicantId) return;
    const section = addingTo.section;
    if (isPreviewMode) {
      setDocuments(prev => [...prev, {
        id: `prev-${Date.now()}`, lead_id: leadId, name: newDocName.trim(),
        description: newDocDescription.trim() || null, status: 'pending',
        file_path: null, file_name: null, file_size: null, uploaded_at: null,
        rejection_reason: null, created_at: new Date().toISOString(),
        applicant_id: applicantId, section, requested_at: null,
      }]);
    } else {
      const { error } = await supabase.from('document_requests').insert({
        lead_id: leadId, name: newDocName.trim(),
        description: newDocDescription.trim() || null,
        applicant_id: applicantId, section,
      });
      if (error) { toast.error('Failed'); return; }
      fetchAll();
      const applicant = applicants.find(a => a.id === applicantId);
      await logAudit(leadId, `📄 Added document request: "${newDocName.trim()}"${section ? ` (${section})` : ''}${applicant ? ` for ${applicant.name}` : ''}`, { isPreview: isPreviewMode });
    }
    toast.success('Document added');
    setNewDocName(''); setNewDocDescription(''); setAddingTo(null);
  };

  const deleteDocumentRequest = async (id: string) => {
    if (isPreviewMode) {
      setDocuments(prev => prev.filter(d => d.id !== id));
      return;
    }
    const doc = documents.find(d => d.id === id);
    // Remove all uploaded files for this request
    const pathsToRemove = [
      ...(doc?.files?.map(f => f.file_path) || []),
      ...(doc?.file_path && !doc.files?.some(f => f.file_path === doc.file_path) ? [doc.file_path] : []),
    ];
    if (pathsToRemove.length > 0) {
      await supabase.storage.from('client-documents').remove(pathsToRemove);
    }
    await supabase.from('document_requests').delete().eq('id', id);
    if (doc) {
      const applicant = applicants.find(a => a.id === doc.applicant_id);
      await logAudit(leadId, `📄 Removed document: "${doc.name}"${applicant ? ` (${applicant.name})` : ''}`, { isPreview: isPreviewMode });
    }
    fetchAll();
  };

  const handleFileUpload = async (docId: string, files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    if (isPreviewMode) {
      setDocuments(prev => prev.map(d => d.id === docId ? {
        ...d, status: 'uploaded',
        file_name: list[list.length - 1].name,
        file_size: list[list.length - 1].size,
        uploaded_at: new Date().toISOString(),
        files: [...(d.files || []), ...list.map((f, i) => ({
          id: `prev-${Date.now()}-${i}`,
          document_request_id: docId,
          file_path: `preview/${f.name}`,
          file_name: f.name,
          file_size: f.size,
          uploaded_at: new Date().toISOString(),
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
        uploaded_by_client: false,
      });
      lastPath = filePath; lastFile = file; uploadedCount++;
    }
    if (uploadedCount === 0) return;
    await supabase.from('document_requests').update({
      file_path: lastPath, file_name: lastFile!.name, file_size: lastFile!.size,
      status: 'uploaded', uploaded_at: new Date().toISOString(),
    }).eq('id', docId);
    const doc = documents.find(d => d.id === docId);
    const applicant = doc ? applicants.find(a => a.id === doc.applicant_id) : null;
    await logAudit(leadId, `📄 Uploaded ${uploadedCount} file(s) for "${doc?.name || 'document'}"${applicant ? ` — ${applicant.name}` : ''}`, { isPreview: isPreviewMode });
    toast.success(uploadedCount === 1 ? 'Uploaded' : `${uploadedCount} files uploaded`);
    fetchAll();
  };

  const updateStatus = async (docId: string, status: string, rejectionReason?: string) => {
    if (isPreviewMode) {
      setDocuments(prev => prev.map(d => d.id === docId ? { ...d, status, rejection_reason: rejectionReason || null } : d));
      return;
    }
    const updates: any = { status };
    if (rejectionReason) updates.rejection_reason = rejectionReason;
    if (status === 'approved' || status === 'rejected') {
      const { data } = await supabase.auth.getUser();
      updates.reviewed_by = data?.user?.id;
      updates.reviewed_at = new Date().toISOString();
    }
    await supabase.from('document_requests').update(updates).eq('id', docId);
    const doc = documents.find(d => d.id === docId);
    if (doc && (status === 'approved' || status === 'rejected')) {
      const applicant = applicants.find(a => a.id === doc.applicant_id);
      const verb = status === 'approved' ? 'Approved' : 'Rejected';
      await logAudit(leadId, `📄 ${verb} "${doc.name}"${applicant ? ` (${applicant.name})` : ''}${rejectionReason ? `\nReason: ${rejectionReason}` : ''}`, { isPreview: isPreviewMode });
    }
    fetchAll();
  };

  const downloadFile = async (doc: DocumentRequest) => {
    if (!doc.file_path || isPreviewMode) return;
    const { data } = await supabase.storage.from('client-documents').createSignedUrl(doc.file_path, 60);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
  };

  const downloadFileByPath = async (path: string) => {
    if (isPreviewMode) return;
    const { data } = await supabase.storage.from('client-documents').createSignedUrl(path, 60);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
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
    fetchAll();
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
      if (error) { toast.error('Rename failed'); fetchAll(); return; }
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
  const duplicateDocs = documents.filter(d => requestUntouched(d) && !!checklistItemFor(d));
  const hiddenIds = new Set(showDuplicates ? [] : duplicateDocs.map(d => d.id));
  const listedDocs = documents.filter(d => !hiddenIds.has(d.id));

  // Filter docs by active applicant tab
  const visibleDocs = activeApplicantId === 'all'
    ? listedDocs
    : activeApplicantId === 'unassigned'
      ? listedDocs.filter(d => !d.applicant_id)
      : listedDocs.filter(d => d.applicant_id === activeApplicantId);

  const targetApplicantId = activeApplicantId === 'all' || activeApplicantId === 'unassigned' ? null : activeApplicantId;

  // Group by section
  const sections: Record<string, DocumentRequest[]> = {};
  visibleDocs.forEach(d => {
    const s = d.section || 'Other';
    if (!sections[s]) sections[s] = [];
    sections[s].push(d);
  });
  const orderedSections = [
    ...SECTION_ORDER.filter(s => sections[s]),
    ...Object.keys(sections).filter(s => !SECTION_ORDER.includes(s)),
  ];
  // Always show standard sections even if empty (when filtering by applicant)
  if (activeApplicantId !== 'all') {
    SECTION_ORDER.forEach(s => { if (!sections[s]) sections[s] = []; });
  }
  const finalSections = activeApplicantId !== 'all' ? SECTION_ORDER : orderedSections;

  const requestedCount = documents.filter(d => !!d.requested_at).length;
  // Duplicates of a fact-find checklist item are never sent, shown or not: the client is asked for those through the checklist.
  const toSend = requestsToSend(documents, d => !!checklistItemFor(d));
  const unrequestedDocs = toSend.fresh;
  const outstandingRequestedDocs = documents.filter(d => !!d.requested_at && (d.status === 'pending' || d.status === 'rejected'));
  // All outstanding docs (never-requested + previously-requested-but-still-pending/rejected). Approved/uploaded are excluded.
  const allOutstandingDocs = toSend.all;
  const pendingCount = visibleDocs.filter(d => d.status === 'pending').length;
  const uploadedCount = visibleDocs.filter(d => d.status === 'uploaded').length;
  const approvedCount = visibleDocs.filter(d => d.status === 'approved').length;

  const requestDocuments = async () => {
    if (unrequestedDocs.length === 0) {
      toast.info('No new documents to request');
      return;
    }
    setIsRequesting(true);
    try {
      if (!isPreviewMode) {
        const ids = unrequestedDocs.map(d => d.id);
        const nowIso = new Date().toISOString();
        const { error } = await supabase
          .from('document_requests')
          .update({ requested_at: nowIso } as any)
          .in('id', ids);
        if (error) { toast.error('Failed to mark requested'); return; }

        // Log activity in timeline
        try {
          const { data: userData } = await supabase.auth.getUser();
          const docsByApplicantForNote = unrequestedDocs.reduce<Record<string, DocumentRequest[]>>((acc, doc) => {
            const key = doc.applicant_id || PRIMARY_APPLICANT_FALLBACK_ID;
            acc[key] = [...(acc[key] || []), doc];
            return acc;
          }, {});
          const lines = Object.entries(docsByApplicantForNote).map(([applicantId, docs]) => {
            const applicant = applicants.find(a => a.id === applicantId || (isPrimaryFallback(applicantId) && a.display_order === 0));
            const name = applicant?.name || 'Primary Applicant';
            return `${name}:\n${docs.map(d => `• ${d.name}`).join('\n')}`;
          }).join('\n\n');
          const content = `📄 Requested ${unrequestedDocs.length} document${unrequestedDocs.length === 1 ? '' : 's'}\n\n${lines}`;
          await supabase.from('notes').insert({ lead_id: leadId, content, author_id: userData?.user?.id ?? null } as any);
        } catch {}

        // Send documents-only portal emails to each applicant with newly requested docs.
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData?.session?.access_token;
        if (accessToken) {
          const docsByApplicant = unrequestedDocs.reduce<Record<string, DocumentRequest[]>>((acc, doc) => {
            const key = doc.applicant_id || PRIMARY_APPLICANT_FALLBACK_ID;
            acc[key] = [...(acc[key] || []), doc];
            return acc;
          }, {});
          await Promise.all(Object.entries(docsByApplicant).map(async ([applicantId, docs]) => {
            const applicant = applicants.find(a => a.id === applicantId || (isPrimaryFallback(applicantId) && a.display_order === 0));
            const applicantEmail = isValidEmail(applicant?.email) ? applicant?.email : null;
            const fallback = isValidEmail(primaryEmail) && applicant?.display_order === 0 ? primaryEmail : null;
            const recipientEmail = applicantEmail || fallback;
            if (!recipientEmail) return;
            const groupsMap = docs.reduce<Record<string, string[]>>((acc, d) => {
              const sec = d.section || 'Other';
              acc[sec] = [...(acc[sec] || []), d.name];
              return acc;
            }, {});
            const document_groups = Object.entries(groupsMap).map(([section, names]) => ({ section, names }));
            // Use the actual saved applicant id to scope the portal link to this person's docs only.
            const scopedApplicantId = (applicant && !isPrimaryFallback(applicant.id)) ? applicant.id : (docs.find(d => d.applicant_id)?.applicant_id || null);
            await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-fact-find`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
              body: JSON.stringify({
                lead_id: leadId,
                app_url: 'https://connect.margin.com.au',
                mode: 'documents',
                recipient_email: recipientEmail,
                recipient_name: applicant?.name,
                document_names: docs.map(d => d.name),
                document_groups,
                applicant_id: scopedApplicantId,
              }),
            }).catch(() => {});
          }));
        }
        await fetchAll();
      } else {
        setDocuments(prev => prev.map(d => unrequestedDocs.some(u => u.id === d.id) ? { ...d, requested_at: new Date().toISOString() } : d));
      }
      toast.success(`Requested ${unrequestedDocs.length} document${unrequestedDocs.length === 1 ? '' : 's'} from client`);
    } finally {
      setIsRequesting(false);
    }
  };

  /** Who the request would be emailed to, worked out the same way the send does: shown in the confirmation before anything goes. */
  const [confirmRequest, setConfirmRequest] = useState(false);
  const requestRecipients = () => {
    const groups = allOutstandingDocs.reduce<Record<string, number>>((acc, doc) => { const key = doc.applicant_id || PRIMARY_APPLICANT_FALLBACK_ID; acc[key] = (acc[key] || 0) + 1; return acc; }, {});
    return Object.entries(groups).map(([applicantId, count]) => {
      const applicant = applicants.find(a => a.id === applicantId || (isPrimaryFallback(applicantId) && a.display_order === 0));
      const email = isValidEmail(applicant?.email) ? applicant?.email : (isValidEmail(primaryEmail) && applicant?.display_order === 0 ? primaryEmail : null);
      return { name: applicant?.name || primaryName, email: email ?? null, count };
    });
  };
  const resendDocumentsLink = async () => {
    if (allOutstandingDocs.length === 0) {
      toast.info('No outstanding documents to request');
      return;
    }
    setIsRequesting(true);
    try {
      if (isPreviewMode) {
        toast.success('Requested documents (preview)');
        return;
      }
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) { toast.error('Not authenticated'); return; }

      const docsByApplicant = allOutstandingDocs.reduce<Record<string, DocumentRequest[]>>((acc, doc) => {
        const key = doc.applicant_id || PRIMARY_APPLICANT_FALLBACK_ID;
        acc[key] = [...(acc[key] || []), doc];
        return acc;
      }, {});

      let sent = 0;
      await Promise.all(Object.entries(docsByApplicant).map(async ([applicantId, docs]) => {
        const applicant = applicants.find(a => a.id === applicantId || (isPrimaryFallback(applicantId) && a.display_order === 0));
        const applicantEmail = isValidEmail(applicant?.email) ? applicant?.email : null;
        const fallback = isValidEmail(primaryEmail) && applicant?.display_order === 0 ? primaryEmail : null;
        const recipientEmail = applicantEmail || fallback;
        if (!recipientEmail) return;
        // Split: rejected docs go in their own "action required" section with reasons;
        // pending docs go in the standard "documents requested" list.
        const pendingDocs = docs.filter(d => d.status !== 'rejected');
        const rejectedDocs = docs.filter(d => d.status === 'rejected');
        const groupsMap = pendingDocs.reduce<Record<string, string[]>>((acc, d) => {
          const sec = d.section || 'Other';
          acc[sec] = [...(acc[sec] || []), d.name];
          return acc;
        }, {});
        const document_groups = Object.entries(groupsMap).map(([section, names]) => ({ section, names }));
        const rejected_documents = rejectedDocs.map(d => ({
          name: d.name,
          reason: d.rejection_reason || '',
          section: d.section || 'Other',
        }));
        const scopedApplicantId = (applicant && !isPrimaryFallback(applicant.id)) ? applicant.id : (docs.find(d => d.applicant_id)?.applicant_id || null);
        const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-fact-find`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({
            lead_id: leadId,
            app_url: 'https://connect.margin.com.au',
            mode: 'documents',
            recipient_email: recipientEmail,
            recipient_name: applicant?.name,
            document_names: pendingDocs.map(d => d.name),
            document_groups,
            rejected_documents,
            applicant_id: scopedApplicantId,
          }),
        }).catch(() => null);
        if (res && res.ok) sent += 1;
      }));

      // Update requested_at timestamp on all resent documents
      try {
        const ids = allOutstandingDocs.map(d => d.id);
        await supabase.from('document_requests').update({ requested_at: new Date().toISOString() } as any).in('id', ids);
        await fetchAll();
      } catch {}

      // Log to timeline
      try {
        const { data: userData } = await supabase.auth.getUser();
        const content = `📄 Requested ${allOutstandingDocs.length} outstanding document${allOutstandingDocs.length === 1 ? '' : 's'}`;
        await supabase.from('notes').insert({ lead_id: leadId, content, author_id: userData?.user?.id ?? null } as any);
      } catch {}

      if (sent === 0) toast.error('No applicant emails on file to send to');
      else toast.success(`Requested documents from ${sent} applicant${sent === 1 ? '' : 's'}`);
    } finally {
      setIsRequesting(false);
    }
  };

  const resendMirBatch = async (batchId: string, docs: DocumentRequest[]) => {
    if (isPreviewMode) { toast.success('Resent MIR (preview)'); return; }
    setResendingBatchId(batchId);
    try {
      const { data: batch, error: batchErr } = await (supabase as any)
        .from('mir_requests').select('*').eq('id', batchId).maybeSingle();
      if (batchErr || !batch) { toast.error('Could not load original MIR'); return; }

      const recipientEmail = (batch.recipient_emails && batch.recipient_emails[0]) || null;
      const applicant = applicants.find(a => a.id === docs[0].applicant_id);
      const recipient = recipientEmail || applicant?.email || null;
      if (!recipient) { toast.error('No recipient email on file'); return; }

      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) { toast.error('Not authenticated'); return; }

      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-mir-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({
          lead_id: leadId,
          app_url: 'https://connect.margin.com.au',
          document_names: docs.map(d => d.name),
          recipient_email: recipient,
          recipient_name: applicant?.name,
          lender: batch.lender || undefined,
          message: batch.message || undefined,
          from_email: batch.from_email,
          from_name: batch.from_name || undefined,
          reply_to: batch.from_email,
        }),
      });
      if (!res.ok) { toast.error('Resend failed'); return; }

      const nowIso = new Date().toISOString();
      await supabase.from('document_requests').update({ mir_requested_at: nowIso, requested_at: nowIso } as any).in('id', docs.map(d => d.id));

      try {
        const { data: userData } = await supabase.auth.getUser();
        const summary = `📨 MIR resent${batch.lender ? ` (${batch.lender})` : ''} to ${applicant?.name || recipient}\n${docs.map(d => `• ${d.name}`).join('\n')}`;
        await supabase.from('notes').insert({ lead_id: leadId, content: summary, author_id: userData?.user?.id ?? null } as any);
      } catch {}

      toast.success('MIR resent');
      await fetchAll();
    } finally {
      setResendingBatchId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Premium top bar: Request action + compact KPI pills */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-medium">
            <FileText className="w-3 h-3" /> {listedDocs.length} total
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-50 text-slate-600 border border-slate-200">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> {pendingCount} not collected
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500" /> {uploadedCount} uploaded
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> {approvedCount} approved
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs gap-1.5"
            onClick={downloadAllAsZip}
            disabled={isZipping || uploadedFileCount === 0}
            title="Download every uploaded document as a ZIP"
          >
            <FileDown className="w-3.5 h-3.5" /> {isZipping ? 'Preparing…' : `Download all (${uploadedFileCount})`}
          </Button>

          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-50"
            onClick={() => setMirOpen(true)}
          >
            <AlertTriangle className="w-3.5 h-3.5" /> Request MIR
          </Button>
          {allOutstandingDocs.length > 0 ? (
            <Button size="sm" className="h-8 text-xs gap-1.5 bg-foreground text-background hover:bg-foreground/90" data-testid="request-documents-send" onClick={() => setConfirmRequest(true)} disabled={isRequesting}>
              <Send className="w-3.5 h-3.5" /> {isRequesting ? 'Sending…' : `Request Documents (${allOutstandingDocs.length})`}
            </Button>
          ) : (
            <Button size="sm" className="h-8 text-xs gap-1.5" disabled>
              <Send className="w-3.5 h-3.5" /> Request Documents
            </Button>
          )}
        </div>
      </div>

      <RequestMirDialog
        open={mirOpen}
        onOpenChange={setMirOpen}
        leadId={leadId}
        applicants={applicants}
        isPreviewMode={isPreviewMode}
        onSent={() => fetchAll()}
      />

      {/* Applicant tabs */}
      <div className="flex items-center gap-2 flex-wrap border-b pb-2">
        <button
          onClick={() => setActiveApplicantId('all')}
          className={cn("text-xs px-3 py-1.5 rounded-md flex items-center gap-1.5", activeApplicantId === 'all' ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-muted/70')}
        >
          <Users className="w-3 h-3" /> All ({listedDocs.length})
        </button>
        {applicants.map(a => (
          <button
            key={a.id}
            onClick={() => setActiveApplicantId(a.id)}
            className={cn("text-xs px-3 py-1.5 rounded-md flex items-center gap-1.5 group", activeApplicantId === a.id ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-muted/70')}
          >
            {a.name}
            {a.employment_type && <span className="opacity-70">· {a.employment_type}</span>}
            <span className="opacity-70">({listedDocs.filter(d => d.applicant_id === a.id).length})</span>
            {a.display_order !== 0 && (
              <Trash2
                className="w-3 h-3 ml-1 opacity-0 group-hover:opacity-70 hover:!opacity-100"
                onClick={(e) => { e.stopPropagation(); removeApplicant(a.id); }}
              />
            )}
          </button>
        ))}
        {applicants.length >= 1 && (
          <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={() => setShowAddApplicant(!showAddApplicant)}>
            <UserPlus className="w-3 h-3" /> {applicants.length === 1 ? 'Add second applicant' : 'Add applicant'}
          </Button>
        )}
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
          <p className="text-[11px] text-muted-foreground">A standard checklist for the selected employment type will be added automatically.</p>
          <div className="flex gap-2">
            <Button size="sm" className="h-8 text-xs" onClick={addApplicant} disabled={!newApplicantFirstName.trim() || !newApplicantLastName.trim() || !newApplicantEmail.trim() || !newApplicantPhone.trim()}>Add Applicant</Button>
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => { setShowAddApplicant(false); setNewApplicantFirstName(''); setNewApplicantLastName(''); setNewApplicantEmail(''); setNewApplicantPhone(''); }}>Cancel</Button>
          </div>
        </div>
      )}

      {!isLoading && applicants.length === 0 && documents.length === 0 && (
        <div className="text-center py-6 border border-dashed rounded-lg">
          <Users className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
          <p className="text-sm text-muted-foreground mb-3">Add an applicant, or pick a checklist above to get started</p>
          <Button size="sm" onClick={() => setShowAddApplicant(true)}><UserPlus className="w-3 h-3 mr-1" /> Add First Applicant</Button>
        </div>
      )}

      {/* MIR Requests summary — grouped by batch, shown above regular sections */}
      {(() => {
        const mirDocs = visibleDocs.filter(d => d.is_mir && d.mir_batch_id);
        if (mirDocs.length === 0) return null;
        const batches = new Map<string, DocumentRequest[]>();
        mirDocs.forEach(d => {
          const id = d.mir_batch_id!;
          batches.set(id, [...(batches.get(id) || []), d]);
        });
        const ordered = Array.from(batches.entries()).sort((a, b) => {
          const ta = a[1][0].mir_requested_at || a[1][0].requested_at || '';
          const tb = b[1][0].mir_requested_at || b[1][0].requested_at || '';
          return tb.localeCompare(ta);
        });
        return (
          <div className="rounded-xl border border-amber-200 bg-amber-50/40 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 bg-amber-100/60 border-b border-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700" />
                <h4 className="text-sm font-semibold text-amber-900">MIR Requests</h4>
                <span className="text-xs text-amber-800">{mirDocs.length} document{mirDocs.length === 1 ? '' : 's'} across {ordered.length} request{ordered.length === 1 ? '' : 's'}</span>
              </div>
              <Button size="sm" variant="ghost" className="h-7 text-xs gap-1 text-amber-900 hover:bg-amber-100" onClick={() => setMirOpen(true)}>
                <Plus className="w-3 h-3" /> New MIR
              </Button>
            </div>
            <div className="divide-y divide-amber-100">
              {ordered.map(([batchId, docs]) => {
                const ts = docs[0].mir_requested_at || docs[0].requested_at;
                const collected = docs.filter(d => d.status === 'uploaded' || d.status === 'approved').length;
                return (
                  <div key={batchId} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <p className="text-xs font-medium text-amber-900">
                        Sent {ts ? new Date(ts).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                      </p>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-amber-800">{collected}/{docs.length} received</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 text-[11px] gap-1 text-amber-900 hover:bg-amber-100 px-2"
                          onClick={() => resendMirBatch(batchId, docs)}
                          disabled={resendingBatchId === batchId}
                        >
                          <Mail className="w-3 h-3" /> {resendingBatchId === batchId ? 'Sending…' : 'Resend'}
                        </Button>
                      </div>
                    </div>
                    <ul className="space-y-0.5">
                      {docs.map(d => {
                        const cfg = STATUS_CONFIG[d.status] || STATUS_CONFIG.pending;
                        return (
                          <li key={d.id} className="flex items-center gap-2 text-xs text-foreground/80">
                            <span className={cn("inline-flex items-center justify-center w-1.5 h-1.5 rounded-full", d.status === 'approved' ? 'bg-emerald-500' : d.status === 'uploaded' ? 'bg-blue-500' : 'bg-slate-400')} />
                            <span className="flex-1 truncate">{d.name}</span>
                            <span className="text-[10px] text-muted-foreground">{cfg.label}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {duplicateDocs.length > 0 && (
        <p className="text-xs text-muted-foreground rounded-lg border border-dashed border-border px-3 py-2" data-testid="checklist-duplicates">
          {duplicateDocs.length} {duplicateDocs.length === 1 ? 'item here is' : 'items here are'} already on the fact-find checklist above, so {duplicateDocs.length === 1 ? 'it is' : 'they are'} {showDuplicates ? 'shown below as well' : 'hidden here and not requested twice'}.{' '}
          <button type="button" className="underline underline-offset-2 text-foreground" onClick={() => setShowDuplicates(v => !v)}>{showDuplicates ? 'Hide' : 'Show'}</button>
        </p>
      )}

      {/* Sections — premium table cards */}
      <div className="space-y-3">
        {finalSections.map(section => {
          const docs = sections[section] || [];
          if (activeApplicantId === 'all' && docs.length === 0) return null;
          return (
            <div key={section} className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 bg-muted/30 border-b border-border">
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-semibold text-foreground">{section}</h4>
                  <span className="text-xs text-muted-foreground">{docs.length} {docs.length === 1 ? 'item' : 'items'}</span>
                </div>
                {activeApplicantId !== 'all' && (
                  <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={() => {
                    // For Bank Statements, pre-fill with the broker's saved
                    // bankstatements.com.au share link (Settings → Bank Statements Link).
                    // Fall back to scanning existing rows on this lead if no broker URL is set.
                    if (section === 'Bank Statements') {
                      if (brokerBankUrl) {
                        setNewDocDescription(`Use ${brokerBankUrl}`);
                      } else {
                        const urlRegex = /(https?:\/\/[^\s]*bankstatements\.com\.au[^\s]*)/i;
                        const existing = documents
                          .map(d => d.description || '')
                          .map(desc => desc.match(urlRegex)?.[1])
                          .find(Boolean);
                        if (existing) setNewDocDescription(existing);
                      }
                    }
                    setAddingTo({ section, applicantId: targetApplicantId });
                  }}>
                    <Plus className="w-3 h-3" /> Add document
                  </Button>
                )}
              </div>

              {addingTo?.section === section && addingTo.applicantId === targetApplicantId && (
                <div className="bg-muted/50 rounded-lg p-2 space-y-2">
                  <Input placeholder="Document name" value={newDocName} onChange={e => setNewDocName(e.target.value)} className="h-8 text-sm" autoFocus />
                  <Input placeholder="Description (optional)" value={newDocDescription} onChange={e => setNewDocDescription(e.target.value)} className="h-8 text-sm" />
                  <div className="flex gap-2">
                    <Button size="sm" className="h-7 text-xs" onClick={addDocumentRequest} disabled={!newDocName.trim()}>Add</Button>
                    <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setAddingTo(null); setNewDocName(''); setNewDocDescription(''); }}>Cancel</Button>
                  </div>
                </div>
              )}

              {docs.length === 0 ? (
                <p className="text-xs text-muted-foreground italic px-4 py-3">No documents in this section</p>
              ) : (
                <div className="divide-y divide-border">
                  {docs.map(doc => {
                    const cfg = STATUS_CONFIG[doc.status] || STATUS_CONFIG.pending;
                    const applicant = applicants.find(a => a.id === doc.applicant_id);
                    return (
                      <div key={doc.id} className="px-4 py-3 hover:bg-muted/20 transition-colors space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 flex-1 min-w-0">
                            <FileText className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                            <div className="min-w-0 flex-1">
                              <Input
                                value={doc.name}
                                onChange={e => updateDocumentName(doc.id, e.target.value)}
                                onBlur={() => saveDocumentName(doc.id)}
                                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                disabled={savingDocId === doc.id}
                                aria-label="Document name"
                                className="h-8 text-sm font-medium border-transparent bg-transparent hover:bg-background hover:border-border focus:bg-background focus:border-border px-2 -mx-2"
                              />
                              <Input
                                value={doc.description ?? ''}
                                onChange={e => updateDocumentDescription(doc.id, e.target.value)}
                                onBlur={() => saveDocumentDescription(doc.id)}
                                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                placeholder="Add a note (e.g. John signed 12 May, Jane pending)"
                                aria-label="Internal note"
                                className="h-7 text-xs italic text-muted-foreground border-transparent bg-transparent hover:bg-background hover:border-border focus:bg-background focus:border-border focus:not-italic px-2 -mx-2 mt-0.5"
                              />
                              {activeApplicantId === 'all' && applicant && (
                                <p className="text-[10px] text-muted-foreground mt-0.5">For: {applicant.name}</p>
                              )}
                            </div>
                          </div>
                          <Badge variant="outline" className={cn("shrink-0 text-[10px] gap-1.5 font-medium", cfg.color)}>
                            {cfg.icon} {cfg.label}
                          </Badge>
                          {checklistItemFor(doc) && (
                            <Badge variant="outline" data-testid="also-on-checklist" className="shrink-0 text-[10px] bg-muted text-muted-foreground border-muted">{doc.requested_at && askedThroughChecklist(doc, true) ? 'Asked for on the checklist above — not chased here' : 'Also on checklist above'}</Badge>
                          )}
                          {doc.is_mir && (
                            <Badge variant="outline" className="shrink-0 text-[10px] gap-1 bg-amber-50 text-amber-800 border-amber-200 font-semibold uppercase tracking-wide">
                              <AlertTriangle className="w-2.5 h-2.5" /> MIR
                            </Badge>
                          )}
                          {!doc.requested_at && doc.status === 'pending' && (
                            <Badge variant="outline" className="shrink-0 text-[10px] gap-1 bg-muted text-muted-foreground border-muted">
                              Not requested
                            </Badge>
                          )}
                        </div>

                        {isBankStatementRequest(doc) && <div><BankStatementsChip /></div>}
                        {doc.requested_at && (
                          <p className="text-[10px] text-muted-foreground">
                            {doc.is_mir ? 'MIR sent' : 'Requested'} {new Date(doc.mir_requested_at || doc.requested_at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}
                          </p>
                        )}

                        {(doc.files && doc.files.length > 0) ? (
                          <div className="space-y-1">
                            {doc.files.map(f => (
                              <div key={f.id} className="flex items-center gap-2 bg-muted/50 rounded p-2">
                                <FileText className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                                <span className="text-xs truncate flex-1">{f.file_name}</span>
                                {f.file_size && <span className="text-xs text-muted-foreground shrink-0">{(f.file_size / 1024).toFixed(0)} KB</span>}
                                <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => downloadFileByPath(f.file_path)}>
                                  <Download className="w-3 h-3" />
                                </Button>
                                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-destructive hover:text-destructive" onClick={() => deleteUploadedFile(doc.id, f)}>
                                  <Trash2 className="w-3 h-3" />
                                </Button>
                              </div>
                            ))}
                          </div>
                        ) : doc.file_name ? (
                          <div className="flex items-center gap-2 bg-muted/50 rounded p-2">
                            <FileText className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                            <span className="text-xs truncate flex-1">{doc.file_name}</span>
                            {doc.file_size && <span className="text-xs text-muted-foreground shrink-0">{(doc.file_size / 1024).toFixed(0)} KB</span>}
                            <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => downloadFile(doc)}>
                              <Download className="w-3 h-3" />
                            </Button>
                          </div>
                        ) : null}

                        {doc.rejection_reason && (
                          <p className="text-xs text-destructive bg-destructive/10 rounded p-2">Rejection: {doc.rejection_reason}</p>
                        )}

                        <div className="flex gap-1.5 flex-wrap">
                          {(doc.status === 'pending' || doc.status === 'rejected' || doc.status === 'uploaded') && (
                            <>
                              <input type="file" multiple className="hidden" ref={el => { fileInputRefs.current[doc.id] = el; }}
                                onChange={e => { const fs = e.target.files; if (fs && fs.length > 0) handleFileUpload(doc.id, fs); e.target.value = ''; }} />
                              <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={() => fileInputRefs.current[doc.id]?.click()}>
                                <Upload className="w-3 h-3" /> {doc.status === 'rejected' ? 'Re-upload' : ((doc.files && doc.files.length > 0) || doc.file_name ? 'Add file' : 'Upload')}
                              </Button>
                              {doc.status !== 'uploaded' && (
                                <Button variant="outline" size="sm" className="h-7 text-xs gap-1 text-emerald-700 border-emerald-200 hover:bg-emerald-50" onClick={() => updateStatus(doc.id, 'approved')}>
                                  <CheckCircle2 className="w-3 h-3" /> Mark Provided
                                </Button>
                              )}
                            </>
                          )}
                          {doc.status === 'uploaded' && (
                            <>
                              <Button variant="outline" size="sm" className="h-7 text-xs gap-1 text-green-700 border-green-200 hover:bg-green-50" onClick={() => updateStatus(doc.id, 'approved')}>
                                <CheckCircle2 className="w-3 h-3" /> Approve
                              </Button>
                              <Button variant="outline" size="sm" className="h-7 text-xs gap-1 text-red-700 border-red-200 hover:bg-red-50" onClick={() => {
                                const r = window.prompt('Rejection reason:'); if (r) updateStatus(doc.id, 'rejected', r);
                              }}>
                                <XCircle className="w-3 h-3" /> Reject
                              </Button>
                            </>
                          )}
                          {doc.status === 'approved' && !doc.file_path && (
                            <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={() => updateStatus(doc.id, 'pending')}>
                              Undo
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 text-destructive hover:text-destructive ml-auto" onClick={() => deleteDocumentRequest(doc.id)}>
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Templates quick-add — moved to bottom for less clutter */}
      <div className="flex items-center gap-2 flex-wrap bg-muted/30 rounded-lg p-2.5">
        <span className="text-xs text-muted-foreground flex items-center gap-1">
          <Sparkles className="w-3 h-3" /> Add checklist
          {activeApplicantId !== 'all' && activeApplicantId !== 'unassigned'
            ? ` for ${applicants.find(a => a.id === activeApplicantId)?.name || 'applicant'}:`
            : ' (unassigned):'}
        </span>
        {templates.map(t => (
          <Button key={t.id} variant="outline" size="sm" className="h-7 text-xs" onClick={() => chooseTemplate(t, targetApplicantId)}>
            + {t.name}
          </Button>
        ))}
        {templates.length === 0 && (
          <span className="text-xs text-muted-foreground italic">No templates yet — add some in Settings → Document Templates.</span>
        )}
      </div>

      <div className="space-y-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs">
            <p className="font-medium">
              {allOutstandingDocs.length > 0
                ? <span data-testid="ready-to-request">{allOutstandingDocs.length} document{allOutstandingDocs.length === 1 ? '' : 's'} ready to request{toSend.again.length > 0 && ` (${toSend.again.length} asked for before and still outstanding)`}</span>
                : documents.length === 0
                  ? 'Add a checklist, then request documents from the client'
                  : 'All documents have been requested from the client'}
            </p>
            <p className="text-muted-foreground">Documents are only visible to the client once you click Request.</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {allOutstandingDocs.length > 0 ? (
              <Button size="sm" className="h-8 text-xs gap-1.5" data-testid="request-documents-send" onClick={() => setConfirmRequest(true)} disabled={isRequesting}>
                <Send className="w-3.5 h-3.5" /> {isRequesting ? 'Sending…' : `Request Documents (${allOutstandingDocs.length})`}
              </Button>
            ) : (
              <Button size="sm" className="h-8 text-xs gap-1.5" disabled>
                <Send className="w-3.5 h-3.5" /> Request Documents
              </Button>
            )}
          </div>
        </div>
        {actionsSlot}
      </div>
      <AlertDialog open={confirmRequest} onOpenChange={setConfirmRequest}>
        <AlertDialogContent data-testid="request-documents-confirm">
          <AlertDialogHeader><AlertDialogTitle>Send the document request for {primaryName}?</AlertDialogTitle>
            <AlertDialogDescription asChild><div className="space-y-2 text-sm text-muted-foreground">
              <p>This emails the client their document list and upload link. Check who it goes to:</p>
              <ul className="list-disc pl-5 space-y-1">{requestRecipients().map(person => <li key={person.name + person.email}><span className="font-medium text-foreground">{person.name}</span> — {person.email ? <>to <span className="font-medium text-foreground">{person.email}</span></> : 'no valid email saved, so they will NOT be emailed'} · {person.count} document{person.count === 1 ? '' : 's'}</li>)}</ul>
              <p>Nothing is sent until you press Send request.</p>
            </div></AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction data-testid="request-documents-go" onClick={() => void resendDocumentsLink()}>Send request</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <TemplateYearDialog open={!!yearCheck} templateName={yearCheck?.template.name ?? ''} clientName={primaryName} items={yearCheck?.template.items ?? []} onCancel={() => setYearCheck(null)} onConfirm={years => void confirmYears(years)} />
    </div>
  );
}
