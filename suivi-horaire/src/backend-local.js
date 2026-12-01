// Stockage local (mode « sans synchronisation » : essais, ou projet Firebase non encore configuré).
// Les données restent dans le navigateur de l'appareil.

const KEY = 'suivi-horaire:local:v1';

export class LocalBackend {
  /** storage : {getItem, setItem}, par défaut localStorage. */
  constructor(storage) {
    this.storage = storage;
    this.data = { entries: {}, settings: null };
    this.h = null;
  }

  async start(handlers) {
    this.h = handlers;
    try {
      const raw = this.storage.getItem(KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && typeof d === 'object') this.data = { entries: d.entries || {}, settings: d.settings || null };
      }
    } catch (err) {
      handlers.onError(new Error('Les données locales sont illisibles.'));
    }
    this.h.onStatus('local');
    this.h.onSettings(this.data.settings);
    this.h.onEntries(Object.values(this.data.entries));
  }

  stop() {
    this.h = null;
  }

  persist() {
    try {
      this.storage.setItem(KEY, JSON.stringify(this.data));
    } catch (err) {
      throw new Error("Impossible d'enregistrer sur cet appareil (stockage plein ou bloqué par le navigateur).");
    }
    this.h.onEntries(Object.values(this.data.entries));
  }

  async saveEntry(e) {
    this.data.entries[e.id] = e;
    this.persist();
  }

  async saveEntries(list) {
    for (const e of list) this.data.entries[e.id] = e;
    this.persist();
  }

  async deleteEntry(id) {
    delete this.data.entries[id];
    this.persist();
  }

  async deleteEntries(ids) {
    for (const id of ids) delete this.data.entries[id];
    this.persist();
  }

  async saveSettings(s) {
    this.data.settings = s;
    try {
      this.storage.setItem(KEY, JSON.stringify(this.data));
    } catch (err) {
      throw new Error("Impossible d'enregistrer sur cet appareil.");
    }
    this.h.onSettings(s);
  }
}
