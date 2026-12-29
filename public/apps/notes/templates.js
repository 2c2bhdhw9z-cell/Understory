// Ready-made notes. "‸" marks where the caret starts.
import { fmt } from '@os/ui';

const longDate = (t) => new Date(t).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export const TEMPLATES = [
  {
    id: 'meeting',
    label: 'Meeting notes',
    icon: 'users',
    title: (now) => `Meeting ${fmt.iso(now)}`,
    body: (now) => `**Date:** ${longDate(now)}\n**Attendees:** ‸\n\n## Agenda\n1. \n\n## Discussion\n- \n\n## Decisions\n- \n\n## Action items\n- [ ] \n\n#meeting\n`,
  },
  {
    id: 'journal',
    label: 'Journal entry',
    icon: 'book-open',
    title: (now) => `Journal ${fmt.iso(now)}`,
    body: (now) => `# ${longDate(now)}\n\n## How I feel\n‸\n\n## What happened\n\n## Grateful for\n1. \n2. \n3. \n\n## Tomorrow\n- [ ] \n\n#journal\n`,
  },
  {
    id: 'checklist',
    label: 'Checklist',
    icon: 'list-checks',
    title: (now) => `Checklist ${fmt.iso(now)}`,
    body: () => `## To do\n- [ ] ‸\n- [ ] \n- [ ] \n\n## Done\n\n#checklist\n`,
  },
  {
    id: 'project',
    label: 'Project plan',
    icon: 'kanban',
    title: () => 'New project',
    body: (now) => `**Goal:** ‸\n**Status:** Planning\n**Started:** ${fmt.iso(now)}\n\n## Milestones\n- [ ] \n\n## Tasks\n- [ ] \n\n## Risks\n- \n\n## Log\n- ${fmt.iso(now)}: project started\n\n#project\n`,
  },
];

export const DAILY = {
  title: (now) => fmt.iso(now),
  body: (now) => `# ${longDate(now)}\n\n## Today\n- [ ] ‸\n\n## Notes\n\n\n#daily\n`,
};

export function fillTemplate(text) {
  const caret = text.indexOf('‸');
  return { body: text.replace('‸', ''), caret: caret < 0 ? text.length : caret };
}
