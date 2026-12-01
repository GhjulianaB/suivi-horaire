// Magasin de données : une seule interface pour l'interface, quel que soit le stockage
// (local seul, ou Firestore). Les calculs de mois sont toujours refaits à partir des utilisations.

import { DEFAULT_SETTINGS, normalizeEntry, validateSettings, mergeBackup, toMin } from './calc.js';

export function cloneDefaults() {
  return { ...DEFAULT_SETTINGS, r1: [...DEFAULT_SETTINGS.r1], r2: [...DEFAULT_SETTINGS.r2] };
}

/** Paramètres venant du stockage : valeurs invalides ignorées (retour aux valeurs par défaut). */
export function mergeSettings(raw) {
  const s = cloneDefaults();
  if (!raw || typeof raw !== 'object') return s;
  const q = Number(raw.quotaMax);
  if (Number.isInteger(q) && q > 0 && q <= 100000) s.quotaMax = q;
  const pair = (v, d) => (Array.isArray(v) && v.length === 2 && toMin(v[0]) != null && toMin(v[1]) != null ? [v[0], v[1]] : d);
  s.r1 = pair(raw.r1, s.r1);
  s.r2 = pair(raw.r2, s.r2);
  if (toMin(raw.daily) != null) s.daily = raw.daily;
  const t = Number(raw.lastExportAt);
  s.lastExportAt = Number.isFinite(t) && t > 0 ? t : null;
  return s;
}

export class Store {
  constructor(backend, opts = {}) {
    this.backend = backend;
    this.now = opts.now || (() => Date.now());
    this.subs = new Set();
    this.state = {
      ready: false,
      entries: [],
      settings: cloneDefaults(),
      status: 'connecting', // local | connecting | synced | pending | offline
      error: null,
      rejected: 0,
    };
  }

  subscribe(fn) {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  emit() {
    for (const fn of this.subs) fn(this.state);
  }

  async start() {
    await this.backend.start({
      onEntries: (list) => {
        const entries = [];
        let rejected = 0;
        for (const raw of list) {
          const e = normalizeEntry(raw);
          if (e) entries.push(e);
          else rejected++;
        }
        this.state = { ...this.state, entries, rejected, ready: true };
        this.emit();
      },
      onSettings: (raw) => {
        this.state = { ...this.state, settings: mergeSettings(raw) };
        this.emit();
      },
      onStatus: (status) => {
        this.state = { ...this.state, status };
        this.emit();
      },
      onError: (error) => {
        this.state = { ...this.state, error };
        this.emit();
      },
    });
    // Si le stockage n'a livré aucune donnée (première utilisation), on est tout de même prêt.
    if (!this.state.ready) {
      this.state = { ...this.state, ready: true };
      this.emit();
    }
  }

  stop() {
    this.backend.stop();
  }

  clearError() {
    this.state = { ...this.state, error: null };
    this.emit();
  }

  /** Crée ou remplace une utilisation. Renvoie l'utilisation enregistrée. */
  async saveEntry(partial) {
    const existing = this.state.entries.find((e) => e.id === partial.id);
    const now = this.now();
    const e = normalizeEntry({ ...partial, createdAt: existing ? existing.createdAt || now : now, updatedAt: now });
    if (!e) throw new Error('Utilisation invalide : rien n’a été enregistré.');
    await this.backend.saveEntry(e);
    return e;
  }

  /** Supprime une utilisation. Renvoie l'utilisation supprimée (pour pouvoir annuler). */
  async deleteEntry(id) {
    const e = this.state.entries.find((x) => x.id === id);
    if (!e) return null;
    await this.backend.deleteEntry(id);
    return e;
  }

  /** Remet une utilisation supprimée (annulation), avec ses dates d'origine. */
  async restoreEntry(e) {
    const ok = normalizeEntry({ ...e, updatedAt: this.now() });
    if (!ok) throw new Error('Utilisation invalide.');
    await this.backend.saveEntry(ok);
    return ok;
  }

  async saveSettings(next) {
    const merged = { ...this.state.settings, ...next };
    const err = validateSettings(merged);
    if (err) throw new Error(err);
    await this.backend.saveSettings({
      quotaMax: Number(merged.quotaMax),
      r1: merged.r1,
      r2: merged.r2,
      daily: merged.daily,
      lastExportAt: merged.lastExportAt || null,
    });
  }

  async markExported() {
    await this.backend.saveSettings({ ...this.state.settings, lastExportAt: this.now() });
  }

  /**
   * Restauration d'une sauvegarde lue par parseBackup().
   * 'merge'   : ajoute ce qui manque, garde la version la plus récente en cas de différence ;
   * 'replace' : les utilisations deviennent exactement celles du fichier.
   */
  async applyBackup(parsed, mode) {
    const now = this.now();
    if (mode === 'replace') {
      const incomingIds = new Set(parsed.entries.map((e) => e.id));
      const toDelete = this.state.entries.filter((e) => !incomingIds.has(e.id)).map((e) => e.id);
      await this.backend.saveEntries(parsed.entries.map((e) => ({ ...e, updatedAt: e.updatedAt || now })));
      await this.backend.deleteEntries(toDelete);
      if (parsed.settings) await this.saveSettings(parsed.settings);
      return { written: parsed.entries.length, deleted: toDelete.length };
    }
    const toWrite = mergeBackup(this.state.entries, parsed.entries).map((e) => ({ ...e, updatedAt: e.updatedAt || now }));
    await this.backend.saveEntries(toWrite);
    return { written: toWrite.length, deleted: 0 };
  }
}
