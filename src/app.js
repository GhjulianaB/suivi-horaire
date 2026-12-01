// Contrôleur : relie l'état (Store), la connexion Firebase et les vues.

import * as C from './calc.js';
import { Store } from './store.js';
import { LocalBackend } from './backend-local.js';
import { FirestoreBackend } from './backend-firestore.js';
import { isConfigured, createFirebase } from './firebase.js';
import { authErrorMessage } from './errors.js';
import * as V from './views.js';

const VERSION = typeof __VERSION__ !== 'undefined' ? __VERSION__ : 'dev';
const DRAFT_KEY = 'suivi-horaire:draft:v1';

/* ---------- stockage du navigateur, sans jamais planter ---------- */

const safeStorage = {
  getItem: (k) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k, v) => {
    window.localStorage.setItem(k, v); // peut lever : les appelants gèrent l'erreur
  },
  removeItem: (k) => {
    try {
      window.localStorage.removeItem(k);
    } catch {
      /* rien */
    }
  },
};

/* ---------- état de l'interface ---------- */

const $ = (id) => document.getElementById(id);
const blankDraft = () => ({ date: C.todayStr(), solde: '', arrive: '', lunchOut: '', lunchIn: '', depart: '' });

/**
 * Brouillon du jour : conservé seulement le jour même (l'iPhone peut fermer l'application en tâche
 * de fond). Un brouillon d'un autre jour est abandonné : le solde repart toujours d'un champ vide.
 */
function loadDraft() {
  try {
    const raw = safeStorage.getItem(DRAFT_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && d.savedOn === C.todayStr() && d.draft) {
        const b = blankDraft();
        for (const k of Object.keys(b)) if (typeof d.draft[k] === 'string') b[k] = d.draft[k];
        return b;
      }
    }
  } catch {
    /* brouillon illisible : on repart de zéro */
  }
  return blankDraft();
}

const ui = {
  tab: 'today',
  hMonth: C.monthKey(C.todayStr()),
  draft: loadDraft(),
  editingId: null,
  confirm: null,
  delId: null,
  manualId: null,
  manualVal: '',
  restore: null,
  dialog: null,
  signoutBusy: false,
  signoutError: '',
  toast: null,
  dismissedBackup: false,
  sform: null,
  sformError: '',
  login: { email: '', error: '', info: '', busy: false },
};

let view = 'loading'; // loading | login | app
let mode = 'local'; // local | cloud
let store = null;
let backend = null;
let fb = null;
let user = null;
let toastTimer = null;

function saveDraft() {
  if (ui.editingId) return;
  try {
    safeStorage.setItem(DRAFT_KEY, JSON.stringify({ savedOn: C.todayStr(), draft: ui.draft }));
  } catch {
    /* sans importance */
  }
}
const clearDraft = () => safeStorage.removeItem(DRAFT_KEY);

const sformFrom = (s) => ({ quotaMax: String(s.quotaMax), r1s: s.r1[0], r1e: s.r1[1], r2s: s.r2[0], r2e: s.r2[1], daily: s.daily });

/* ---------- rendu ---------- */

const model = () => V.todayModel(store.state, ui.draft, ui.editingId);
const editedEntry = () => (ui.editingId ? store.state.entries.find((e) => e.id === ui.editingId) || null : null);

function noticeCtx() {
  const st = store.state;
  return {
    backupDue: C.needsBackup(st.entries, st.settings),
    lastExportAt: st.settings.lastExportAt,
    error: st.error,
    mode,
    dismissedBackup: ui.dismissedBackup,
  };
}

function renderView(loadingText) {
  const el = $('app');
  if (view === 'loading') el.innerHTML = V.loadingHtml(loadingText);
  else if (view === 'login') el.innerHTML = V.loginHtml(ui.login);
  else renderApp();
  renderDialog();
  renderToast();
}

function renderApp() {
  const st = store.state;
  let content;
  if (!st.ready) content = '<div class="small" role="status">Chargement…</div>';
  else if (ui.tab === 'today') {
    const m = model();
    content = V.todayHtml(m, ui.draft, ui.editingId, ui.confirm, editedEntry(), noticeCtx(), C.lastRecordedBalance(st.entries));
  } else if (ui.tab === 'history') content = V.historyHtml(st, ui.hMonth, ui);
  else {
    if (!ui.sform) ui.sform = sformFrom(st.settings);
    content = V.dataHtml(st, ui, { email: user && user.email, mode, version: VERSION });
  }
  $('app').innerHTML = V.shellHtml({ tab: ui.tab, monthText: C.monthLabel(C.monthKey(C.todayStr())), status: st.status, content });
}

