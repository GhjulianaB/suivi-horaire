// Construit le site publiable dans docs/ (c'est ce dossier que GitHub Pages publie).
import { build, transform } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
rmSync('docs', { recursive: true, force: true });
mkdirSync('docs', { recursive: true });
cpSync('public', 'docs', { recursive: true });

await build({
  entryPoints: ['src/app.js'],
  outfile: 'docs/app.js',
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020', 'safari15'],
  define: { __VERSION__: JSON.stringify(pkg.version) },
  legalComments: 'none',
  logLevel: 'warning',
});

const css = await transform(readFileSync('src/styles.css', 'utf8'), { loader: 'css', minify: true });
writeFileSync('docs/app.css', css.code);

const hash = createHash('sha256').update(readFileSync('docs/app.js')).update(css.code).update(readFileSync('docs/index.html')).digest('hex').slice(0, 10);
writeFileSync('docs/sw.js', readFileSync('docs/sw.js', 'utf8').replace('__BUILD__', hash));
writeFileSync('docs/.nojekyll', '');
if (!existsSync('docs/icons/icon-192.png')) throw new Error('icônes manquantes');
console.log(`Site construit dans docs/ (version ${pkg.version}, build ${hash})`);
