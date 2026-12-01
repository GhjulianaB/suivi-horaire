import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/calc.js';

const P = C.paramsFrom(C.DEFAULT_SETTINGS);
const day = (arrive, lunchOut, lunchIn, depart) => C.computeDay({ arrive, lunchOut, lunchIn, depart }, P);

test('paramètres par défaut : 180 min, plages 9h15-11h15 / 13h45-15h45, 7h30', () => {
  assert.equal(P.max, 180);
  assert.deepEqual(P.r1, [555, 675]);
  assert.deepEqual(P.r2, [825, 945]);
  assert.equal(P.daily, 450);
});

test('journée sans aucune minute de plage fixe décomptée', () => {
  const d = day('08:00', '12:00', '13:00', '16:30');
  assert.equal(d.valid, true);
  assert.equal(d.quota, 0);
  assert.equal(d.worked, 450);
  assert.equal(d.delta, 0);
});

test('arrivée à 9h30 : 15 minutes', () => {
  assert.equal(day('09:30', '12:00', '13:00', '17:00').quota, 15);
});

test('départ à 15h32 : 13 minutes', () => {
  assert.equal(day('08:00', '12:00', '13:00', '15:32').quota, 13);
});

test('pause qui empiète sur les deux plages : 15 + 25 minutes', () => {
  assert.equal(day('08:00', '11:00', '14:10', '17:00').quota, 40);
});

test('les minutes se cumulent : arrivée tardive, pause et départ anticipé', () => {
  // matin : 9h15-9h45 (30) + 11h00-11h15 (15) ; après-midi : 13h45-14h00 (15) + 15h30-15h45 (15)
  assert.equal(day('09:45', '11:00', '14:00', '15:30').quota, 75);
});

test("arrivée après la fin de la plage du matin : toute la plage est décomptée", () => {
  assert.equal(day('11:30', '12:00', '13:00', '17:00').quota, 120);
});

test("départ après la fin de la plage de l'après-midi : rien n'est décompté", () => {
  assert.equal(day('08:00', '12:00', '13:00', '18:00').quota, 0);
});

test('écart des heures supplémentaires : moins, plus, exactement', () => {
  assert.equal(day('08:00', '12:00', '13:00', '16:15').delta, -15);
  assert.equal(day('08:00', '12:00', '13:00', '17:10').delta, 40);
  assert.equal(day('08:00', '12:00', '13:00', '16:30').delta, 0);
});

test('les deux compteurs sont indépendants', () => {
  const a = day('08:00', '12:00', '13:00', '16:30');
  const b = day('09:30', '12:00', '13:00', '16:15'); // 15 min de quota ; 2h30 + 3h15 = 5h45 : -1h45
  assert.equal(a.quota, 0);
  assert.equal(b.quota, 15);
  assert.equal(b.delta, -105);
});

test("ordres d'horaires invalides", () => {
  assert.match(day('12:30', '12:00', '13:00', '16:00').error, /départ déjeuner/);
  assert.match(day('08:00', '12:00', '11:00', '16:00').error, /retour/);
  assert.match(day('08:00', '12:00', '13:00', '12:30').error, /départ du soir/);
  assert.equal(day('08:00', '12:00', '13:00', '').valid, false);
  assert.equal(day('08:00', '12:00', '13:00', '').error, null);
});

test('retour égal au départ déjeuner : accepté (pas de pause)', () => {
  assert.equal(day('08:00', '12:00', '12:00', '15:30').valid, true);
});

test('repères de départ', () => {
  const t = { arrive: '08:00', lunchOut: '12:00', lunchIn: '13:00' };
  const l = C.limits(t, P, 30);
  assert.equal(l.quota.ok, true);
  assert.equal(C.toTime(l.quota.t), '15:15'); // 15h45 - 30 min
  assert.equal(C.toTime(l.overtime.t), '16:30'); // 13h00 + (7h30 - 4h00)
  assert.equal(C.limits(t, P, 500).quota.any, true);
});

test('repère de quota impossible : même en partant tard, le quota est dépassé', () => {
  const l = C.limits({ arrive: '11:30', lunchOut: '12:00', lunchIn: '13:00' }, P, 100);
  assert.equal(l.quota.ok, false);
  assert.equal(l.quota.over, 20);
});

