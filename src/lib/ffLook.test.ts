// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { FF, FF_STAT } from './ffLook';

const read = (path: string) => readFileSync(path, 'utf8');
const board = read('src/components/OnboardingBoard.tsx');
const leads = [read('src/components/LeadsPriorityList.tsx'), read('src/components/LeadsKanban.tsx')].join('\n');

// The Onboarding board (the former Fact Finds board) is the reference look. It and the Leads dashboard both build their
// rows and cards from the same class strings, so the designs cannot drift apart.
describe('the Onboarding board and the Leads cards share one card look', () => {
  it.each(Object.keys(FF))('the Onboarding board builds from the shared "%s"', name => {
    // The progress bars on its cards come from the shared Fact find / Documents component.
    expect(board + read('src/components/DealProgress.tsx')).toContain(`FF.${name}`);
  });
  it('the Leads list and board take their card styles from the shared look', () => {
    for (const name of ['list', 'row', 'rowTitleButton', 'openButton', 'chip', 'tile', 'count']) expect(read('src/components/LeadsPriorityList.tsx')).toContain(`FF.${name}`);
    for (const name of ['column', 'columnHead', 'count', 'card', 'cardTitleButton', 'cardChips', 'cardFigures', 'cardSelect', 'empty']) expect(read('src/components/LeadsKanban.tsx')).toContain(`FF.${name}`);
  });
  it('the Leads cards carry no initials circle, which the Onboarding cards do not have', () => {
    expect(read('src/components/LeadsPriorityList.tsx')).not.toContain('avatarTint');
    expect(leads).toContain('FF.card');
  });
  it('the stage dashboards (Parked, Lost, Pre-approved, Settled) and the WIP board build from the same look', () => {
    const stage = read('src/components/StageDashboard.tsx'); const wip = read('src/components/WIPDashboard.tsx') + read('src/components/DealProgress.tsx');
    for (const name of ['pageTitle', 'count', 'search', 'searchIcon', 'viewGroup', 'viewButton', 'viewOn', 'viewOff', 'list', 'empty']) expect(stage, name).toContain(`FF.${name}`);
    expect(stage).toContain('look="factFind"');
    for (const name of ['search', 'searchIcon', 'viewGroup', 'viewButton', 'column', 'columnIdle', 'columnHead', 'columnTitle', 'count', 'card', 'cardTitle', 'cardFigures', 'chip', 'meta', 'bar', 'empty']) expect(wip, name).toContain(`FF.${name}`);
    expect(wip).toContain('FF_AGING');
    // No initials circle on WIP cards either.
    expect(wip).not.toMatch(/first_name\?\.\[0\]/);
  });
  it('the figures cards at the top of the CRM are white cards with the red accent, not coloured blocks', () => {
    const kpi = read('src/components/PipelineKpiCard.tsx');
    for (const name of ['card', 'label', 'icon', 'number', 'note', 'foot']) expect(kpi).toContain(`FF_STAT.${name}`);
    expect(kpi).not.toContain('bg-gradient');
    expect(FF_STAT.card).toContain('ff-card');
  });
  it('every CRM dashboard sits on the paper surface', () => {
    expect(read('src/pages/AdminCRM.tsx')).toMatch(/data-testid="crm-main" className=\{`[^`]*ff-paper min-h-screen/);
  });
  it('no card or list row shows the ID received / not received chip; it stays in the fact find detail only', () => {
    expect(board).not.toContain('IdIndicator');
    expect(read('src/components/standalone-fact-find/FactFindStage.tsx')).not.toContain('IdIndicator');
    const waiting = read('src/components/standalone-fact-find/FactFindWaitingOn.tsx');
    const dense = waiting.slice(waiting.indexOf('if (dense) {'), waiting.indexOf('if (!documents) return'));
    expect(dense.length).toBeGreaterThan(100);
    expect(dense).not.toContain('IdIndicator');
  });
});
