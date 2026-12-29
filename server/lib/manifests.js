import fs from 'node:fs';
import path from 'node:path';

/** Reads every public/apps/<id>/manifest.json. A broken manifest only hides its own app. */
export function readManifests(publicDir) {
  const dir = path.join(publicDir, 'apps');
  const out = [];
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, e.name, 'manifest.json'), 'utf8'));
      out.push({ ...m, id: e.name });
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`Bad manifest for app ${e.name}: ${err.message}`);
    }
  }
  return out.sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || String(a.name).localeCompare(String(b.name)));
}
