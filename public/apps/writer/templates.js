// Starting points for new documents. Text in [square brackets] is for the writer to replace.
import { escapeHtml } from '@os/ui';

const today = () => new Date().toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
const me = (user) => escapeHtml(user?.displayName || user?.username || '[Your name]');
const table = (rows) => `<table><tbody>${rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${c || '<br>'}</td>` : `<th>${c}</th>`)).join('')}</tr>`).join('')}</tbody></table>`;

export const TEMPLATES = [
  { id: 'blank', name: 'Blank', icon: 'file', file: 'Untitled', html: () => '<p><br></p>' },
  {
    id: 'letter', name: 'Letter', icon: 'mail', file: 'Letter', font: 'Georgia', size: 12,
    html: (u) => `<p style="text-align: right">${me(u)}<br>[Your address]<br>${today()}</p><p>[Recipient name]<br>[Recipient address]</p><p>Dear [name],</p><p>I am writing to [say why you are writing, in one sentence].</p><p>[Give the details the reader needs.]</p><p>I look forward to hearing from you.</p><p>Yours sincerely,</p><p><br></p><p>${me(u)}</p>`,
  },
  {
    id: 'report', name: 'Report', icon: 'bar-chart-3', file: 'Report',
    html: (u) => `<h1>[Report title]</h1><p><i>${me(u)} · ${today()}</i></p><hr><h2>Summary</h2><p>[The main finding and what you recommend.]</p><h2>Background</h2><p>[Why this work was done.]</p><h2>Findings</h2><ul><li>[First finding]</li><li>[Second finding]</li></ul>${table([['Measure', 'Before', 'After'], ['[Name]', '', ''], ['[Name]', '', '']])}<h2>Next steps</h2><ol><li>[Action, owner, date]</li></ol>`,
  },
  {
    id: 'cv', name: 'CV', icon: 'user', file: 'CV',
    html: (u) => `<h1 style="text-align: center">${me(u)}</h1><p style="text-align: center">[Town] · [Email] · [Phone]</p><hr><h2>Profile</h2><p>[Two sentences about what you do well and what you want next.]</p><h2>Experience</h2><h3>[Job title], [Employer]</h3><p><i>[Month Year] – present</i></p><ul><li>[Something you achieved, with a number]</li><li>[A responsibility]</li></ul><h2>Education</h2><h3>[Qualification], [School]</h3><p><i>[Year]</i></p><h2>Skills</h2><ul><li>[Skill]</li><li>[Skill]</li></ul>`,
  },
  {
    id: 'minutes', name: 'Minutes', icon: 'users', file: 'Minutes',
    html: (u) => `<h1>[Meeting name]: minutes</h1><p><b>Date:</b> ${today()}<br><b>Chair:</b> [name]<br><b>Notes by:</b> ${me(u)}<br><b>Present:</b> [names]</p><h2>Agenda</h2><ol><li>[Topic]</li><li>[Topic]</li></ol><h2>Discussion</h2><p>[What was said and decided.]</p><h2>Actions</h2>${table([['Action', 'Owner', 'Due'], ['[Action]', '[Name]', '[Date]'], ['', '', '']])}<p>Next meeting: [date and place]</p>`,
  },
  {
    id: 'story', name: 'Story', icon: 'book-open', file: 'Story', font: 'Fraunces', size: 12,
    html: (u) => `<h1 style="text-align: center">[Title]</h1><p style="text-align: center"><i>by ${me(u)}</i></p><h2 style="text-align: center">Chapter one</h2><p>[Begin in the middle of something happening.]</p>`,
  },
];
