// Messages d'erreur en français pour la connexion.

const MESSAGES = {
  'auth/invalid-credential': 'E-mail ou mot de passe incorrect.',
  'auth/wrong-password': 'E-mail ou mot de passe incorrect.',
  'auth/user-not-found': 'E-mail ou mot de passe incorrect.',
  'auth/invalid-login-credentials': 'E-mail ou mot de passe incorrect.',
  'auth/invalid-email': 'Adresse e-mail invalide.',
  'auth/missing-password': 'Saisissez votre mot de passe.',
  'auth/too-many-requests': 'Trop de tentatives. Patientez quelques minutes puis réessayez.',
  'auth/network-request-failed': 'Pas de connexion à Internet : la connexion nécessite d’être en ligne.',
  'auth/user-disabled': 'Ce compte est désactivé.',
  'auth/operation-not-allowed': 'La connexion par e-mail et mot de passe n’est pas activée dans Firebase.',
  'auth/invalid-api-key': 'La configuration Firebase est incorrecte (clé API).',
  'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'La configuration Firebase est incorrecte (clé API).',
  'auth/app-not-authorized': 'Cette application n’est pas autorisée à utiliser ce projet Firebase.',
};

export function authErrorMessage(err) {
  const code = (err && err.code) || '';
  return MESSAGES[code] || 'Connexion impossible' + (code ? ' (code : ' + code + ')' : '') + '.';
}
