import { useState } from 'react';
import { AppHeader } from '@/components/AppHeader';
import { AppSideNav } from '@/components/AppSideNav';
import { InviteCodeManagement } from '@/components/InviteCodeManagement';
import { UserManagement } from '@/components/UserManagement';
import { StatusSettings } from '@/components/StatusSettings';
import { CompanyManagement, Company } from '@/components/CompanyManagement';
import { DocumentTemplatesManagement } from '@/components/DocumentTemplatesManagement';
import { TaskTemplatesManagement } from '@/components/TaskTemplatesManagement';
import { LeadSourcesManagement } from '@/components/LeadSourcesManagement';
import { LendersManagement } from '@/components/LendersManagement';
import { FactFindToggle } from '@/components/FactFindToggle';
import { MilestoneEmailsManagement } from '@/components/MilestoneEmailsManagement';
import { EmailSignatureSettings } from '@/components/EmailSignatureSettings';
import { BankStatementsSettings } from '@/components/BankStatementsSettings';
import { IntegrationsSettings } from '@/components/IntegrationsSettings';
import { BrandingSettings } from '@/components/tenant/BrandingSettings';
import { BrandPreviewPanel } from '@/components/tenant/BrandPreviewPanel';
import { TenantAdminConsole } from '@/components/tenant/TenantAdminConsole';
import { BillingSettings } from '@/components/tenant/BillingSettings';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { useEffect } from 'react';
import { KeyRound, UserCog, Settings2, FileText, ListChecks, Tag, Building2, ClipboardList, Mail, PenLine, Banknote, Palette, Layers, CreditCard, Webhook } from 'lucide-react';

export default function AdminSettings() {
  const { isPreviewMode, role, isPlatformOwner } = useAuth();
  const [activeSection, setActiveSection] = useState('invites');
  const [companies, setCompanies] = useState<Company[]>([]);

  useEffect(() => {
    if (!isPreviewMode) {
      fetchCompanies();
    }
  }, [isPreviewMode]);

  const fetchCompanies = async () => {
    const { data } = await supabase.from('companies').select('*').order('name');
    setCompanies((data as Company[]) || []);
  };

  const fetchReferrers = async () => {
    // Stub — UserManagement handles its own data
  };

  const sections = [
    { value: 'invites', label: 'Invite Codes', icon: KeyRound },
    { value: 'users', label: 'User Management', icon: UserCog },
    { value: 'doc-templates', label: 'Document Templates', icon: FileText },
    { value: 'task-templates', label: 'Task Templates', icon: ListChecks },
    { value: 'lead-sources', label: 'Lead Sources', icon: Tag },
    { value: 'lenders', label: 'Lenders', icon: Building2 },
    { value: 'fact-find', label: 'Fact Find', icon: ClipboardList },
    ...(role !== 'broker_staff'
      ? [{ value: 'milestone-emails', label: 'Milestone Emails', icon: Mail }]
      : []),
    { value: 'signature', label: 'Email Signature', icon: PenLine },
    { value: 'bank-statements', label: 'Bank Statements Link', icon: Banknote },
    ...(role !== 'broker_staff'
      ? [{ value: 'integrations', label: 'Integrations', icon: Webhook }]
      : []),
    ...(role !== 'broker_staff'
      ? [{ value: 'branding', label: 'Branding', icon: Palette },
         { value: 'billing', label: 'Billing & Seats', icon: CreditCard }]
      : []),
    ...(isPlatformOwner
      ? [{ value: 'tenants', label: 'Brokerages', icon: Layers }]
      : []),
  ];

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <div className="flex w-full items-start">
        <AppSideNav />
      <main className="ff-paper leads-paper min-h-screen flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div>
          <h1 className="text-3xl font-heading font-bold flex items-center gap-2">
            <Settings2 className="w-7 h-7" /> Settings
          </h1>
          <p className="text-muted-foreground">Manage invites, users, and system configuration</p>
        </div>

        {/* Section Nav */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {sections.map((section) => (
            <button
              key={section.value}
              onClick={() => setActiveSection(section.value)}
              className={`flex flex-col items-center gap-1.5 rounded-xl border px-3 py-4 text-sm font-medium transition-all
                ${activeSection === section.value
                  ? 'border-primary bg-primary/5 text-primary shadow-sm'
                  : 'border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground'
                }`}
            >
              <section.icon className="w-5 h-5" />
              <span className="text-xs">{section.label}</span>
            </button>
          ))}
        </div>

        {/* Content */}
        {activeSection === 'invites' && <InviteCodeManagement />}
        {activeSection === 'users' && (
          <UserManagement companies={companies} onRefreshReferrers={fetchReferrers} />
        )}
        {activeSection === 'doc-templates' && <DocumentTemplatesManagement />}
        {activeSection === 'task-templates' && <TaskTemplatesManagement />}
        {activeSection === 'lead-sources' && <LeadSourcesManagement />}
        {activeSection === 'lenders' && <LendersManagement />}
        {activeSection === 'fact-find' && <FactFindToggle />}
        {activeSection === 'milestone-emails' && role !== 'broker_staff' && <MilestoneEmailsManagement />}
        {activeSection === 'signature' && <EmailSignatureSettings />}
        {activeSection === 'bank-statements' && <BankStatementsSettings />}
        {activeSection === 'integrations' && role !== 'broker_staff' && <IntegrationsSettings />}
        {activeSection === 'branding' && role !== 'broker_staff' && (
          <div className="space-y-6">
            <BrandingSettings />
            {isPlatformOwner && <BrandPreviewPanel />}
          </div>
        )}
        {activeSection === 'billing' && role !== 'broker_staff' && <BillingSettings />}
        {activeSection === 'tenants' && isPlatformOwner && <TenantAdminConsole />}
      </main>
      </div>
    </div>
  );
}