test("repère d'heures sup. : objectif déjà atteint le matin", () => {
  const l = C.limits({ arrive: '05:00', lunchOut: '13:00', lunchIn: '13:30' }, P, 180);
  assert.equal(l.overtime.now, true);
});

test('repères : pas de calcul tant que les trois premières heures sont incomplètes ou incohérentes', () => {
  assert.equal(C.limits({ arrive: '08:00', lunchOut: '', lunchIn: '13:00' }, P, 50), null);
  assert.equal(C.limits({ arrive: '13:00', lunchOut: '12:00', lunchIn: '13:30' }, P, 50), null);
});

test('le départ au repère respecte bien ce qu’il promet', () => {
  const t = { arrive: '07:40', lunchOut: '12:05', lunchIn: '13:20' };
  const rem = 37;
  const l = C.limits(t, P, rem);
  const at = (d) => C.computeDay({ ...t, depart: C.toTime(d) }, P);
  assert.ok(at(l.quota.t).quota <= rem);
  assert.ok(at(l.quota.t - 1).quota > rem);
  assert.equal(at(l.overtime.t).delta, 0);
  assert.equal(at(l.overtime.t - 1).delta, -1);
});

test('périodes décomptées pour la frise', () => {
  const d = day('09:30', '11:00', '14:10', '15:30');
  const g = C.quotaGaps(d, P);
  assert.deepEqual(g.map((x) => x[1] - x[0]), [15, 15, 25, 15]);
  assert.equal(g.reduce((t, x) => t + (x[1] - x[0]), 0), d.quota);
});

test('formats', () => {
  assert.equal(C.hm(303), '5h03');
  assert.equal(C.hm(60), '1h00');
  assert.equal(C.bal(268), '4h28');
  assert.equal(C.bal(-1), '−0h01');
  assert.equal(C.dur(45), '45 min');
  assert.equal(C.dur(75), '1h15');
  assert.equal(C.sgn(-2), '−2 min');
  assert.equal(C.sgn(65), '+1h05');
  assert.equal(C.sgn(0), '0 min');
  assert.equal(C.qf(10), '10 min');
  assert.equal(C.qf(74), '74 min (1h14)');
  assert.equal(C.toTime(555), '09:15');
});

test('saisie du solde', () => {
  assert.equal(C.parseBalance('4h30').val, 270);
  assert.equal(C.parseBalance('4:30').val, 270);
  assert.equal(C.parseBalance(' 4 h 30 ').val, 270);
  assert.equal(C.parseBalance('4h').val, 240);
  assert.equal(C.parseBalance('-1h15').val, -75);
  assert.equal(C.parseBalance('−0h45').val, -45);
  assert.equal(C.parseBalance('0h00').val, 0);
  assert.equal(C.parseBalance('').empty, true);
  assert.equal(C.parseBalance('abc').bad, true);
  assert.equal(C.parseBalance('4h75').bad, true);
  assert.equal(C.parseBalance('4,5').bad, true);
});

test('paramètres : validation et repli sur les valeurs par défaut', () => {
  assert.equal(C.validateSettings({ quotaMax: 180, r1: ['09:15', '11:15'], r2: ['13:45', '15:45'], daily: '07:30' }), null);
  assert.match(C.validateSettings({ quotaMax: 0, r1: ['09:15', '11:15'], r2: ['13:45', '15:45'], daily: '07:30' }), /quota/);
  assert.match(C.validateSettings({ quotaMax: 180, r1: ['11:15', '09:15'], r2: ['13:45', '15:45'], daily: '07:30' }), /matin/);
  assert.match(C.validateSettings({ quotaMax: 180, r1: ['09:15', '14:00'], r2: ['13:45', '15:45'], daily: '07:30' }), /commencer après/);
  const bad = C.paramsFrom({ quotaMax: -5, r1: ['x', 'y'], r2: ['13:45', '15:45'], daily: '' });
  assert.equal(bad.max, 180);
  assert.deepEqual(bad.r1, [555, 675]);
});

test('un quota et des plages personnalisés sont pris en compte', () => {
  const Q = C.paramsFrom({ quotaMax: 120, r1: ['09:00', '10:00'], r2: ['14:00', '15:00'], daily: '08:00' });
  const d = C.computeDay({ arrive: '09:30', lunchOut: '12:00', lunchIn: '13:00', depart: '14:30' }, Q);
  assert.equal(d.quota, 30 + 30); // 9h00-9h30 et 14h30-15h00
  assert.equal(d.delta, 150 + 90 - 480);
});

