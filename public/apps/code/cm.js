// CodeMirror setup: languages, colours that follow the OS theme, and one editor state per tab.
import * as C from '/vendor/codemirror.js';

const t = C.tags;

const theme = C.EditorView.theme({
  '&': { color: 'var(--text)', backgroundColor: 'var(--surface)', height: '100%', fontSize: 'var(--code-size, 13px)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', fontVariantLigatures: 'none', lineHeight: '1.55' },
  '.cm-content': { caretColor: 'var(--text)' },
  '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--text)' },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { background: 'color-mix(in srgb, var(--accent) 34%, transparent)' },
  '.cm-gutters': { backgroundColor: 'var(--surface-2)', color: 'var(--muted)', border: 'none', borderRight: '1px solid var(--border)' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--surface-3) 40%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--surface-3)', color: 'var(--text)' },
  '.cm-foldGutter span': { cursor: 'pointer', padding: '0 2px', display: 'inline-flex', height: '1.55em', alignItems: 'center' },
  '.cm-foldPlaceholder': { background: 'var(--surface-3)', border: '1px solid var(--border)', color: 'var(--muted)', padding: '0 6px' },
  '.cm-panels': { backgroundColor: 'var(--surface-2)', color: 'var(--text)' },
  '.cm-panels-top': { borderBottom: '1px solid var(--border)' },
  '.cm-panel.cm-search': { padding: '6px 30px 6px 8px', fontFamily: 'var(--font-ui)' },
  '.cm-panel.cm-search [name=close]': { color: 'var(--text)', fontSize: '18px', top: '4px', right: '8px', cursor: 'pointer' },
  '.cm-panel.cm-search label': { fontSize: '12px', color: 'var(--text-2)' },
  '.cm-textfield': { background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '6px', fontSize: '12.5px', padding: '3px 8px' },
  '.cm-button': { backgroundImage: 'none', backgroundColor: 'var(--surface-3)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' },
  '.cm-dialog': { background: 'var(--surface-2)', color: 'var(--text)', fontFamily: 'var(--font-ui)' },
  '.cm-dialog-close': { color: 'var(--text)' },
  '.cm-tooltip': { backgroundColor: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '6px', boxShadow: 'var(--shadow)' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-mono)', fontSize: '12.5px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--accent)', color: 'var(--on-accent)' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--warning) 30%, transparent)', outline: '1px solid var(--warning)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--accent) 55%, transparent)' },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--info) 24%, transparent)' },
  '&.cm-focused .cm-matchingBracket, .cm-matchingBracket': { backgroundColor: 'color-mix(in srgb, var(--accent) 34%, transparent)', outline: '1px solid var(--accent-line)' },
  '.cm-nonmatchingBracket': { color: 'var(--danger)' },
  '.cm-diagnostic': { fontFamily: 'var(--font-ui)' },
  '.cm-placeholder': { color: 'var(--muted)' },
});

const colours = C.HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword, t.moduleKeyword, t.definitionKeyword, t.self], color: 'var(--code-kw)' },
  { tag: [t.string, t.special(t.string), t.regexp, t.attributeValue, t.character], color: 'var(--code-str)' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit, t.color, t.constant(t.name)], color: 'var(--code-num)' },
  { tag: [t.comment, t.meta, t.processingInstruction, t.documentMeta], color: 'var(--code-com)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: 'var(--code-fn)' },
  { tag: [t.typeName, t.className, t.namespace, t.definition(t.typeName)], color: 'var(--code-type)' },
  { tag: [t.propertyName, t.attributeName], color: 'var(--code-prop)' },
  { tag: [t.tagName, t.angleBracket], color: 'var(--code-tag)' },
  { tag: [t.operator, t.punctuation, t.separator, t.bracket], color: 'var(--text-2)' },
  { tag: t.heading, color: 'var(--code-fn)', fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: '700' },
  { tag: [t.link, t.url], color: 'var(--info)', textDecoration: 'underline' },
  { tag: t.monospace, color: 'var(--code-str)' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.invalid, color: 'var(--danger)' },
]);

export const LANGUAGES = {
  '.js': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript', '.jsx': 'JavaScript (JSX)', '.ts': 'TypeScript', '.tsx': 'TypeScript (TSX)',
  '.json': 'JSON', '.html': 'HTML', '.htm': 'HTML', '.css': 'CSS', '.md': 'Markdown', '.markdown': 'Markdown', '.py': 'Python', '.xml': 'XML', '.svg': 'XML',
};
export const languageName = (ext) => LANGUAGES[ext] || 'Plain text';