const setHtml = (id, html) => {
  const el = $(id);
  if (el) el.innerHTML = html;
};

/** Met à jour l'écran du jour sans toucher aux champs de saisie (le curseur reste en place). */
function refreshToday() {
  if (view !== 'app' || ui.tab !== 'today') return;
  const m = model();
  setHtml('z-quota', V.quotaCard(m));
  setHtml('z-ot', V.overtimeCard(m));
  setHtml('z-frise', V.friseCard(m, ui.draft));
  setHtml('z-formdyn', V.formDynamic(m, ui.draft, ui.editingId, ui.confirm, editedEntry()));
  setHtml('z-formtop', V.formTop(ui.editingId, editedEntry()));
  setHtml('z-notices', V.notices(noticeCtx()));
  const h1 = document.querySelector('.h1');
  if (h1) h1.textContent = C.dateLong(m.date);
}

function syncInputs() {
  document.querySelectorAll('[data-bind]').forEach((el) => {
    const k = el.dataset.bind;
    if (k in ui.draft && el.value !== ui.draft[k]) el.value = ui.draft[k];
  });
}

function renderDialog() {
  let html = '';
  if (ui.restore) html = V.restoreDialog(ui.restore);
  else if (ui.dialog === 'signout') html = V.signOutDialog(ui.signoutBusy, ui.signoutError);
  setHtml('z-dialog', html);
  if (html) {
    const b = document.querySelector('#z-dialog .btn');
    if (b) b.focus();
  }
}

function renderToast() {
  setHtml('z-toast', V.toastHtml(ui.toast));
}

function showToast(msg, kind = '', ms = 6000) {
  ui.toast = { msg, kind };
  renderToast();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    ui.toast = null;
    renderToast();
  }, kind === 'undo' ? 9000 : ms);
}

function onStore(st) {
  const badge = $('z-sync');
  if (badge) badge.innerHTML = V.syncBadge(st.status);
  if (view !== 'app') return;
  if (ui.editingId && !st.entries.some((e) => e.id === ui.editingId)) {
    // l'utilisation modifiée a été supprimée depuis un autre appareil
    ui.editingId = null;
    ui.confirm = null;
    showToast("L'utilisation que vous modifiiez a été supprimée sur un autre appareil.");
  }
  if (ui.tab === 'today') {
    if (!document.querySelector('#z-quota')) renderApp();
    else refreshToday();
    return;
  }
  const a = document.activeElement;
  if (a && a.matches && a.matches('#content input')) return; // ne pas interrompre une saisie
  renderApp();
}

/* ---------- fichiers (sauvegarde, export) ---------- */

const isTouchDevice = () => /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform));