const mk = (date, quota, extra = {}) => ({ id: 'e' + date + quota, date, mode: 'manual', quota, createdAt: 1, updatedAt: 1, ...extra });

test('résumé du mois : cumuls, reste, et changement de mois automatique', () => {
  const list = [mk('2026-03-02', 10), mk('2026-03-09', 29), mk('2026-03-20', 35), mk('2026-04-01', 12)];
  const m = C.monthSummary(list, '2026-03', P);
  assert.deepEqual(m.rows.map((r) => r.cumul), [10, 39, 74]);
  assert.equal(m.used, 74);
  assert.equal(m.remaining, 106);
  assert.equal(m.count, 3);
  const a = C.monthSummary(list, '2026-04', P);
  assert.equal(a.used, 12);
  assert.equal(a.remaining, 168);
  assert.equal(C.monthSummary(list, '2026-05', P).remaining, 180);
});

test('résumé du mois : une utilisation peut être exclue (simulation de modification)', () => {
  const list = [mk('2026-03-02', 10), mk('2026-03-09', 29)];
  assert.equal(C.monthSummary(list, '2026-03', P, list[1].id).used, 10);
});

test('résumé du mois : dépassement du quota => reste négatif', () => {
  const list = [mk('2026-03-02', 100), mk('2026-03-09', 100)];
  assert.equal(C.monthSummary(list, '2026-03', P).remaining, -20);
});

