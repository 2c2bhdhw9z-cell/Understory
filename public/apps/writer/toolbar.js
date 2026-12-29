// The formatting bar. Buttons never take the keyboard: the selection stays in the page.
import { html, Icon, IconButton, Sep, cls } from '@os/ui';

export const FONTS = {
  Figtree: "'Figtree', sans-serif",
  Fraunces: "'Fraunces', Georgia, serif",
  Georgia: 'Georgia, serif',
  'Times New Roman': "'Times New Roman', Times, serif",
  Arial: 'Arial, Helvetica, sans-serif',
  Verdana: 'Verdana, Geneva, sans-serif',
  'JetBrains Mono': "'JetBrains Mono', monospace",
};
export const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 24, 30, 36, 48];
const STYLES = [['p', 'Normal text'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['blockquote', 'Quote'], ['pre', 'Code block']];
const TEXT_COLORS = [['Black', '#161c18'], ['Grey', '#6b756e'], ['Red', '#b3261e'], ['Orange', '#b45309'], ['Green', '#2e7031'], ['Blue', '#1d5fa7'], ['Purple', '#6b3fa0']];
const MARKS = [['Yellow', '#fff19a'], ['Green', '#c9f0b4'], ['Blue', '#c4e3ff'], ['Pink', '#ffd0e0'], ['Orange', '#ffdcb0']];

const keep = (e) => e.preventDefault();
const Tool = ({ icon, title, active, ...rest }) => html`<${IconButton} icon=${icon} title=${title} active=${active} onMouseDown=${keep} ...${rest} />`;
const LINES = { left: 'M3 6h18M3 10h11M3 14h18M3 18h11', center: 'M3 6h18M7 10h10M3 14h18M7 18h10', right: 'M3 6h18M10 10h11M3 14h18M10 18h11', justify: 'M3 6h18M3 10h18M3 14h18M3 18h18' };
/** The icon set has no alignment glyphs, so these four are drawn here. */
export const AlignButton = ({ align, title, active, ...rest }) => html`<button type="button" class=${cls('iconbtn', active && 'active')} title=${title} aria-label=${title} aria-pressed=${!!active} onMouseDown=${keep} ...${rest}>
  <svg class="icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d=${LINES[align]} /></svg></button>`;
const Glyph = ({ text, title, active, style, ...rest }) => html`<button type="button" class=${cls('iconbtn writer-glyph', active && 'active')} title=${title} aria-label=${title} aria-pressed=${!!active} style=${style} onMouseDown=${keep} ...${rest}>${text}</button>`;

export function FormatBar({ ctx, ed, ui, meta, onLink, onImage, onTable }) {
  const colorMenu = (e) => ctx.contextMenu(e, [
    ...TEXT_COLORS.map(([label, color]) => ({ label: `Text ${label.toLowerCase()}`, color, onClick: () => ed.setColor('fore', color) })),
  ]);
  const markMenu = (e) => ctx.contextMenu(e, [
    ...MARKS.map(([label, color]) => ({ label: `${label} highlight`, color, onClick: () => ed.setColor('back', color) })),
    { label: 'No highlight', icon: 'x', onClick: () => ed.setColor('back', 'transparent') },
  ]);
  const font = FONTS[ui.font] ? ui.font : meta.font;
  const size = ui.size || meta.size;
  return html`<div class="toolbar writer-format" role="toolbar" aria-label="Formatting">
    <${Tool} icon="undo-2" title="Undo (Ctrl+Z)" disabled=${!ui.canUndo} onClick=${ed.undo} />
    <${Tool} icon="redo-2" title="Redo (Ctrl+Shift+Z)" disabled=${!ui.canRedo} onClick=${ed.redo} />
    <${Sep} />
    <select class="input writer-select" aria-label="Paragraph style" title="Paragraph style" value=${ui.block && STYLES.some(([v]) => v === ui.block) ? ui.block : 'p'} disabled=${!!ui.cell}
      onChange=${(e) => ed.setBlock(e.target.value)}>${STYLES.map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select>
    <select class="input writer-select" aria-label="Font" title="Font" value=${font} onChange=${(e) => ed.setFont(FONTS[e.target.value])}>
      ${Object.keys(FONTS).map((f) => html`<option value=${f}>${f}</option>`)}</select>
    <select class="input writer-select writer-size" aria-label="Font size" title="Font size" value=${String(size)} onChange=${(e) => ed.setSize(Number(e.target.value))}>
      ${[...new Set([...SIZES, size])].sort((a, b) => a - b).map((s) => html`<option value=${String(s)}>${s}</option>`)}</select>
    <${Sep} />
    <${Glyph} text="B" title="Bold (Ctrl+B)" active=${ui.bold} style="font-weight:800" onClick=${() => ed.format('bold')} />
    <${Glyph} text="I" title="Italic (Ctrl+I)" active=${ui.italic} style="font-style:italic;font-family:Georgia,serif" onClick=${() => ed.format('italic')} />
    <${Glyph} text="U" title="Underline (Ctrl+U)" active=${ui.underline} style="text-decoration:underline" onClick=${() => ed.format('underline')} />
    <${Glyph} text="S" title="Strikethrough (Ctrl+Shift+X)" active=${ui.strike} style="text-decoration:line-through" onClick=${() => ed.format('strikeThrough')} />
    <button type="button" class="iconbtn writer-glyph" title="Text colour" aria-label="Text colour" onMouseDown=${keep} onClick=${colorMenu}><span class="writer-swatch" style="border-color:#b3261e">A</span></button>
    <button type="button" class="iconbtn" title="Highlight" aria-label="Highlight" onMouseDown=${keep} onClick=${markMenu}><${Icon} name="paint-bucket" size=${17} /></button>
    <${Tool} icon="eraser" title="Clear formatting (Ctrl+\\)" onClick=${ed.clearFormatting} />
    <${Sep} />
    ${[['left', 'L'], ['center', 'E'], ['right', 'R'], ['justify', 'J']].map(([v, key]) => html`
      <${AlignButton} key=${v} align=${v} title=${`Align ${v} (Ctrl+Shift+${key})`} active=${(ui.align || 'left') === v} onClick=${() => ed.setAlign(v)} />`)}
    <${Sep} />
    <${Tool} icon="list" title="Bulleted list (Ctrl+Shift+8)" active=${ui.list === 'ul'} onClick=${() => ed.toggleList('ul')} />
    <${Tool} icon="list-ordered" title="Numbered list (Ctrl+Shift+7)" active=${ui.list === 'ol'} onClick=${() => ed.toggleList('ol')} />
    <${Tool} icon="list-checks" title="Checklist (Ctrl+Shift+9)" active=${ui.list === 'check'} onClick=${() => ed.toggleList('check')} />
    <${Sep} />
    <${Tool} icon="quote" title="Quote" active=${ui.block === 'blockquote'} onClick=${() => ed.setBlock('blockquote')} />
    <${Tool} icon="code" title="Code block" active=${ui.block === 'pre'} onClick=${() => ed.setBlock('pre')} />
    <${Tool} icon="link" title="Link (Ctrl+K)" active=${!!ui.link} onClick=${onLink} />
    <${Tool} icon="image" title="Picture" onClick=${onImage} />
    <${Tool} icon="table" title="Insert table" disabled=${!!ui.cell} onClick=${onTable} />
    <${Tool} icon="minus" title="Horizontal rule" onClick=${ed.insertHr} />
  </div>`;
}
