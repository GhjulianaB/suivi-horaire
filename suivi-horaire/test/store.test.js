import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, mergeSettings } from '../src/store.js';
import { LocalBackend } from '../src/backend-local.js';
import { FirestoreBackend } from '../src/backend-firestore.js';
import * as C from '../src/calc.js';
import { authErrorMessage } from '../src/errors.js';
import { FakeServer, FakeClient, memoryStorage } from './fake-firestore.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const hours = (id, date, over = {}) => ({ id, date, mode: 'hours', arrive: '08:00', lunchOut: '12:00', lunchIn: '13:00', depart: '16:00', quota: 0, delta: -30, soldeBefore: 270, soldeAfter: 240, ...over });
const manual = (id, date, quota) => ({ id, date, mode: 'manual', quota });

/* ---------- Store + stockage local ---------- */

async function localStore(storage = memoryStorage(), now = () => 1000) {
  const s = new Store(new LocalBackend(storage), { now });
  await s.start();
  return { s, storage };
}

test('local : démarrage vide, prêt, statut local, paramètres par défaut', async () => {
  const { s } = await localStore();
  assert.equal(s.state.ready, true);
  assert.equal(s.state.status, 'local');
  assert.deepEqual(s.state.entries, []);
  assert.equal(s.state.settings.quotaMax, 180);
});

test('local : enregistrer, modifier, supprimer, annuler la suppression', async () => {
  const { s } = await localStore(undefined, (() => { let t = 1000; return () => ++t; })());
  const e1 = await s.saveEntry(manual('a', '2026-03-02', 10));
  assert.equal(e1.createdAt, 1001);
  assert.equal(s.state.entries.length, 1);
  const e2 = await s.saveEntry({ ...e1, quota: 25 });
  assert.equal(e2.createdAt, e1.createdAt, 'la date de création est conservée');
  assert.ok(e2.updatedAt > e1.updatedAt);
  assert.equal(s.state.entries[0].quota, 25);
  const removed = await s.deleteEntry('a');
  assert.equal(removed.quota, 25);
  assert.equal(s.state.entries.length, 0);
  await s.restoreEntry(removed);
  assert.equal(s.state.entries.length, 1);
  assert.equal(s.state.entries[0].quota, 25);
  assert.equal(await s.deleteEntry('inconnu'), null);
});

test('local : une utilisation invalide est refusée et rien n’est écrit', async () => {
  const { s } = await localStore();
  await assert.rejects(() => s.saveEntry({ id: 'x', date: '2026-02-30', mode: 'manual', quota: 5 }), /invalide/);
  await assert.rejects(() => s.saveEntry({ id: 'x', date: '2026-02-20', mode: 'manual', quota: -5 }), /invalide/);
  assert.equal(s.state.entries.length, 0);
});

test('local : les données survivent à un redémarrage', async () => {
  const storage = memoryStorage();
  const a = await localStore(storage);
  await a.s.saveEntry(manual('a', '2026-03-02', 10));
  await a.s.saveSettings({ quotaMax: 200 });
  const b = await localStore(storage);
  assert.equal(b.s.state.entries.length, 1);
  assert.equal(b.s.state.settings.quotaMax, 200);
});

test('local : paramètres invalides refusés', async () => {
  const { s } = await localStore();
  await assert.rejects(() => s.saveSettings({ quotaMax: -1 }), /quota/);
  await assert.rejects(() => s.saveSettings({ r1: ['11:00', '10:00'] }), /matin/);
  assert.equal(s.state.settings.quotaMax, 180);
  await s.saveSettings({ quotaMax: 240, daily: '07:45' });
  assert.equal(s.state.settings.quotaMax, 240);
  assert.equal(s.state.settings.daily, '07:45');
});

test('local : données illisibles signalées sans planter', async () => {
  const storage = memoryStorage();
  storage.setItem('suivi-horaire:local:v1', '{pas du json');
  const s = new Store(new LocalBackend(storage));
  await s.start();
  assert.ok(s.state.error);
  assert.equal(s.state.entries.length, 0);
});