/** Partage (feuille iOS « Enregistrer dans Fichiers ») sur mobile, téléchargement ailleurs. */
async function saveFile(name, mime, text) {
  const blob = new Blob([text], { type: mime });
  try {
    if (isTouchDevice() && typeof File === 'function' && navigator.canShare && navigator.share) {
      const file = new File([blob], name, { type: mime });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
        return true;
      }
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return false; // l'utilisatrice a fermé la feuille de partage
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  return true;
}

async function exportJson(prefix = 'suivi-horaire-sauvegarde') {
  const st = store.state;
  const text = JSON.stringify(C.buildBackup(st.entries, st.settings), null, 2);
  const ok = await saveFile(`${prefix}-${C.todayStr()}.json`, 'application/json', text);
  if (ok) await store.markExported();
  return ok;
}

/* ---------- actions ---------- */

const MOVE = { 'dep-minus': -5, 'dep-plus': 5 };

async function act(name, arg, id) {
  try {
    await actions(name, arg, id);
  } catch (err) {
    showToast(err && err.message ? err.message : 'Une erreur est survenue.');
  }
}

async function actions(name, arg, id) {
  switch (name) {
    case 'tab':
      ui.tab = arg;
      ui.delId = null;
      ui.manualId = null;
      ui.sformError = '';
      ui.sform = null;
      renderApp();
      window.scrollTo(0, 0);
      return;

    case 'dep-minus':
    case 'dep-plus': {
      const cur = C.toMin(ui.draft.depart);
      ui.draft.depart = C.toTime(Math.max(0, Math.min(1439, (cur == null ? 15 * 60 + 30 : cur) + MOVE[name])));
      ui.confirm = null;
      saveDraft();
      syncInputs();
      refreshToday();
      return;
    }
    case 'apply-q':
    case 'apply-o': {
      const lim = model().lim;
      const t = lim && (name === 'apply-q' ? (lim.quota.ok ? lim.quota.t : null) : lim.overtime.t);
      if (t == null) return;
      ui.draft.depart = C.toTime(t);
      ui.confirm = null;
      saveDraft();
      syncInputs();
      refreshToday();
      return;
    }
    case 'clear':
      ui.draft = blankDraft();
      ui.confirm = null;
      clearDraft();
      renderApp();
      return;
    case 'cancel-edit':
      ui.editingId = null;
      ui.confirm = null;
      ui.draft = blankDraft();
      renderApp();
      return;

    case 'submit': {
      const m = model();
      if (!m.canSubmit) return;
      const over = m.total > m.P.max;
      if (!ui.confirm && (over || m.dup)) {
        ui.confirm = { over, dup: !!m.dup };
        refreshToday();
        return;
      }
      await commit(m);
      return;
    }
    case 'confirm-ok':
      await commit(model());
      return;
    case 'confirm-cancel':
      ui.confirm = null;
      refreshToday();
      return;

    case 'backup-now':
      if (await exportJson()) showToast('Sauvegarde exportée. Gardez le fichier en lieu sûr.');
      refreshToday();
      return;
    case 'backup-later':
      ui.dismissedBackup = true;
      refreshToday();
      return;
    case 'error-close':
      store.clearError();
      return;

    /* historique */
    case 'm-prev':
    case 'm-next':
      ui.hMonth = C.monthShift(ui.hMonth, name === 'm-prev' ? -1 : 1);
      ui.manualId = null;
      ui.delId = null;
      renderApp();
      return;
    case 'h-edit': {
      const e = store.state.entries.find((x) => x.id === id);
      if (!e) return;
      if (e.mode === 'manual') {
        ui.manualId = e.id;
        ui.manualVal = String(e.quota);
        ui.delId = null;
        renderApp();
        const inp = $('m-edit');
        if (inp) inp.focus();
        return;
      }
      ui.editingId = e.id;
      ui.draft = { date: e.date, solde: e.soldeBefore != null ? C.bal(e.soldeBefore) : '', arrive: e.arrive, lunchOut: e.lunchOut, lunchIn: e.lunchIn, depart: e.depart };
      ui.confirm = null;
      ui.tab = 'today';
      renderApp();
      window.scrollTo(0, 0);
      return;
    }
    case 'h-del':
      ui.delId = id;
      ui.manualId = null;
      renderApp();
      return;
    case 'del-no':
      ui.delId = null;
      renderApp();
      return;
    case 'del-yes': {
      const removed = await store.deleteEntry(id);
      ui.delId = null;
      ui.lastDeleted = removed;
      renderApp();
      if (removed) showToast(`Utilisation du ${C.dm(removed.date)} supprimée.`, 'undo');
      return;
    }
    case 'toast-undo':
      if (ui.lastDeleted) {
        await store.restoreEntry(ui.lastDeleted);
        ui.lastDeleted = null;
        ui.toast = null;
        renderToast();
        renderApp();
      }
      return;
    case 'toast-hist':
      ui.tab = 'history';
      ui.hMonth = C.monthKey(ui.lastSavedDate || C.todayStr());
      ui.toast = null;
      renderToast();
      renderApp();
      return;
    case 'manual-cancel':
      ui.manualId = null;
      renderApp();
      return;
    case 'manual-save': {
      const e = store.state.entries.find((x) => x.id === id);
      if (!e) return;
      if (!/^\d{1,5}$/.test(ui.manualVal.trim())) {
        showToast('Saisissez un nombre entier de minutes.');
        return;
      }
      await store.saveEntry({ ...e, quota: Number(ui.manualVal.trim()) });
      ui.manualId = null;
      renderApp();
      showToast(`Utilisation du ${C.dm(e.date)} corrigée : ${Number(ui.manualVal.trim())} min.`);
      return;
    }

    /* données */
    case 'export-json':
      if (await exportJson()) showToast('Sauvegarde exportée. Gardez le fichier en lieu sûr.');
      renderApp();
      return;
    case 'export-csv': {
      const csv = C.buildCsv(store.state.entries, C.paramsFrom(store.state.settings));
      if (await saveFile(`suivi-horaire-historique-${C.todayStr()}.csv`, 'text/csv;charset=utf-8', csv)) showToast('Historique exporté (CSV).');
      return;
    }
    case 'restore-pick':
      $('restore-file').click();
      return;
    case 'restore-cancel':
      ui.restore = null;
      renderDialog();
      return;
    case 'restore-merge': {
      const r = await store.applyBackup(ui.restore.parsed, 'merge');
      ui.restore = null;
      renderDialog();
      renderApp();
      showToast(r.written ? `Restauration terminée : ${r.written} utilisation${r.written > 1 ? 's' : ''} ajoutée${r.written > 1 ? 's' : ''} ou mise${r.written > 1 ? 's' : ''} à jour.` : 'Rien à restaurer : vos données contiennent déjà tout le fichier.');
      return;
    }
    case 'restore-replace':
      ui.restore.step = 'replace';
      renderDialog();
      return;
    case 'restore-replace-yes': {
      const saved = await exportJson('suivi-horaire-avant-restauration');
      if (!saved) {
        showToast('Remplacement annulé : la sauvegarde préalable n’a pas été enregistrée.');
        ui.restore = null;
        renderDialog();
        return;
      }
      const r = await store.applyBackup(ui.restore.parsed, 'replace');
      ui.restore = null;
      renderDialog();
      renderApp();
      showToast(`Données remplacées : ${r.written} utilisation${r.written > 1 ? 's' : ''}, ${r.deleted} supprimée${r.deleted > 1 ? 's' : ''}.`);
      return;
    }
    case 'settings-default':
      ui.sform = sformFrom(C.DEFAULT_SETTINGS);
      ui.sformError = '';
      renderApp();
      return;
    case 'settings-save': {
      const f = ui.sform;
      const next = { quotaMax: Number(f.quotaMax), r1: [f.r1s, f.r1e], r2: [f.r2s, f.r2e], daily: f.daily };
      const err = C.validateSettings(next);
      ui.sformError = err || '';
      if (err) {
        renderApp();
        return;
      }
      await store.saveSettings(next);
      ui.sform = null;
      renderApp();
      showToast('Paramètres enregistrés.');
      return;
    }

    /* compte */
    case 'sign-out':
      ui.dialog = 'signout';
      ui.signoutError = '';
      renderDialog();
      return;
    case 'dialog-close':
      ui.dialog = null;
      renderDialog();
      return;
    case 'sign-out-yes':
      await signOut();
      return;

    case 'login-reset':
      await resetPassword();
      return;
    default:
  }
}

async function commit(m) {
  const d = ui.draft;
  const editing = ui.editingId;
  const id = editing || (m.dup ? m.dup.id : C.newId());
  if (m.dup && editing) await store.deleteEntry(m.dup.id); // la date modifiée remplace une autre utilisation
  await store.saveEntry({
    id,
    date: m.date,
    mode: 'hours',
    arrive: d.arrive,
    lunchOut: d.lunchOut,
    lunchIn: d.lunchIn,
    depart: d.depart,
    quota: m.day.quota,
    delta: m.day.delta,
    soldeBefore: m.pb.val,
    soldeAfter: m.forecast,
  });
  const remaining = m.P.max - (m.before + m.day.quota);
  ui.lastSavedDate = m.date;
  ui.draft = blankDraft();
  ui.editingId = null;
  ui.confirm = null;
  clearDraft();
  renderApp();
  showToast(`Journée du ${C.dm(m.date)} enregistrée. Quota restant : ${remaining < 0 ? C.MINUS + -remaining : remaining} min.`, 'hist');
}

/* ---------- compte ---------- */

async function signOut() {
  ui.signoutBusy = true;
  ui.signoutError = '';
  renderDialog();
  try {
    if (!(await fb.flushed())) {
      ui.signoutBusy = false;
      ui.signoutError = "Des modifications n'ont pas encore été envoyées au serveur. Attendez la synchronisation (connexion Internet nécessaire), puis réessayez.";
      renderDialog();
      return;
    }
    backend.clearMirror();
    clearDraft();
    await fb.auth.signOut();
    await fb.wipeLocalCache();
  } catch (err) {
    ui.signoutBusy = false;
    ui.signoutError = 'Déconnexion impossible : ' + (err && err.message ? err.message : 'erreur inconnue');
    renderDialog();
    return;
  }
  location.reload();
}

async function resetPassword() {
  const email = ($('l-email') && $('l-email').value.trim()) || '';
  ui.login.email = email;
  ui.login.info = '';
  if (!email) {
    ui.login.error = 'Saisissez votre adresse e-mail, puis cliquez sur « Mot de passe oublié ».';
    renderView();
    return;
  }
  try {
    await fb.auth.resetPassword(email);
    ui.login.error = '';
    ui.login.info = "Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d'être envoyé.";
  } catch (err) {
    ui.login.error = authErrorMessage(err);
  }
  renderView();
}

async function login(email, password) {
  ui.login = { email, error: '', info: '', busy: true };
  renderView();
  try {
    await fb.auth.signIn(email, password);
    // la suite se passe dans onChange()
  } catch (err) {
    ui.login = { email, error: authErrorMessage(err), info: '', busy: false };
    renderView();
  }
}

async function enterCloud(u) {
  user = u;
  view = 'loading';
  renderView('Chargement de vos données…');
  backend = new FirestoreBackend(fb.db, fb.fs, u.uid, safeStorage, () => navigator.onLine !== false);
  store = new Store(backend);
  store.subscribe(onStore);
  await store.start();
  view = 'app';
  renderView();
}

/* ---------- démarrage ---------- */

function bindEvents() {
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el || el.disabled) return;
    act(el.dataset.act, el.dataset.arg, el.dataset.id);
  });

  document.addEventListener('input', (ev) => {
    const el = ev.target;
    if (!el.dataset) return;
    if (el.dataset.bind === 'manualVal') {
      ui.manualVal = el.value;
    } else if (el.dataset.bind) {
      ui.draft[el.dataset.bind] = el.value;
      ui.confirm = null;
      saveDraft();
      refreshToday();
    } else if (el.dataset.set && ui.sform) {
      ui.sform[el.dataset.set] = el.value;
    }
  });

  document.addEventListener('change', async (ev) => {
    const el = ev.target;
    if (el.id !== 'restore-file' || !el.files || !el.files[0]) return;
    const file = el.files[0];
    el.value = '';
    try {
      const parsed = C.parseBackup(await file.text());
      if (!parsed.ok) {
        showToast(parsed.error, '', 8000);
        return;
      }
      ui.restore = { parsed, diff: C.diffBackup(store.state.entries, parsed.entries), step: 'choose' };
      renderDialog();
    } catch {
      showToast('Impossible de lire ce fichier.');
    }
  });

  document.addEventListener('submit', (ev) => {
    if (ev.target.id !== 'login-form') return;
    ev.preventDefault();
    const f = new FormData(ev.target);
    login(String(f.get('email') || '').trim(), String(f.get('password') || ''));
  });

  window.addEventListener('online', () => backend && backend.refreshStatus());
  window.addEventListener('offline', () => backend && backend.refreshStatus());
}

async function boot() {
  document.documentElement.lang = 'fr';
  bindEvents();
  const cfg = window.FIREBASE_CONFIG;

  if (!isConfigured(cfg)) {
    mode = 'local';
    store = new Store(new LocalBackend(safeStorage));
    store.subscribe(onStore);
    await store.start();
    view = 'app';
    renderView();
    return;
  }

  mode = 'cloud';
  renderView();
  try {
    fb = createFirebase(cfg);
  } catch (err) {
    view = 'login';
    ui.login.error = 'La configuration Firebase est incorrecte. Vérifiez le fichier firebase-config.js.';
    renderView();
    return;
  }
  fb.auth.onChange((u, err) => {
    if (err) {
      view = 'login';
      ui.login.error = authErrorMessage(err);
      renderView();
      return;
    }
    if (!u) {
      if (store) store.stop();
      store = backend = user = null;
      view = 'login';
      renderView();
      return;
    }
    if (user && user.uid === u.uid) return;
    enterCloud(u).catch((e) => {
      view = 'login';
      ui.login.error = 'Chargement impossible : ' + (e && e.message ? e.message : 'erreur inconnue');
      renderView();
    });
  });
}

boot();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
