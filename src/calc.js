// Moteur de calcul : tout est en minutes entières, sans aucun arrondi.
// Aucune dépendance (ni navigateur ni Firebase) : testable seul avec Node.

export const DEFAULT_SETTINGS = Object.freeze({
  quotaMax: 180,
  r1: ['09:15', '11:15'],
  r2: ['13:45', '15:45'],
  daily: '07:30',
  lastExportAt: null,
});

/* ---------- heures ---------- */

export function toMin(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

const p2 = (n) => String(n).padStart(2, '0');

export function toTime(m) {
  return p2(Math.floor(m / 60)) + ':' + p2(m % 60);
}

/* ---------- formats d'affichage (français) ---------- */

export const MINUS = '−';

/** 303 -> "5h03" ; 75 -> "1h15" ; 0 -> "0h00" (valeur absolue) */
export function hm(m) {
  const a = Math.abs(m);
  return Math.floor(a / 60) + 'h' + p2(a % 60);
}

/** Solde : toujours en h/mm, avec signe moins typographique. */
export function bal(m) {
  return (m < 0 ? MINUS : '') + hm(m);
}

/** Durée courte : "45 min" jusqu'à 59, puis "1h15". Valeur absolue. */
export function dur(m) {
  const a = Math.abs(m);
  return a < 60 ? a + ' min' : hm(a);
}

/** Écart signé : "−2 min", "+1h05", "0 min". */
export function sgn(m) {
  if (m === 0) return '0 min';
  return (m < 0 ? MINUS : '+') + dur(m);
}

/** Quota : "10 min" ou "74 min (1h14)", comme sur le papier. */
export function qf(m) {
  return m + ' min' + (m >= 60 ? ' (' + hm(m) + ')' : '');
}

/* ---------- saisie du solde d'heures supplémentaires ---------- */

/** "4h30", "4:30", "-0h45", "4h" -> minutes. Renvoie {empty}, {bad} ou {val}. */
export function parseBalance(str) {
  const s = String(str == null ? '' : str)
    .trim()
    .replace(/−/g, '-')
    .replace(/\s+/g, '');
  if (!s) return { empty: true };
  const m = /^([+-]?)(\d{1,3})(?:h|:)(\d{0,2})$/i.exec(s);
  if (!m) return { bad: true };
  const mm = m[3] === '' ? 0 : Number(m[3]);
  if (mm > 59) return { bad: true };
  const v = Number(m[2]) * 60 + mm;
  return { val: m[1] === '-' ? -v : v };
}

/* ---------- paramètres ---------- */

/** Paramètres lisibles -> minutes. Valeurs invalides : retour aux valeurs par défaut. */
export function paramsFrom(settings) {
  const s = settings || {};
  const d = DEFAULT_SETTINGS;
  const t = (v, fallback) => {
    const x = toMin(v);
    return x == null ? toMin(fallback) : x;
  };
  let max = Number(s.quotaMax);
  if (!Number.isInteger(max) || max <= 0 || max > 100000) max = d.quotaMax;
  const r1 = [t((s.r1 || [])[0], d.r1[0]), t((s.r1 || [])[1], d.r1[1])];
  const r2 = [t((s.r2 || [])[0], d.r2[0]), t((s.r2 || [])[1], d.r2[1])];
  const daily = t(s.daily, d.daily);
  const ok = r1[0] < r1[1] && r2[0] < r2[1] && r1[1] <= r2[0] && daily > 0;
  return ok
    ? { max, r1, r2, daily }
    : { max, r1: [toMin(d.r1[0]), toMin(d.r1[1])], r2: [toMin(d.r2[0]), toMin(d.r2[1])], daily: toMin(d.daily) };
}

/** Contrôle de saisie des paramètres : renvoie un message d'erreur ou null. */
export function validateSettings(s) {
  const max = Number(s.quotaMax);
  if (!Number.isInteger(max) || max <= 0 || max > 100000) return 'Le quota mensuel doit être un nombre entier de minutes.';
  const r1 = [toMin(s.r1[0]), toMin(s.r1[1])];
  const r2 = [toMin(s.r2[0]), toMin(s.r2[1])];
  if (r1.includes(null) || r2.includes(null)) return 'Renseignez les quatre heures des plages fixes.';
  if (!(r1[0] < r1[1])) return 'La plage du matin doit se terminer après son début.';
  if (!(r2[0] < r2[1])) return "La plage de l'après-midi doit se terminer après son début.";
  if (!(r1[1] <= r2[0])) return "La plage de l'après-midi doit commencer après celle du matin.";
  const daily = toMin(s.daily);
  if (daily == null || daily <= 0) return 'Renseignez la durée de travail quotidienne.';
  return null;
}

/* ---------- calcul d'une journée ---------- */

const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));

