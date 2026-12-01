// Faux Firestore pour les tests : un serveur et plusieurs appareils (clients), avec
// copie locale, écritures en attente hors ligne et règles de sécurité simulées.

export class FakeServer {
  constructor() {
    this.docs = new Map(); // chemin -> données
    this.clients = new Set();
    this.allow = () => true; // (chemin, uid) -> booléen
  }

  notify() {
    for (const c of this.clients) c.emitAll();
  }
}

const depth = (p) => p.split('/').length;

export class FakeClient {
  constructor(server, uid = 'u1') {
    this.server = server;
    this.uid = uid;
    this.connected = false;
    this.pending = []; // {path, data|null, merge, resolve, reject}
    this.listeners = [];
    server.clients.add(this);
    this.fs = {
      collection: (db, ...seg) => ({ type: 'collection', path: seg.join('/') }),
      doc: (db, ...seg) => ({ type: 'doc', path: seg.join('/'), id: seg[seg.length - 1] }),
      onSnapshot: (ref, opts, next, err) => this.onSnapshot(ref, next, err),
      setDoc: (ref, data, opts) => this.write(ref.path, data, !!(opts && opts.merge)),
      deleteDoc: (ref) => this.write(ref.path, null, false),
      writeBatch: () => {
        const ops = [];
        return {
          set: (ref, data) => ops.push([ref.path, data]),
          delete: (ref) => ops.push([ref.path, null]),
          commit: () => Promise.all(ops.map(([p, d]) => this.write(p, d, false))),
        };
      },
    };
  }

  view(path) {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const op = this.pending[i];
      if (op.path === path) {
        if (op.data === null) return null;
        return op.merge ? { ...(this.server.docs.get(path) || {}), ...op.data } : op.data;
      }
    }
    return this.server.docs.has(path) ? this.server.docs.get(path) : null;
  }

  allPaths() {
    const s = new Set(this.server.docs.keys());
    this.pending.forEach((o) => s.add(o.path));
    return [...s];
  }

  snapshotFor(ref) {
    const pend = this.pending.some((o) => (ref.type === 'doc' ? o.path === ref.path : o.path.startsWith(ref.path + '/')));
    const metadata = { fromCache: !this.connected, hasPendingWrites: pend };
    if (ref.type === 'doc') {
      const d = this.view(ref.path);
      return { metadata, exists: () => d != null, data: () => d };
    }
    const docs = this.allPaths()
      .filter((p) => p.startsWith(ref.path + '/') && depth(p) === depth(ref.path) + 1)
      .map((p) => ({ id: p.split('/').pop(), d: this.view(p) }))
      .filter((x) => x.d != null);
    return { metadata, forEach: (cb) => docs.forEach((x) => cb({ id: x.id, data: () => x.d })) };
  }

  onSnapshot(ref, next, err) {
    const l = { ref, next, err };
    this.listeners.push(l);
    Promise.resolve().then(() => this.listeners.includes(l) && next(this.snapshotFor(ref)));
    return () => (this.listeners = this.listeners.filter((x) => x !== l));
  }

  emitAll() {
    for (const l of [...this.listeners]) l.next(this.snapshotFor(l.ref));
  }

  write(path, data, merge) {
    return new Promise((resolve, reject) => {
      this.pending.push({ path, data, merge, resolve, reject });
      this.emitAll();
      if (this.connected) this.flush();
    });
  }

  flush() {
    const ops = this.pending;
    this.pending = [];
    for (const op of ops) {
      if (!this.server.allow(op.path, this.uid)) {
        op.reject(Object.assign(new Error('denied'), { code: 'permission-denied' }));
        continue;
      }
      if (op.data === null) this.server.docs.delete(op.path);
      else this.server.docs.set(op.path, op.merge ? { ...(this.server.docs.get(op.path) || {}), ...op.data } : op.data);
      op.resolve();
    }
    this.server.notify();
  }

  connect() {
    this.connected = true;
    this.flush();
    this.emitAll();
  }

  disconnect() {
    this.connected = false;
    this.emitAll();
  }
}

export function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}
