# Credits

Everything not listed here was written for Understory.

| What | Version | Used for | License |
|---|---|---|---|
| [Preact](https://github.com/preactjs/preact) | 11.3.0 | UI rendering (vendored) | MIT |
| [htm](https://github.com/developit/htm) | 3.1.1 | JSX-like templates without a build step (vendored) | Apache-2.0 |
| [marked](https://github.com/markedjs/marked) | 18.4.4 | Markdown parsing (vendored) | MIT |
| [DOMPurify](https://github.com/cure53/DOMPurify) | 3.5.2 | HTML sanitising (vendored) | MPL-2.0 OR Apache-2.0 |
| [Lucide](https://github.com/lucide-icons/lucide) | 1.96.0 | Interface glyphs (vendored SVG paths) | ISC |
| [Figtree](https://github.com/erikdkennedy/figtree) via Fontsource | 6.0.0 | Interface font | OFL-1.1 |
| [Fraunces](https://github.com/undercasetype/Fraunces) via Fontsource | 6.0.2 | Display font | OFL-1.1 |
| [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) via Fontsource | 6.0.1 | Monospace font | OFL-1.1 |
| [Playwright](https://github.com/microsoft/playwright) | 1.66.1 | Browser tests only (not needed to run the OS) | Apache-2.0 |
| [CodeMirror 6](https://codemirror.net) (view 6.44.5, state 6.7.6, language 6.13.1 and add-ons) | 6.0.2 | Code editor, bundled into `public/vendor/codemirror.js` | MIT |
| [Lezer](https://lezer.codemirror.net) parsers (common, highlight, lr and grammars) | 1.x | Syntax highlighting, in the same bundle | MIT |
| [style-mod](https://github.com/marijnh/style-mod), [crelt](https://github.com/marijnh/crelt), [w3c-keyname](https://github.com/marijnh/w3c-keyname), [find-cluster-break](https://github.com/marijnh/find-cluster-break) | 4.1.5, 1.0.7, 2.2.8, 1.0.4 | CodeMirror helpers, in the same bundle | MIT |
| [esbuild](https://github.com/evanw/esbuild) | 0.28.2 | Builds that bundle once (not needed to run the OS) | MIT |

License texts are in `public/vendor/licenses/`; CodeMirror's is at the top of `public/vendor/codemirror.js`.