/** Minutes de plages fixes non travaillées. Matin = [a, lo], après-midi = [li, d]. */
export function quotaUsed(P, a, lo, li, d) {
  return [P.r1, P.r2].reduce(
    (t, r) => t + (r[1] - r[0]) - overlap(r[0], r[1], a, lo) - overlap(r[0], r[1], li, d),
    0,
  );
}

/**
 * times = {arrive, lunchOut, lunchIn, depart} au format "HH:MM" (ou vide).
 * Renvoie tout ce qu'il faut pour l'affichage et l'enregistrement.
 */
export function computeDay(times, P) {
  const A = toMin(times.arrive);
  const LO = toMin(times.lunchOut);
  const LI = toMin(times.lunchIn);
  const D = toMin(times.depart);
  const all = A != null && LO != null && LI != null && D != null;
  let error = null;
  if (all) {
    if (!(A < LO)) error = "Le départ déjeuner doit être après l'arrivée.";
    else if (!(LO <= LI)) error = 'Le retour doit être après le départ déjeuner.';
    else if (!(LI < D)) error = 'Le départ du soir doit être après le retour.';
  }
  const valid = all && !error;
  const worked = valid ? LO - A + (D - LI) : 0;
  return {
    A, LO, LI, D, all, error, valid,
    worked,
    delta: valid ? worked - P.daily : 0,
    quota: valid ? quotaUsed(P, A, LO, LI, D) : 0,
  };
}

/**
 * Repères de départ, calculés dès que l'arrivée, le départ déjeuner et le retour sont connus.
 *  - quota : première heure de départ qui ne dépasse pas le quota restant avant ce jour ;
 *  - heures sup : heure à partir de laquelle on atteint la durée journalière.
 */
export function limits(times, P, remainingBefore) {
  const A = toMin(times.arrive);
  const LO = toMin(times.lunchOut);
  const LI = toMin(times.lunchIn);
  if (A == null || LO == null || LI == null || !(A < LO) || !(LO <= LI)) return null;
  let q;
  let found = null;
  for (let d = LI + 1; d <= 1439; d++) {
    if (quotaUsed(P, A, LO, LI, d) <= remainingBefore) {
      found = d;
      break;
    }
  }
  if (found == null) q = { ok: false, over: quotaUsed(P, A, LO, LI, 1439) - remainingBefore };
  else q = { ok: true, t: found, any: found === LI + 1, remainingBefore };
  const dOT = LI + P.daily - (LO - A);
  const o = dOT <= LI ? { now: true } : { t: dOT };
  return { quota: q, overtime: o };
}

/** Périodes non travaillées décomptées du quota (pour la frise), triées. */
export function quotaGaps(day, P) {
  if (!day.valid) return [];
  const work = [
    [day.A, day.LO],
    [day.LI, day.D],
  ];
  const gaps = [];
  [P.r1, P.r2].forEach((r) => {
    let cur = r[0];
    work
      .map((w) => [Math.max(w[0], r[0]), Math.min(w[1], r[1])])
      .filter((w) => w[1] > w[0])
      .sort((a, b) => a[0] - b[0])
      .forEach((w) => {
        if (w[0] > cur) gaps.push([cur, w[0]]);
        cur = Math.max(cur, w[1]);
      });
    if (cur < r[1]) gaps.push([cur, r[1]]);
  });
  return gaps.sort((a, b) => a[0] - b[0]);
}

/* ---------- dates et mois ---------- */

export const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const JOURS_COURTS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T12:00:00Z')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;

/** Date locale de l'appareil, au format AAAA-MM-JJ. */
export function todayStr(now = new Date()) {
  return now.getFullYear() + '-' + p2(now.getMonth() + 1) + '-' + p2(now.getDate());
}

