// Connexion au SDK Firebase (Authentification par e-mail + Firestore avec copie locale hors ligne).
// Aucun service payant : ni Storage, ni Functions, ni connexion par SMS.

import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut as fbSignOut, sendPasswordResetEmail } from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  doc,
  onSnapshot,
  setDoc,
  deleteDoc,
  writeBatch,
  waitForPendingWrites,
  terminate,
  clearIndexedDbPersistence,
} from 'firebase/firestore';

const PLACEHOLDER = /COLLER|VOTRE|XXXX|EXEMPLE/i;

/** La configuration a-t-elle été renseignée (et non laissée au modèle) ? */
export function isConfigured(cfg) {
  return !!(cfg && typeof cfg.apiKey === 'string' && cfg.apiKey && !PLACEHOLDER.test(cfg.apiKey) && typeof cfg.projectId === 'string' && cfg.projectId && !PLACEHOLDER.test(cfg.projectId));
}

export function createFirebase(cfg) {
  const app = initializeApp(cfg);
  const auth = getAuth(app);
  let db;
  try {
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch {
    db = getFirestore(app); // repli : cache en mémoire seulement
  }
  return {
    db,
    fs: { doc, collection, onSnapshot, setDoc, deleteDoc, writeBatch },
    auth: {
      onChange: (cb) => onAuthStateChanged(auth, (u) => cb(u, null), (err) => cb(null, err)),
      signIn: (email, password) => signInWithEmailAndPassword(auth, email, password),
      signOut: () => fbSignOut(auth),
      resetPassword: (email) => sendPasswordResetEmail(auth, email),
    },
    /** Vrai si toutes les modifications locales ont été envoyées au serveur (attente max. 6 s). */
    async flushed() {
      const timeout = new Promise((r) => setTimeout(() => r(false), 6000));
      return Promise.race([waitForPendingWrites(db).then(() => true), timeout]);
    },
    /** Efface la copie locale (déconnexion volontaire sur un poste partagé). */
    async wipeLocalCache() {
      try {
        await terminate(db);
        await clearIndexedDbPersistence(db);
      } catch {
        /* sans importance : la page est rechargée ensuite */
      }
    },
  };
}
