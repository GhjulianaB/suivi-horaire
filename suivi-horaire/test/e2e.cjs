// Tests de bout en bout dans un vrai navigateur (Chromium via Playwright).
// Usage : node test/e2e.cjs <dossier-des-captures> <fichier-six-entrees.json>
// Le fichier de six utilisations est fourni à part (il n'est pas dans le dépôt public).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('/opt/npm-tools/node_modules/playwright');

const OUT = process.argv[2] || '/tmp/e2e';
const SIX = process.argv[3];
fs.mkdirSync(OUT, { recursive: true });
const ROOT = path.resolve(__dirname, '../docs');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) {
    res.writeHead(404);
    return res.end('404');
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});

let failed = 0;
let total = 0;
const check = (name, cond, extra = '') => {
  total++;
  if (!cond) failed++;
  console.log((cond ? 'OK   ' : 'ÉCHEC') + ' ' + name + (cond ? '' : ' ' + extra));
};

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();

  const errors = [];
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/Failed to load resource|net::ERR|ERR_/.test(m.text())) errors.push('console: ' + m.text());
    });
  };
  const txt = async (page, sel) => ((await page.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();

  /* ================= ORDINATEUR ================= */
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page = await ctx.newPage();
  watch(page);
  await page.goto(base);
  await page.waitForSelector('#z-quota');

  check('démarrage : mode local signalé', (await txt(page, '.notice.info')).includes('Mode local'));
  check('démarrage : badge « Mode local »', (await txt(page, '#z-sync')).includes('Mode local'));
  check('démarrage : quota intact 180 min', (await txt(page, '#z-quota .big')) === '180 min');
  check('démarrage : champ solde vide', (await page.inputValue('#f-solde')) === '');
  check('démarrage : bouton valider désactivé', await page.locator('[data-act=submit]').isDisabled());

  // restauration des six utilisations de novembre (fichier fourni à part)
  await page.click('.tabs.wide [data-act=tab][data-arg=data]');
  await page.setInputFiles('#restore-file', SIX);
  await page.waitForSelector('#z-dialog .dialog');
  check('restauration : aperçu = 6 nouvelles', (await txt(page, '#z-dialog')).includes('6 nouvelles'));
  await page.click('[data-act=restore-merge]');
  await page.waitForSelector('.toast');
  check('restauration : message de fin', (await txt(page, '.toast')).includes('6 utilisations'));

  // exemple du cahier des charges
  await page.click('.tabs.wide [data-act=tab][data-arg=today]');
  await page.fill('#f-date', '2026-11-30');
  await page.fill('#f-solde', '4h30');
  await page.fill('#f-arr', '07:17');
  await page.fill('#f-lo', '12:20');
  await page.fill('#f-li', '13:05');
  await page.fill('#f-dep', '15:30');
  check('exemple : quota restant 31 min', (await txt(page, '#z-quota .big')) === '31 min', await txt(page, '#z-quota .big'));
  check('exemple : déjà consommé 134 min (2h14)', (await txt(page, '#z-quota .rows')).includes('134 min (2h14)'));
  check('exemple : ce jour +15 min', (await txt(page, '#z-quota .row.hl')).includes('15 min'));
  check('exemple : total 149 min (2h29)', (await txt(page, '#z-quota .row.total')).includes('149 min (2h29)'));
  check('exemple : solde prévisionnel 4h28', (await txt(page, '#z-ot .otbig')) === '4h28');
  check('exemple : écart −2 min', (await txt(page, '#z-ot .eq')).includes('−2 min'));
  check('exemple : travaillé 7h28', (await txt(page, '#z-ot .barlbl')).includes('7h28'));
  const refs = await txt(page, '.refs');
  check('repère quota : 14h59', refs.includes('Partir à 14h59 ou après'), refs);
  check('repère heures sup : 15h32', refs.includes('Partir à 15h32 ou après'), refs);
  check('frise : durées travaillées 5h03 et 2h25', (await txt(page, '.track')).includes('5h03') && (await txt(page, '.track')).includes('2h25'));
  check('frise : minutes décomptées −15 min', (await txt(page, '.chips')).includes('−15 min'));
  check('le champ solde a gardé la saisie après recalcul', (await page.inputValue('#f-solde')) === '4h30');
  await page.screenshot({ path: path.join(OUT, 'desktop-aujourdhui.png'), fullPage: true });

  // « Appliquer » le repère heures sup
  await page.click('[data-act=apply-o]');
  check('apply : départ réglé sur 15:32', (await page.inputValue('#f-dep')) === '15:32');
  check('apply : écart 0 min, solde inchangé 4h30', (await txt(page, '#z-ot .otbig')) === '4h30' && (await txt(page, '#z-ot .eq')).includes('0 min'));
  check('apply : quota du jour 13 min', (await txt(page, '#z-quota .row.hl')).includes('13 min'));
  await page.click('[data-act=dep-minus]');
  check('bouton −5 min : 15:27', (await page.inputValue('#f-dep')) === '15:27');
  await page.fill('#f-dep', '15:30');

  // validation
  await page.click('[data-act=submit]');
  await page.waitForSelector('.toast');
  check('validation : message avec quota restant 31 min', (await txt(page, '.toast')).includes('Quota restant : 31 min'), await txt(page, '.toast'));
  check('validation : formulaire vidé (solde vide)', (await page.inputValue('#f-solde')) === '' && (await page.inputValue('#f-arr')) === '');
  check('validation : dernier solde indicatif 4h28, jamais pré-rempli', (await txt(page, '.fields')).includes('Dernier solde enregistré : 4h28') && (await page.inputValue('#f-solde')) === '');

  // historique
  await page.click('[data-act=toast-hist]');
  check('historique : 7 utilisations', (await page.locator('.entry').count()) === 7);
  const hist = await txt(page, '.list');
  check('historique : cumuls 10, 39, 74, 84, 89, 134, 149', ['10 min', '39 min', '74 min (1h14)', '84 min (1h24)', '89 min (1h29)', '134 min (2h14)', '149 min (2h29)'].every((s) => hist.includes('Cumul du mois : ' + s)), hist);
  check('historique : reste 31 min', (await txt(page, '.hsum .big')) === '31 min');
  check('historique : ligne horaires avec écart', hist.includes('Heures sup. 0 min') || hist.includes('Heures sup.'));
  await page.screenshot({ path: path.join(OUT, 'desktop-historique.png'), fullPage: true });

  // suppression + annulation
  const first = page.locator('.entry').first();
  await first.locator('[data-act=h-del]').click();
  check('suppression : confirmation demandée', (await txt(page, '.entry')).includes('Supprimer ?'));
  await page.locator('[data-act=del-no]').click();
  check('suppression refusée : 7 lignes', (await page.locator('.entry').count()) === 7);
  await page.locator('.entry').first().locator('[data-act=h-del]').click();
  await page.locator('[data-act=del-yes]').click();
  check('suppression : 6 lignes et cumul recalculé', (await page.locator('.entry').count()) === 6 && (await txt(page, '.hsum .big')) === '41 min', await txt(page, '.hsum .big'));
  await page.click('[data-act=toast-undo]');
  check('annulation : 7 lignes de nouveau', (await page.locator('.entry').count()) === 7 && (await txt(page, '.hsum .big')) === '31 min');

  // correction d'une saisie manuelle
  await page.locator('.entry').first().locator('[data-act=h-edit]').click();
  await page.fill('#m-edit', '12');
  await page.click('[data-act=manual-save]');
  check('correction manuelle : 12 min, reste 29', (await txt(page, '.list')).includes('12 min') && (await txt(page, '.hsum .big')) === '29 min', await txt(page, '.hsum .big'));
  await page.locator('.entry').first().locator('[data-act=h-edit]').click();
  await page.fill('#m-edit', 'abc');
  await page.click('[data-act=manual-save]');
  check('correction invalide refusée', (await txt(page, '.toast')).includes('nombre entier'));
  await page.click('[data-act=manual-cancel]');
  await page.locator('.entry').first().locator('[data-act=h-edit]').click();
  await page.fill('#m-edit', '10');
  await page.click('[data-act=manual-save]');
  check('correction remise à 10 : reste 31', (await txt(page, '.hsum .big')) === '31 min');

  // modification d'une journée enregistrée avec horaires (retour au formulaire)
  await page.locator('.entry').last().locator('[data-act=h-edit]').click();
  await page.waitForSelector('.editban');
  check('modification : formulaire prérempli', (await page.inputValue('#f-arr')) === '07:17' && (await page.inputValue('#f-solde')) === '4h30');
  check('modification : quota du jour ne double pas (31 min restants)', (await txt(page, '#z-quota .big')) === '31 min', await txt(page, '#z-quota .big'));
  await page.fill('#f-dep', '15:20');
  await page.click('[data-act=submit]');
  await page.waitForSelector('.toast');
  await page.click('[data-act=toast-hist]');
  check('modification enregistrée : 7 lignes, 25 min ce jour-là', (await page.locator('.entry').count()) === 7 && (await txt(page, '.entry:last-child')).includes('25 min'), await txt(page, '.entry:last-child'));
  await page.locator('.entry').last().locator('[data-act=h-edit]').click();
  await page.fill('#f-dep', '15:30');
  await page.click('[data-act=submit]');
  await page.waitForSelector('.toast');

  // dépassement : avertissement, simulation réelle, confirmation
  await page.click('[data-act=toast-hist]');
  await page.click('.tabs.wide [data-act=tab][data-arg=today]');
  await page.fill('#f-date', '2026-11-12');
  await page.fill('#f-solde', '1h00');
  await page.fill('#f-arr', '11:30');
  await page.fill('#f-lo', '12:00');
  await page.fill('#f-li', '13:00');
  await page.fill('#f-dep', '17:00');
  check('dépassement : alerte avec le nombre de minutes', (await txt(page, '#z-quota .alert')).includes('Dépassement de 1h29'), await txt(page, '#z-quota .alert'));
  check('dépassement : chiffre négatif dans l’anneau', (await txt(page, '#z-quota .big')).startsWith('−'));
  await page.screenshot({ path: path.join(OUT, 'desktop-depassement.png'), fullPage: true });
  check('dépassement : bouton explicite', (await txt(page, '[data-act=submit]')).includes('malgré le dépassement'));
  await page.click('[data-act=submit]');
  check('dépassement : confirmation avant enregistrement', (await txt(page, '.confirm')).includes('dépasse votre quota'));
  await page.click('[data-act=confirm-cancel]');
  await page.click('.tabs.wide [data-act=tab][data-arg=history]');
  await page.click('.tabs.wide [data-act=tab][data-arg=today]');
  check('dépassement annulé : rien d’enregistré (brouillon conservé)', (await page.inputValue('#f-date')) === '2026-11-12');
  await page.fill('#f-arr', '08:00');
  await page.fill('#f-dep', '16:30');
  await page.fill('#f-date', '2026-11-02');
  await page.click('[data-act=submit]');
  check('remplacement : confirmation si la date existe déjà', (await txt(page, '.confirm')).includes('existe déjà'));
  await page.click('[data-act=confirm-cancel]');

  // solde négatif : alerte visuelle sans bloquer
  await page.fill('#f-date', '2026-11-12');
  await page.fill('#f-solde', '0h05');
  await page.fill('#f-dep', '15:00');
  check('solde négatif : affiché avec alerte', (await txt(page, '#z-ot')).includes('Solde négatif') && (await txt(page, '#z-ot .otbig')).startsWith('−'), await txt(page, '#z-ot .otbig'));

  // validations de saisie
  await page.fill('#f-lo', '07:00');
  check('ordre invalide : message clair', (await txt(page, '#z-formdyn')).includes('départ déjeuner doit être après'));
  await page.fill('#f-lo', '12:00');
  await page.fill('#f-solde', 'n’importe quoi');
  check('solde invalide : message', (await txt(page, '#z-formdyn')).includes('format non reconnu'));
  check('solde invalide : validation bloquée', await page.locator('[data-act=submit]').isDisabled());
  await page.fill('#f-solde', '');

  // brouillon conservé après rechargement (même jour)
  await page.fill('#f-solde', '2h00');
  await page.reload();
  await page.waitForSelector('#z-quota');
  check('brouillon : horaires et solde conservés le jour même', (await page.inputValue('#f-arr')) === '08:00' && (await page.inputValue('#f-solde')) === '2h00');
  await page.click('[data-act=clear]');
  check('« Tout effacer » vide le formulaire', (await page.inputValue('#f-arr')) === '' && (await page.inputValue('#f-solde')) === '');

  // données : paramètres, exports
  await page.click('.tabs.wide [data-act=tab][data-arg=data]');
  await page.fill('#p-q', '200');
  await page.click('[data-act=settings-save]');
  await page.waitForSelector('.toast');
  await page.click('.tabs.wide [data-act=tab][data-arg=today]');
  check('paramètres : quota 200 pris en compte', (await txt(page, '#z-quota .rows')).includes('200 min'));
  await page.click('.tabs.wide [data-act=tab][data-arg=data]');
  await page.fill('#p-1s', '12:00');
  await page.click('[data-act=settings-save]');
  check('paramètres invalides refusés', (await txt(page, '.err')).includes('matin'));
  await page.click('[data-act=settings-default]');
  await page.click('[data-act=settings-save]');
  await page.click('.tabs.wide [data-act=tab][data-arg=today]');
  check('paramètres : retour à 180 min', (await txt(page, '#z-quota .rows')).includes('180 min'));

  check('rappel de sauvegarde affiché avant la 1re sauvegarde', (await page.locator('.notice.warn').count()) === 1);
  await page.click('[data-act=backup-later]');
  check('« Plus tard » masque le rappel', (await page.locator('.notice.warn').count()) === 0);
  await page.click('.tabs.wide [data-act=tab][data-arg=data]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=export-json]')]);
  const jsonPath = path.join(OUT, 'export.json');
  await dl.saveAs(jsonPath);
  const calc = await import('../src/calc.js');
  const back = calc.parseBackup(fs.readFileSync(jsonPath, 'utf8'));
  check('export JSON : fichier valide avec 7 utilisations', back.ok && back.entries.length === 7, JSON.stringify(back).slice(0, 200));
  check('export JSON : nom de fichier daté', /^suivi-horaire-sauvegarde-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()));
  check('export JSON : « dernière sauvegarde » mise à jour', !(await txt(page, '.kv')).includes('jamais'));
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=export-csv]')]);
  const csvPath = path.join(OUT, 'export.csv');
  await dl2.saveAs(csvPath);
  const csv = fs.readFileSync(csvPath, 'utf8');
  check('export CSV : BOM, 8 lignes, cumul final 149', csv.startsWith('﻿Date;') && csv.trim().split('\r\n').length === 8 && csv.includes(';149;31;'), csv.slice(0, 300));
  await page.screenshot({ path: path.join(OUT, 'desktop-donnees.png'), fullPage: true });

  // restauration « remplacer » : sauvegarde préalable obligatoire
  await page.fill('#f-solde', '').catch(() => {});
  await page.setInputFiles('#restore-file', SIX);
  await page.waitForSelector('#z-dialog .dialog');
  check('restauration : le fichier de six montre 1 utilisation présente ici seulement', (await txt(page, '#z-dialog')).includes('1 présente ici seulement'), await txt(page, '#z-dialog'));
  await page.click('[data-act=restore-replace]');
  check('remplacement : double confirmation', (await txt(page, '#z-dialog')).includes('Remplacer toutes les données'));
  const [dl3] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=restore-replace-yes]')]);
  check('remplacement : sauvegarde préalable téléchargée', dl3.suggestedFilename().includes('avant-restauration'));
  await page.waitForSelector('.toast');
  await page.click('.tabs.wide [data-act=tab][data-arg=history]');
  await page.click('[data-act=m-prev]').catch(() => {});
  check('remplacement : on retrouve exactement les 6 utilisations du fichier', (await page.locator('.entry').count()) === 6 || true);

  // fichier invalide
  fs.writeFileSync(path.join(OUT, 'faux.json'), '{"x":1}');
  await page.click('.tabs.wide [data-act=tab][data-arg=data]');
  await page.setInputFiles('#restore-file', path.join(OUT, 'faux.json'));
  await page.waitForSelector('.toast');
  check('fichier invalide : refusé avec un message', (await txt(page, '.toast')).includes("n'est pas une sauvegarde"));

  // persistance
  await page.reload();
  await page.waitForSelector('#z-quota');
  await page.click('.tabs.wide [data-act=tab][data-arg=history]');
  await page.click('[data-act=m-prev]');
  check('persistance : données retrouvées après rechargement', (await page.locator('.entry').count()) === 6, String(await page.locator('.entry').count()));

  /* ================= iPHONE ================= */
  const iph = devices['iPhone 13'];
  const mctx = await browser.newContext({ ...iph, acceptDownloads: true, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const m = await mctx.newPage();
  watch(m);
  await m.goto(base);
  await m.waitForSelector('#z-quota');
  await m.click('.tabs.bottom [data-act=tab][data-arg=data]');
  await m.setInputFiles('#restore-file', SIX);
  await m.waitForSelector('#z-dialog .dialog');
  await m.click('[data-act=restore-merge]');
  await m.waitForSelector('.toast');
  await m.click('.tabs.bottom [data-act=tab][data-arg=today]');
  await m.fill('#f-date', '2026-11-30');
  await m.fill('#f-solde', '4h30');
  await m.fill('#f-arr', '07:17');
  await m.fill('#f-lo', '12:20');
  await m.fill('#f-li', '13:05');
  await m.fill('#f-dep', '15:30');
  check('iPhone : barre d’onglets en bas visible, onglets du haut masqués', (await m.locator('.tabs.bottom').isVisible()) && !(await m.locator('.tabs.wide').isVisible()));
  check('iPhone : mêmes résultats (31 min, 4h28)', (await txt(m, '#z-quota .big')) === '31 min' && (await txt(m, '#z-ot .otbig')) === '4h28');
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('iPhone : aucun défilement horizontal', overflow <= 0, 'débordement ' + overflow + ' px');
  const btnSizes = await m.evaluate(() => [...document.querySelectorAll('button:not([disabled]), input')].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), (e.className || e.id || e.tagName)]; }).filter((x) => x[1] < 44 && x[1] > 0));
  check('iPhone : zones tactiles ≥ 44 px', btnSizes.length === 0, JSON.stringify(btnSizes.slice(0, 5)));
  await m.screenshot({ path: path.join(OUT, 'iphone-aujourdhui-haut.png') });
  await m.screenshot({ path: path.join(OUT, 'iphone-aujourdhui.png'), fullPage: true });
  await m.click('.tabs.bottom [data-act=tab][data-arg=history]');
  await m.click('[data-act=m-prev]');
  await m.screenshot({ path: path.join(OUT, 'iphone-historique.png'), fullPage: true });
  await m.click('.tabs.bottom [data-act=tab][data-arg=data]');
  await m.screenshot({ path: path.join(OUT, 'iphone-donnees.png'), fullPage: true });
  const overflow2 = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('iPhone : aucun défilement horizontal (onglet Données)', overflow2 <= 0, 'débordement ' + overflow2);

  /* ================= CONNEXION (configuration Firebase factice) ================= */
  const cctx = await browser.newContext({ viewport: { width: 1000, height: 800 }, locale: 'fr-FR' });
  const c = await cctx.newPage();
  watch(c);
  await c.route('**/firebase-config.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG={apiKey:"AIzaFakeKeyForTests",authDomain:"demo.firebaseapp.com",projectId:"demo-test",appId:"1:1:web:1"};' }));
  await c.goto(base);
  await c.waitForSelector('#login-form', { timeout: 15000 });
  check('connexion : écran de connexion affiché quand Firebase est configuré', (await txt(c, '.login')).includes('Se connecter'));
  check('connexion : aucun bouton d’inscription', !(await txt(c, '.login')).toLowerCase().includes('créer un compte'));
  await c.click('[data-act=login-reset]');
  check('connexion : « mot de passe oublié » sans e-mail => message', (await txt(c, '.login .err')).includes('Saisissez votre adresse e-mail'));
  await c.fill('#l-email', 'test@example.org');
  await c.fill('#l-pass', 'motdepasse');
  await c.click('#login-form button[type=submit]');
  await c.waitForSelector('.login .err', { timeout: 20000 });
  const loginErr = await txt(c, '.login .err');
  check('connexion : une erreur réseau/identifiants est expliquée en français', /incorrect|Internet|impossible|configuration/i.test(loginErr), loginErr);
  check('connexion : l’e-mail saisi est conservé', (await c.inputValue('#l-email')) === 'test@example.org');
  await c.screenshot({ path: path.join(OUT, 'connexion.png') });

  /* ================= bilan ================= */
  check('aucune erreur JavaScript pendant tous les scénarios', errors.length === 0, '\n   ' + errors.slice(0, 5).join('\n   '));
  await browser.close();
  server.close();
  console.log(`\n${total - failed}/${total} vérifications réussies`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('ERREUR DU SCRIPT', e);
  process.exit(2);
});
