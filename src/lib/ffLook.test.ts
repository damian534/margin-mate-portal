// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { FF } from './ffLook';

const read = (path: string) => readFileSync(path, 'utf8');
const factFinds = [read('src/pages/FactFind.tsx'), read('src/components/standalone-fact-find/FactFindStage.tsx'), read('src/components/standalone-fact-find/FactFindWaitingOn.tsx')].join('\n');
const leads = [read('src/components/LeadsPriorityList.tsx'), read('src/components/LeadsKanban.tsx')].join('\n');

describe('Leads cards share the Fact Finds card look', () => {
  it.each(Object.entries(FF))('the Fact Finds screens still use "%s"', (_name, classes) => {
    expect(factFinds).toContain(classes);
  });
  it('the Leads list and board take their card styles from the shared look', () => {
    for (const name of ['list', 'row', 'rowTitleButton', 'openButton', 'chip', 'tile', 'count']) expect(read('src/components/LeadsPriorityList.tsx')).toContain(`FF.${name}`);
    for (const name of ['column', 'columnHead', 'count', 'card', 'cardTitleButton', 'cardChips', 'cardFigures', 'cardSelect', 'empty']) expect(read('src/components/LeadsKanban.tsx')).toContain(`FF.${name}`);
  });
  it('the Leads cards carry no initials circle, which the Fact Finds cards do not have', () => {
    expect(read('src/components/LeadsPriorityList.tsx')).not.toContain('avatarTint');
    expect(leads).toContain('FF.card');
  });
});