test('local : stockage plein => erreur claire', async () => {
  const storage = memoryStorage();
  const { s } = await localStore(storage);
  storage.setItem = () => {
    throw new Error('quota');
  };
  await assert.rejects(() => s.saveEntry(manual('a', '2026-03-02', 1)), /Impossible d'enregistrer/);
});

test('mergeSettings : valeurs invalides ignorées', () => {
  const m = mergeSettings({ quotaMax: 'x', r1: ['a', 'b'], daily: 'zz', lastExportAt: -4 });
  assert.equal(m.quotaMax, 180);
  assert.deepEqual(m.r1, ['09:15', '11:15']);
  assert.equal(m.daily, '07:30');
  assert.equal(m.lastExportAt, null);
  assert.equal(mergeSettings({ quotaMax: 210, lastExportAt: 99 }).lastExportAt, 99);
});

test('restauration : fusion et remplacement', async () => {
  const { s } = await localStore(undefined, () => 5000);
  await s.saveEntry(manual('a', '2026-03-02', 10));
  await s.saveEntry(manual('b', '2026-03-09', 20));
  const parsed = C.parseBackup(
    JSON.stringify(C.buildBackup([{ ...manual('b', '2026-03-09', 25), updatedAt: 9999 }, manual('c', '2026-03-20', 30)], { quotaMax: 200, r1: ['09:00', '10:00'], r2: ['14:00', '15:00'], daily: '07:00' })),
  );
  const m = await s.applyBackup(parsed, 'merge');
  assert.equal(m.written, 2);
  assert.deepEqual(C.sortEntries(s.state.entries).map((e) => [e.id, e.quota]), [['a', 10], ['b', 25], ['c', 30]]);
  assert.equal(s.state.settings.quotaMax, 180, 'la fusion ne touche pas aux paramètres');
  const r = await s.applyBackup(parsed, 'replace');
  assert.equal(r.deleted, 1);
  assert.deepEqual(C.sortEntries(s.state.entries).map((e) => e.id), ['b', 'c']);
  assert.equal(s.state.settings.quotaMax, 200);
});

test('marquer une sauvegarde comme faite', async () => {
  const { s } = await localStore(undefined, () => 4242);
  await s.markExported();
  assert.equal(s.state.settings.lastExportAt, 4242);
});

test('les utilisations corrompues venant du stockage sont écartées et comptées', async () => {
  const storage = memoryStorage();
  storage.setItem('suivi-horaire:local:v1', JSON.stringify({ entries: { a: manual('a', '2026-03-02', 10), z: { id: 'z', date: 'n/a', quota: 1 } }, settings: null }));
  const { s } = await localStore(storage);
  assert.equal(s.state.entries.length, 1);
  assert.equal(s.state.rejected, 1);
});

/* ---------- Store + Firestore (faux) ---------- */

async function device(server, uid = 'u1', storage = memoryStorage()) {
  const client = new FakeClient(server, uid);
  const backend = new FirestoreBackend({}, client.fs, uid, storage, () => client.connected);
  const store = new Store(backend, { now: () => 7000 });
  const started = store.start();
  await tick();
  return { client, backend, store, storage, started };
}

test('firestore : une utilisation saisie sur un appareil apparaît sur l’autre', async () => {
  const server = new FakeServer();
  const acer = await device(server);
  const iphone = await device(server);
  acer.client.connect();
  iphone.client.connect();
  await Promise.all([acer.started, iphone.started]);
  await acer.store.saveEntry(manual('a', '2026-03-02', 10));
  await tick();
  assert.equal(server.docs.get('users/u1/entries/a').quota, 10);
  assert.equal(iphone.store.state.entries.length, 1);
  assert.equal(iphone.store.state.status, 'synced');
  await iphone.store.deleteEntry('a');
  await tick();
  assert.equal(acer.store.state.entries.length, 0);
});

test('firestore : hors ligne, la saisie est visible tout de suite puis envoyée au retour du réseau', async () => {
  const server = new FakeServer();
  const d = await device(server);
  d.client.connect();
  await d.started;
  d.client.disconnect();
  await tick();
  assert.equal(d.store.state.status, 'offline');
  await d.store.saveEntry(manual('a', '2026-03-02', 10));
  assert.equal(d.store.state.entries.length, 1, 'visible immédiatement');
  assert.equal(d.store.state.status, 'pending');
  assert.equal(server.docs.size, 0, 'pas encore chez le serveur');
  d.client.connect();
  await tick();
  assert.equal(server.docs.size, 1);
  assert.equal(d.store.state.status, 'synced');
});

test('firestore : règles de sécurité refusées => message clair, pas de plantage', async () => {
  const server = new FakeServer();
  server.allow = () => false;
  const d = await device(server);
  d.client.connect();
  await d.started;
  await d.store.saveEntry(manual('a', '2026-03-02', 10));
  await tick();
  assert.match(d.store.state.error.message, /règles de sécurité/);
  assert.equal(d.store.state.entries.length, 0, 'la modification refusée disparaît de l’affichage');
});

test('firestore : seules les données de l’utilisateur sont lues et écrites (chemin users/{uid})', async () => {
  const server = new FakeServer();
  server.docs.set('users/autre/entries/x', manual('x', '2026-03-02', 99));
  const d = await device(server, 'u1');
  d.client.connect();
  await d.started;
  assert.equal(d.store.state.entries.length, 0);
  await d.store.saveEntry(manual('a', '2026-03-02', 10));
  await tick();
  assert.ok(server.docs.has('users/u1/entries/a'));
  assert.ok(!server.docs.has('users/autre/entries/a'));
});

test('firestore : paramètres synchronisés (document meta/settings)', async () => {
  const server = new FakeServer();
  const a = await device(server);
  const b = await device(server);
  a.client.connect();
  b.client.connect();
  await a.store.saveSettings({ quotaMax: 240 });
  await tick();
  assert.equal(server.docs.get('users/u1/meta/settings').quotaMax, 240);
  assert.equal(b.store.state.settings.quotaMax, 240);
});

test('firestore : copie de secours locale affichée au démarrage hors ligne', async () => {
  const server = new FakeServer();
  const storage = memoryStorage();
  const a = await device(server, 'u1', storage);
  a.client.connect();
  await a.started;
  await a.store.saveEntry(manual('a', '2026-03-02', 10));
  await tick();
  a.backend.stop();
  // redémarrage hors ligne
  const client = new FakeClient(server, 'u1');
  const backend = new FirestoreBackend({}, client.fs, 'u1', storage, () => false);
  const store = new Store(backend);
  const p = store.start();
  assert.equal(store.state.entries.length, 1, 'données déjà visibles avant toute réponse du serveur');
  assert.equal(store.state.status, 'offline');
  await tick();
  await p;
});

test('firestore : une grosse restauration est découpée en lots', async () => {
  const server = new FakeServer();
  const d = await device(server);
  d.client.connect();
  await d.started;
  let batches = 0;
  const orig = d.client.fs.writeBatch;
  d.client.fs.writeBatch = (db) => {
    batches++;
    return orig(db);
  };
  const entries = Array.from({ length: 950 }, (_, i) => ({ ...manual('e' + i, '2026-03-02', 1), createdAt: 1, updatedAt: 1 }));
  await d.backend.saveEntries(entries);
  await tick();
  assert.equal(batches, 3);
  assert.equal(server.docs.size, 950);
});

test('firestore : mêmes utilisations sur deux appareils = pas de doublon (identifiants stables)', async () => {
  const server = new FakeServer();
  const a = await device(server);
  const b = await device(server);
  a.client.connect();
  b.client.connect();
  await a.store.saveEntry(manual('papier-1', '2026-03-02', 10));
  await b.store.saveEntry(manual('papier-1', '2026-03-02', 10));
  await tick();
  assert.equal(server.docs.size, 1);
  assert.equal(a.store.state.entries.length, 1);
});

test('messages de connexion en français', () => {
  assert.match(authErrorMessage({ code: 'auth/invalid-credential' }), /incorrect/);
  assert.match(authErrorMessage({ code: 'auth/network-request-failed' }), /Internet/);
  assert.match(authErrorMessage({ code: 'auth/too-many-requests' }), /tentatives/);
  assert.match(authErrorMessage({ code: 'auth/inconnu' }), /auth\/inconnu/);
  assert.match(authErrorMessage(null), /impossible/);
});
