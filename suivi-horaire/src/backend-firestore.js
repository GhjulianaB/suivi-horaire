// Stockage synchronisé : Firestore, rangé sous users/{uid}/…
//  users/{uid}/entries/{id}      une utilisation par document
//  users/{uid}/meta/settings     les paramètres
//
// Le SDK Firestore est reçu en argument (fs) pour pouvoir être remplacé par un faux dans les tests.
// Les écritures ne sont PAS attendues jusqu'à l'accusé du serveur : hors ligne, la promesse de
// Firestore ne se résout qu'au retour du réseau, alors que la donnée est déjà enregistrée
// localement et visible. Les refus du serveur (règles de sécurité) arrivent par onError.

const BATCH = 400; // Firestore accepte 500 opérations par lot

export class FirestoreBackend {
  /**
   * @param {object} db   base Firestore
   * @param {object} fs   {doc, collection, onSnapshot, setDoc, deleteDoc, writeBatch}
   * @param {string} uid  identifiant de l'utilisateur connecté
   * @param {object} storage {getItem,setItem,removeItem}  copie de secours locale (facultative)
   */
  constructor(db, fs, uid, storage = null, isOnline = () => true) {
    this.db = db;
    this.fs = fs;
    this.uid = uid;
    this.storage = storage;
    this.isOnline = isOnline;
    this.unsubs = [];
    this.h = null;
    this.last = { entries: null, settings: null };
    this.statusFrom = { entries: 'connecting', settings: 'connecting' };
  }

  get mirrorKey() {
    return 'suivi-horaire:mirror:' + this.uid;
  }

  entriesRef() {
    return this.fs.collection(this.db, 'users', this.uid, 'entries');
  }

  entryRef(id) {
    return this.fs.doc(this.db, 'users', this.uid, 'entries', id);
  }

  settingsRef() {
    return this.fs.doc(this.db, 'users', this.uid, 'meta', 'settings');
  }

  async start(handlers) {
    this.h = handlers;
    this.loadMirror();

    const fail = (err) => this.reportError(err);

    let firstEntries;
    const entriesReady = new Promise((r) => (firstEntries = r));
    this.unsubs.push(
      this.fs.onSnapshot(
        this.entriesRef(),
        { includeMetadataChanges: true },
        (snap) => {
          const list = [];
          snap.forEach((d) => list.push({ ...d.data(), id: d.id }));
          this.last.entries = list;
          this.statusFrom.entries = this.metaStatus(snap.metadata);
          this.h.onEntries(list);
          this.publishStatus();
          this.saveMirror();
          firstEntries();
        },
        (err) => {
          fail(err);
          firstEntries();
        },
      ),
    );
    this.unsubs.push(
      this.fs.onSnapshot(
        this.settingsRef(),
        { includeMetadataChanges: true },
        (snap) => {
          const data = snap.exists() ? snap.data() : null;
          this.last.settings = data;
          this.statusFrom.settings = this.metaStatus(snap.metadata);
          this.h.onSettings(data);
          this.publishStatus();
          this.saveMirror();
        },
        fail,
      ),
    );
    // On attend la première réponse (cache ou serveur) pour éviter d'afficher « vide » à tort,
    // mais pas plus de 4 s : hors ligne et sans copie locale, Firestore peut mettre ~10 s à répondre.
    await Promise.race([entriesReady, new Promise((r) => setTimeout(r, 4000))]);
  }

  stop() {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    this.h = null;
  }

  metaStatus(meta) {
    if (meta.hasPendingWrites) return 'pending';
    if (meta.fromCache) return this.isOnline() ? 'connecting' : 'offline';
    return 'synced';
  }

  publishStatus() {
    const a = this.statusFrom.entries;
    const b = this.statusFrom.settings;
    let s = 'synced';
    if (a === 'pending' || b === 'pending') s = 'pending';
    else if (a === 'offline' || b === 'offline') s = 'offline';
    else if (a === 'connecting' || b === 'connecting') s = 'connecting';
    this.h && this.h.onStatus(s);
  }

  /** Remet à jour le statut (le navigateur passe en ligne / hors ligne). */
  refreshStatus() {
    if (!this.h) return;
    for (const k of ['entries', 'settings']) {
      if (this.statusFrom[k] === 'connecting' && !this.isOnline()) this.statusFrom[k] = 'offline';
      else if (this.statusFrom[k] === 'offline' && this.isOnline()) this.statusFrom[k] = 'connecting';
    }
    this.publishStatus();
  }

  reportError(err) {
    if (!this.h) return;
    const code = (err && err.code) || '';
    let message = 'Erreur de synchronisation. Vos données restent sur cet appareil.';
    if (code === 'permission-denied') {
      message = "Accès refusé par Firebase. Vérifiez que les règles de sécurité contiennent bien l'identifiant (UID) de votre compte.";
    } else if (code === 'unavailable') {
      message = 'Serveur injoignable pour le moment. Vos modifications seront envoyées au retour de la connexion.';
    }
    this.h.onError(Object.assign(new Error(message), { code }));
  }

  /* ---- copie de secours locale : affichage immédiat au démarrage ---- */

  loadMirror() {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(this.mirrorKey);
      if (!raw) return;
      const m = JSON.parse(raw);
      if (m && Array.isArray(m.entries)) {
        this.h.onSettings(m.settings || null);
        this.h.onEntries(m.entries);
        this.h.onStatus(this.isOnline() ? 'connecting' : 'offline');
      }
    } catch {
      /* copie illisible : ignorée, Firestore fait foi */
    }
  }

  saveMirror() {
    if (!this.storage || this.last.entries == null) return;
    try {
      this.storage.setItem(this.mirrorKey, JSON.stringify({ entries: this.last.entries, settings: this.last.settings }));
    } catch {
      /* stockage plein : sans conséquence */
    }
  }

  clearMirror() {
    try {
      this.storage && this.storage.removeItem(this.mirrorKey);
    } catch {
      /* rien */
    }
  }

  /* ---- écritures ---- */

  fire(promise) {
    promise.catch((err) => this.reportError(err));
  }

  async saveEntry(e) {
    this.fire(this.fs.setDoc(this.entryRef(e.id), e));
  }

  async deleteEntry(id) {
    this.fire(this.fs.deleteDoc(this.entryRef(id)));
  }

  async saveEntries(list) {
    for (let i = 0; i < list.length; i += BATCH) {
      const batch = this.fs.writeBatch(this.db);
      for (const e of list.slice(i, i + BATCH)) batch.set(this.entryRef(e.id), e);
      this.fire(batch.commit());
    }
  }

  async deleteEntries(ids) {
    for (let i = 0; i < ids.length; i += BATCH) {
      const batch = this.fs.writeBatch(this.db);
      for (const id of ids.slice(i, i + BATCH)) batch.delete(this.entryRef(id));
      this.fire(batch.commit());
    }
  }

  async saveSettings(s) {
    this.fire(this.fs.setDoc(this.settingsRef(), s, { merge: true }));
  }
}
