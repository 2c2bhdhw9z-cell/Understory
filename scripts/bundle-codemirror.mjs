// Builds public/vendor/codemirror.js, the single committed ES module the Code app imports.
// Only needed when CodeMirror is upgraded: `npm install && node scripts/bundle-codemirror.mjs`.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const entry = `
export { EditorState, Compartment, StateEffect, StateField, EditorSelection, Transaction, Prec } from '@codemirror/state';
export { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor,
  rectangularSelection, crosshairCursor, highlightTrailingWhitespace, placeholder, Decoration } from '@codemirror/view';
export { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment, toggleBlockComment, undo, redo, selectAll,
  addCursorAbove, addCursorBelow } from '@codemirror/commands';
export { search, searchKeymap, highlightSelectionMatches, openSearchPanel, closeSearchPanel, gotoLine, selectNextOccurrence,
  selectSelectionMatches, searchPanelOpen } from '@codemirror/search';
export { foldGutter, foldKeymap, bracketMatching, indentOnInput, syntaxHighlighting, HighlightStyle, indentUnit, foldAll, unfoldAll,
  foldCode, unfoldCode, syntaxTree, ensureSyntaxTree, indentRange } from '@codemirror/language';
export { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, completeAnyWord, startCompletion } from '@codemirror/autocomplete';
export { linter, lintGutter, lintKeymap, forceLinting } from '@codemirror/lint';
export { javascript, javascriptLanguage, typescriptLanguage, scopeCompletionSource } from '@codemirror/lang-javascript';
export { json, jsonLanguage, jsonParseLinter } from '@codemirror/lang-json';
export { html, htmlLanguage } from '@codemirror/lang-html';
export { css, cssLanguage } from '@codemirror/lang-css';
export { markdown, markdownLanguage } from '@codemirror/lang-markdown';
export { python, pythonLanguage } from '@codemirror/lang-python';
export { xml } from '@codemirror/lang-xml';
export { tags } from '@lezer/highlight';
`;

const license = readFileSync(path.join(root, 'node_modules/@codemirror/view/LICENSE'), 'utf8').trim();

await build({
  stdin: { contents: entry, resolveDir: root, sourcefile: 'codemirror-entry.js' },
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  legalComments: 'none',
  outfile: path.join(root, 'public/vendor/codemirror.js'),
  banner: { js: `/*! CodeMirror 6 and Lezer (with style-mod, w3c-keyname, crelt, @marijn/find-cluster-break). Built by scripts/bundle-codemirror.mjs.\n\n${license}\n*/` },
  logLevel: 'info',
});
