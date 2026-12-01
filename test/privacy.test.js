import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Le dépôt est public : il ne doit contenir ni adresse e-mail personnelle, ni données de pointage.
const skip = new Set(['node_modules', '.git']);
function* files(dir) {
  for (const n of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(n.name)) continue;
    const p = path.join(dir, n.name);
    if (n.isDirectory()) yield* files(p);
    else if (!/\.(png|woff2|zip)$/.test(n.name)) yield p;
  }
}
test('aucune donnée personnelle dans le dépôt', () => {
  const bad = [/gmail\.com/i, /ghjuliana/i, /papier-2026/, /reprise-novembre/i, /Blanco/];
  for (const f of files(path.resolve('.'))) {
    if (f.endsWith('privacy.test.js')) continue;
    const t = fs.readFileSync(f, 'utf8');
    for (const re of bad) assert.ok(!re.test(t), `${f} contient ${re}`);
  }
});
test('la configuration Firebase livrée est un modèle vide', () => {
  const t = fs.readFileSync('docs/firebase-config.js', 'utf8');
  assert.match(t, /COLLER/);
});