export const monthKey = (date) => date.slice(0, 7);
export const dm = (date) => date.slice(8, 10) + '/' + date.slice(5, 7);
export function monthLabel(key) {
  const [y, m] = key.split('-');
  return MOIS[Number(m) - 1] + ' ' + y;
}
export function monthShift(key, delta) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return d.getFullYear() + '-' + p2(d.getMonth() + 1);
}
const dayOfWeek = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
};
export function dateLong(date) {
  return JOURS[dayOfWeek(date)] + ' ' + Number(date.slice(8, 10)) + ' ' + MOIS[Number(date.slice(5, 7)) - 1];
}
export function dateShort(date) {
  return JOURS_COURTS[dayOfWeek(date)] + ' ' + dm(date);
}

/* ---------- utilisations (entrées) ---------- */

export const sortEntries = (list) =>
  [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/**
 * Résumé d'un mois : toujours recalculé à partir des utilisations.
 * excludeId : ignore une utilisation (pour simuler sa modification).
 */
export function monthSummary(entries, key, P, excludeId = null) {
  const rows = sortEntries(entries.filter((e) => monthKey(e.date) === key && e.id !== excludeId));
  let cum = 0;
  const withCum = rows.map((e) => {
    cum += e.quota;
    return { entry: e, cumul: cum };
  });
  return { rows: withCum, used: cum, remaining: P.max - cum, count: rows.length };
}

const isInt = (v) => Number.isInteger(v);
const optTime = (v) => (v == null || v === '' ? null : toMin(v) == null ? undefined : v);

/** Valide et nettoie une utilisation (venant du réseau, d'un fichier ou du formulaire). */
export function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : null;
  if (!id || !isDate(raw.date)) return null;
  const quota = Number(raw.quota);
  if (!isInt(quota) || quota < 0 || quota > 100000) return null;
  const mode = raw.mode === 'hours' ? 'hours' : 'manual';
  const e = { id, date: raw.date, mode, quota };
  if (mode === 'hours') {
    const t = ['arrive', 'lunchOut', 'lunchIn', 'depart'].map((k) => optTime(raw[k]));
    if (t.some((v) => v === undefined || v === null)) return null;
    [e.arrive, e.lunchOut, e.lunchIn, e.depart] = t;
    const delta = Number(raw.delta);
    if (!isInt(delta) || Math.abs(delta) > 100000) return null;
    e.delta = delta;
    for (const k of ['soldeBefore', 'soldeAfter']) {
      if (raw[k] == null) e[k] = null;
      else if (isInt(Number(raw[k])) && Math.abs(Number(raw[k])) <= 10000000) e[k] = Number(raw[k]);
      else return null;
    }
  }
  const ts = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  e.createdAt = ts(raw.createdAt);
  e.updatedAt = ts(raw.updatedAt);
  return e;
}

/** Dernier solde enregistré (indicatif seulement, jamais repris dans le champ). */
export function lastRecordedBalance(entries) {
  const withBal = sortEntries(entries).filter((e) => e.soldeAfter != null);
  const last = withBal[withBal.length - 1];
  return last ? { value: last.soldeAfter, date: last.date } : null;
}

/* ---------- sauvegarde / restauration ---------- */

export const BACKUP_FORMAT = 'suivi-horaire-sauvegarde';

export function buildBackup(entries, settings, now = Date.now()) {
  return {
    format: BACKUP_FORMAT,
    version: 1,
    exportedAt: new Date(now).toISOString(),
    settings: {
      quotaMax: settings.quotaMax,
      r1: settings.r1,
      r2: settings.r2,
      daily: settings.daily,
    },
    entries: sortEntries(entries),
  };
}

/** Lit un fichier de sauvegarde. Jamais d'exception : renvoie {ok:false, error} si invalide. */
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "Ce fichier n'est pas une sauvegarde valide (JSON illisible)." };
  }
  if (!data || data.format !== BACKUP_FORMAT || !Array.isArray(data.entries)) {
    return { ok: false, error: "Ce fichier n'est pas une sauvegarde de Suivi horaire." };
  }
  if (data.version !== 1) return { ok: false, error: 'Version de sauvegarde non prise en charge : ' + data.version + '.' };
  const entries = [];
  const seen = new Set();
  let rejected = 0;
  for (const raw of data.entries) {
    const e = normalizeEntry(raw);
    if (!e || seen.has(e.id)) {
      rejected++;
      continue;
    }
    seen.add(e.id);
    entries.push(e);
  }
  let settings = null;
  if (data.settings && typeof data.settings === 'object') {
    const s = {
      quotaMax: Number(data.settings.quotaMax),
      r1: Array.isArray(data.settings.r1) ? data.settings.r1 : [],
      r2: Array.isArray(data.settings.r2) ? data.settings.r2 : [],
      daily: data.settings.daily,
    };
    if (!validateSettings(s)) settings = s;
  }
  return { ok: true, entries, settings, rejected, exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : null };
}