test('dates et mois', () => {
  assert.equal(C.todayStr(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(C.monthShift('2026-12', 1), '2027-01');
  assert.equal(C.monthShift('2026-01', -1), '2025-12');
  assert.equal(C.monthLabel('2026-03'), 'mars 2026');
  assert.equal(C.dateLong('2026-03-02'), 'lundi 2 mars');
  assert.equal(C.dateShort('2026-03-02'), 'lun. 02/03');
  assert.equal(C.isDate('2026-02-30'), false);
  assert.equal(C.isDate('2026-02-28'), true);
  assert.equal(C.isDate('28/02/2026'), false);
});

test('validation des utilisations', () => {
  assert.ok(C.normalizeEntry(mk('2026-03-02', 10)));
  assert.equal(C.normalizeEntry({ ...mk('2026-03-02', 10), quota: -1 }), null);
  assert.equal(C.normalizeEntry({ ...mk('2026-03-02', 10), quota: 1.5 }), null);
  assert.equal(C.normalizeEntry({ ...mk('2026-03-02', 10), date: '2026-13-01' }), null);
  assert.equal(C.normalizeEntry({ ...mk('2026-03-02', 10), id: '../x' }), null);
  assert.equal(C.normalizeEntry(null), null);
  const h = { id: 'h1', date: '2026-03-02', mode: 'hours', arrive: '08:00', lunchOut: '12:00', lunchIn: '13:00', depart: '16:30', quota: 0, delta: 0, soldeBefore: 100, soldeAfter: 100 };
  assert.ok(C.normalizeEntry(h));
  assert.equal(C.normalizeEntry({ ...h, arrive: '25:00' }), null);
  assert.equal(C.normalizeEntry({ ...h, depart: undefined }), null);
});

test('sauvegarde : aller-retour exact', () => {
  const hours = { id: 'h1', date: '2026-03-03', mode: 'hours', arrive: '08:00', lunchOut: '12:00', lunchIn: '13:00', depart: '16:00', quota: 0, delta: -30, soldeBefore: 270, soldeAfter: 240, createdAt: 5, updatedAt: 6 };
  const list = [mk('2026-03-02', 10), hours];
  const text = JSON.stringify(C.buildBackup(list, { ...C.DEFAULT_SETTINGS }, 0));
  const r = C.parseBackup(text);
  assert.equal(r.ok, true);
  assert.equal(r.rejected, 0);
  assert.deepEqual(C.sortEntries(r.entries), C.sortEntries(list.map((e) => C.normalizeEntry(e))));
  assert.equal(r.settings.quotaMax, 180);
});

test('sauvegarde : fichiers invalides refusés sans planter', () => {
  assert.equal(C.parseBackup('pas du json').ok, false);
  assert.equal(C.parseBackup('{}').ok, false);
  assert.equal(C.parseBackup('{"format":"autre","entries":[]}').ok, false);
  assert.equal(C.parseBackup('{"format":"suivi-horaire-sauvegarde","version":9,"entries":[]}').ok, false);
  const r = C.parseBackup(JSON.stringify({ format: 'suivi-horaire-sauvegarde', version: 1, entries: [mk('2026-03-02', 10), { nimporte: 'quoi' }, mk('2026-03-02', 10)] }));
  assert.equal(r.ok, true);
  assert.equal(r.entries.length, 1);
  assert.equal(r.rejected, 2);
});

test('sauvegarde : comparaison et fusion', () => {
  const a = { ...mk('2026-03-02', 10), id: 'a', updatedAt: 10 };
  const b = { ...mk('2026-03-09', 20), id: 'b', updatedAt: 10 };
  const c = { ...mk('2026-03-20', 30), id: 'c', updatedAt: 10 };
  const current = [a, b];
  const incoming = [a, { ...b, quota: 25, updatedAt: 20 }, c];
  assert.deepEqual(C.diffBackup(current, incoming), { added: 1, changed: 1, identical: 1, onlyHere: 0 });
  assert.deepEqual(C.mergeBackup(current, incoming).map((e) => e.id).sort(), ['b', 'c']);
  // une version plus ancienne dans le fichier n'écrase pas la version actuelle
  assert.deepEqual(C.mergeBackup(current, [{ ...b, quota: 99, updatedAt: 5 }]), []);
  assert.equal(C.diffBackup([a, b, c], [a]).onlyHere, 2);
});

test('export CSV : BOM, séparateur point-virgule, cumuls', () => {
  const csv = C.buildCsv([mk('2026-03-02', 10), mk('2026-03-09', 29)], P);
  assert.ok(csv.startsWith('﻿Date;'));
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^2026-03-02;Saisie manuelle;;;;;10;10;170;;;$/);
  assert.match(lines[2], /^2026-03-09;Saisie manuelle;;;;;29;39;141;;;$/);
});

test("dernier solde enregistré (indicatif)", () => {
  assert.equal(C.lastRecordedBalance([mk('2026-03-02', 10)]), null);
  const h = (date, after) => ({ id: 'h' + date, date, mode: 'hours', arrive: '08:00', lunchOut: '12:00', lunchIn: '13:00', depart: '16:00', quota: 0, delta: 0, soldeBefore: after, soldeAfter: after });
  assert.deepEqual(C.lastRecordedBalance([h('2026-03-02', 100), h('2026-03-09', 200)]), { value: 200, date: '2026-03-09' });
});

test('identifiants aléatoires valides et uniques', () => {
  const ids = new Set();
  for (let i = 0; i < 500; i++) {
    const id = C.newId();
    assert.match(id, /^[A-Za-z0-9_-]{1,64}$/);
    ids.add(id);
  }
  assert.equal(ids.size, 500);
});

test('rappel de sauvegarde', () => {
  const day = 86400000;
  const t0 = new Date(2026, 2, 10, 12).getTime();
  const e = (u) => ({ ...mk('2026-03-02', 10), updatedAt: u });
  assert.equal(C.needsBackup([], {}, t0), false, 'rien à sauvegarder');
  assert.equal(C.needsBackup([e(t0)], { lastExportAt: null }, t0), true, 'jamais sauvegardé');
  assert.equal(C.needsBackup([e(t0 - 5 * day)], { lastExportAt: t0 - 2 * day }, t0 + 3 * day), false, 'sauvegarde récente et à jour');
  assert.equal(C.needsBackup([e(t0)], { lastExportAt: t0 - 1000 }, t0 + 5 * day), false, 'modifié mais même mois et moins de 30 jours');
  assert.equal(C.needsBackup([e(t0)], { lastExportAt: t0 - 1000 }, t0 + 25 * day), true, 'modifié et nouveau mois');
  assert.equal(C.needsBackup([e(t0 - 90 * day)], { lastExportAt: t0 - 60 * day }, t0), false, 'ancien mais rien de modifié depuis');
  assert.equal(C.daysSince(t0 - 3 * day, t0), 3);
});
