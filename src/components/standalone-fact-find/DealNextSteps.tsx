import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import type { DealFactFindFile } from '@/hooks/useDealFactFind';
import { ConnectEmailComposer } from '@/components/ConnectEmailComposer';
import type { ConnectEmailKind } from '../../../supabase/functions/_shared/connectEmail';
import { factFindCall } from '@/lib/factFindApi';
import { findName, linkState } from '@/lib/factFindBroker';
import { withTicks, type ProposedDocuments } from '@/lib/factFindAssistant';
import { ONBOARDING_WAITING, onboardingStatusLine, type NextStepTool } from '@/lib/factFindNextSteps';
import { requestedLabels } from '@/lib/factFindRequest';
import { factFindOverview } from './FactFindApplicantPanel';
import { StepAssistant } from './FactFindAssistant';
import { NextStepsPanel } from './FactFindNextSteps';
import { toast } from 'sonner';

/**
 * The Next steps on the deal's Onboarding tab, once every applicant has completed the fact find. Reads the deal file's one
 * shared copy of the fact find. The tools it opens are the existing ones; each email keeps its own preview and Confirm send.
 */
/** One keyboard-accessible Summary line; it opens the full panel on the Onboarding tab. */
export function DealOnboardingStatus({ find, onOpen }: { find: DealFactFindFile['find']; onOpen: () => void }) {
  return <button type="button" data-testid="summary-onboarding-status" onClick={onOpen} className="text-left text-sm font-medium text-primary underline underline-offset-4">Onboarding: {onboardingStatusLine(find)}</button>;
}

export function DealNextSteps({ file, sample, board, onOpenAnswers, onOpenDocuments }: {
  file: DealFactFindFile; sample: boolean; /** The dashboard the deal sits on: Lost and Settled deals are closed. */ board: string | null;
  /** Opens the Fact Find tab at the answers. */ onOpenAnswers: () => void;
  /** Opens the Documents tab; `request` also opens its Request documents window, pre-ticked from `proposal` when given. */ onOpenDocuments: (request?: boolean, proposal?: ProposedDocuments[]) => void;
}) {
  const { user } = useAuth(); const [emailing, setEmailing] = useState<ConnectEmailKind | null>(null);
  const { find, changed, change } = file;
  if (!file.loaded) return <p role="status" className="text-sm text-muted-foreground">Loading fact find…</p>;
  if (file.error) return <p role="alert" className="text-sm text-destructive">{file.error}</p>;
  if (!find || factFindOverview(find).status !== 'signed') return <section className="ff-card p-5" data-testid="onboarding-waiting"><p className="text-sm text-muted-foreground">{ONBOARDING_WAITING}</p></section>;
  const people = [...find.fact_find_applicants].sort((a, b) => a.display_order - b.display_order); const primary = people[0];
  const others = people.slice(1).some(applicant => requestedLabels(applicant, find.doc_purpose).length > 0);
  const open = (tool: NextStepTool) => {
    if (tool === 'answers') onOpenAnswers();
    else if (tool === 'pdf') {
      if (sample) { toast.info('Sample mode — there is no PDF to download.'); return; }
      void (async () => { for (const applicant of people) { try { const result = await factFindCall({ action: 'pack', applicant_id: applicant.id }); const a = document.createElement('a'); a.href = result.url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { toast.error(`${applicant.name}: ${(e as Error).message}`); } } })();
    }
    else if (tool === 'email') setEmailing('general');
    else if (tool === 'request_email') setEmailing('document_request');
    else onOpenDocuments(tool === 'request');
  };
  return <div data-testid="deal-next-steps">
    <NextStepsPanel find={find} sample={sample} onOpen={open} onChanged={changed} onSampleChange={ticks => change(item => withTicks(item, ticks))}
      assistant={step => <StepAssistant find={find} step={step} email={user?.email} closed={board === 'lost' || board === 'settled'} sample={sample} onChanged={changed} onSample={change} onUseList={proposal => onOpenDocuments(true, proposal)} onOpenDocuments={() => onOpenDocuments()} />} />
    <ConnectEmailComposer open={!!emailing} onOpenChange={next => { if (!next) setEmailing(null); }} kind={emailing ?? 'general'} clientName={findName(find)} target={{ factFindId: find.id }}
      items={primary ? requestedLabels(primary, find.doc_purpose) : []}
      note={emailing === 'document_request' && others ? `This email lists ${primary?.name ?? 'the main applicant'}’s documents and carries their link. Co-applicants upload through their own link.` : undefined}
      sample={sample ? { clientEmail: primary?.email || 'sample.client@example.com', firstName: (primary?.name ?? '').split(' ')[0], brokerName: 'Sample Broker', linkAvailable: linkState(primary?.fact_find_links).state === 'active' } : null}
      onSent={() => void changed()} />
  </div>;
}