const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function sortKeys(o) {
  const r = {};
  Object.keys(o)
    .filter((k) => k !== 'createdAt' && k !== 'updatedAt')
    .sort()
    .forEach((k) => (r[k] = o[k]));
  return r;
}

/** Compare une sauvegarde avec les données actuelles. */
export function diffBackup(current, incoming) {
  const byId = new Map(current.map((e) => [e.id, e]));
  const inIds = new Set(incoming.map((e) => e.id));
  let added = 0;
  let changed = 0;
  let identical = 0;
  for (const e of incoming) {
    const c = byId.get(e.id);
    if (!c) added++;
    else if (same(c, e)) identical++;
    else changed++;
  }
  const onlyHere = current.filter((e) => !inIds.has(e.id)).length;
  return { added, changed, identical, onlyHere };
}

/** Fusion : une utilisation absente est ajoutée ; en cas de différence, la plus récemment modifiée gagne. */
export function mergeBackup(current, incoming) {
  const byId = new Map(current.map((e) => [e.id, e]));
  const toWrite = [];
  for (const e of incoming) {
    const c = byId.get(e.id);
    if (!c) toWrite.push(e);
    else if (!same(c, e) && (e.updatedAt || 0) > (c.updatedAt || 0)) toWrite.push(e);
  }
  return toWrite;
}

/* ---------- export CSV (tableur) ---------- */

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

/** CSV séparé par des points-virgules, avec BOM : s'ouvre correctement dans Excel en français. */
export function buildCsv(entries, P) {
  const head = ['Date', 'Origine', 'Arrivée', 'Départ déjeuner', 'Retour', 'Départ', 'Quota utilisé (min)', 'Cumul du mois (min)', 'Quota restant du mois (min)', 'Écart heures sup. (min)', 'Solde avant', 'Solde après'];
  const lines = [head.join(';')];
  const months = [...new Set(entries.map((e) => monthKey(e.date)))].sort();
  for (const key of months) {
    for (const r of monthSummary(entries, key, P).rows) {
      const e = r.entry;
      lines.push(
        [
          e.date,
          e.mode === 'hours' ? 'Horaires' : 'Saisie manuelle',
          e.arrive || '',
          e.lunchOut || '',
          e.lunchIn || '',
          e.depart || '',
          e.quota,
          r.cumul,
          P.max - r.cumul,
          e.mode === 'hours' ? e.delta : '',
          e.soldeBefore != null ? bal(e.soldeBefore) : '',
          e.soldeAfter != null ? bal(e.soldeAfter) : '',
        ]
          .map(csvCell)
          .join(';'),
      );
    }
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/** Un identifiant d'utilisation aléatoire (le navigateur fournit crypto). */
export function newId(cryptoObj = globalThis.crypto) {
  const bytes = new Uint8Array(9);
  cryptoObj.getRandomValues(bytes);
  return 'u' + Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 15);
}

/* ---------- rappel de sauvegarde ---------- */

export const BACKUP_EVERY_DAYS = 30;

/**
 * Faut-il rappeler de sauvegarder ? Oui s'il y a des données jamais sauvegardées, ou modifiées depuis
 * la dernière sauvegarde si un nouveau mois a commencé ou si 30 jours se sont écoulés.
 */
export function needsBackup(entries, settings, now = Date.now()) {
  if (!entries.length) return false;
  const last = Number(settings.lastExportAt);
  if (!Number.isFinite(last) || last <= 0) return true;
  const changed = entries.some((e) => (e.updatedAt || 0) > last);
  if (!changed) return false;
  const newMonth = monthKey(todayStr(new Date(last))) !== monthKey(todayStr(new Date(now)));
  return newMonth || now - last >= BACKUP_EVERY_DAYS * 86400000;
}

export function daysSince(ts, now = Date.now()) {
  return Math.floor((now - ts) / 86400000);
}
