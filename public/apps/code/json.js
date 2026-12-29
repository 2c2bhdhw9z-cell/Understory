/** Pretty-prints valid JSON by moving only whitespace, so long numbers, escapes and key order stay exactly as written
    (JSON.parse + stringify would round 12345678901234567890 and reorder numeric keys). */
export function prettyJson(text) {
  JSON.parse(text); // throws on anything that is not JSON
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}[\]:,]|[^\s{}[\]:,"]+/g);
  let out = '';
  let depth = 0;
  const line = () => `\n${'  '.repeat(depth)}`;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '{' || t === '[') {
      const close = t === '{' ? '}' : ']';
      if (tokens[i + 1] === close) { out += t + close; i++; } else { depth++; out += t + line(); }
    } else if (t === '}' || t === ']') { depth--; out += line() + t; }
    else if (t === ',') out += t + line();
    else if (t === ':') out += ': ';
    else out += t;
  }
  return `${out}\n`;
}