// Fenced code blocks in Markdown are coloured too.
const fenced = (info) => ({ js: C.javascriptLanguage, javascript: C.javascriptLanguage, ts: C.typescriptLanguage, json: C.jsonLanguage, html: C.htmlLanguage, css: C.cssLanguage, py: C.pythonLanguage, python: C.pythonLanguage })[info.trim().toLowerCase()] || null;
const words = () => C.EditorState.languageData.of(() => [{ autocomplete: C.completeAnyWord }]);

function language(ext) {
  switch (ext) {
    case '.js': case '.mjs': case '.cjs': case '.jsx':
      return [C.javascript({ jsx: ext === '.jsx' }), C.javascriptLanguage.data.of({ autocomplete: C.scopeCompletionSource(globalThis) })];
    case '.ts': case '.tsx':
      return [C.javascript({ typescript: true, jsx: ext === '.tsx' }), C.typescriptLanguage.data.of({ autocomplete: C.scopeCompletionSource(globalThis) })];
    case '.json': return [C.json(), words(), C.linter(jsonLint, { delay: 300 }), C.lintGutter()];
    case '.html': case '.htm': return C.html();
    case '.css': return C.css();
    case '.md': case '.markdown': return [C.markdown({ base: C.markdownLanguage, codeLanguages: fenced }), words()];
    case '.py': return [C.python(), C.indentUnit.of('    ')];
    case '.xml': case '.svg': return [C.xml(), words()];
    default: return words();
  }
}

// The browser's JSON errors often name no position, so the line comes from the syntax tree.
function jsonLint({ state }) {
  const text = state.doc.toString();
  if (!text.trim()) return [];
  try { JSON.parse(text); return []; } catch (e) {
    const line = state.doc.line(syntaxErrorLine(state) || 1);
    return [{ from: line.from + line.text.length - line.text.trimStart().length, to: line.to, severity: 'error', message: e.message }];
  }
}

export const wrapSlot = new C.Compartment();
export const wrapExtension = (on) => (on ? C.EditorView.lineWrapping : []);

// Drawn as SVG: CodeMirror's default arrow (U+2304) is missing from many fonts, which leaves it invisible.
function foldArrow(open) {
  const el = document.createElement('span');
  el.title = open ? 'Fold line' : 'Unfold line';
  el.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${open ? 'm6 9 6 6 6-6' : 'm9 6 6 6-6 6'}"/></svg>`;
  return el;
}

/** A fresh state for one file. onUpdate(update) is called for every change of this file's editor. */
export function createState(doc, ext, { wrap, onUpdate, extraKeys = [] }) {
  const tab = ext === '.py' ? '    ' : '  ';
  return C.EditorState.create({
    doc,
    extensions: [
      C.lineNumbers(), C.highlightActiveLineGutter(), C.highlightSpecialChars(), C.history(), C.foldGutter({ markerDOM: foldArrow }),
      C.drawSelection(), C.dropCursor(), C.EditorState.allowMultipleSelections.of(true), C.indentOnInput(),
      C.syntaxHighlighting(colours), C.bracketMatching(), C.closeBrackets(), C.autocompletion(),
      C.rectangularSelection(), C.crosshairCursor(), C.highlightActiveLine(), C.highlightSelectionMatches(),
      C.search({ top: true }), C.indentUnit.of(tab), C.EditorState.tabSize.of(tab.length),
      language(ext),
      C.keymap.of([
        ...extraKeys,
        { key: 'Ctrl-g', run: C.gotoLine, preventDefault: true },
        { key: 'Alt-g', run: C.gotoLine, preventDefault: true },
        ...C.closeBracketsKeymap, ...C.defaultKeymap, ...C.searchKeymap, ...C.historyKeymap, ...C.foldKeymap,
        ...C.completionKeymap, ...C.lintKeymap, C.indentWithTab,
      ]),
      wrapSlot.of(wrapExtension(wrap)),
      C.EditorView.updateListener.of(onUpdate),
      C.EditorView.contentAttributes.of({ 'aria-label': 'Code' }),
      theme,
    ],
  });
}

/** Line of the first syntax error, or 0. An error "at the end" counts for the last line that has text. */
export function syntaxErrorLine(state) {
  const tree = C.ensureSyntaxTree(state, state.doc.length, 500) || C.syntaxTree(state);
  const end = state.doc.toString().trimEnd().length;
  let line = 0;
  tree.iterate({
    enter(node) {
      if (line) return false;
      if (node.type.isError) line = state.doc.lineAt(Math.min(node.from, end)).number;
      return undefined;
    },
  });
  return line;
}
