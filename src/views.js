// Vues : des fonctions qui transforment l'état en HTML. Aucun accès au réseau ni au stockage ici.

import * as C from './calc.js';

export const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ICONS = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  data: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
  alert: '<path d="M12 3 2.5 20h19L12 3z"/><path d="M12 10v4M12 17.5v.01"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  pencil: '<path d="M4 20l4-1 11-11-3-3L5 16l-1 4z"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
  cloud: '<path d="M7 18a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9.5 4.3 4.3 0 0 1 17.5 18H7z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  chevL: '<path d="M15 6l-6 6 6 6"/>',
  chevR: '<path d="M9 6l6 6-6 6"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  logout: '<path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/>',
};
export const svg = (n, cls = 'i') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

/* ---------- état de synchronisation ---------- */

const SYNC = {
  local: ['local', 'Mode local'],
  connecting: ['', 'Connexion…'],
  synced: ['synced', 'Synchronisé'],
  pending: ['pending', 'Envoi en cours'],
  offline: ['', 'Hors ligne'],
};
export function syncBadge(status) {
  const [cls, label] = SYNC[status] || SYNC.connecting;
  return `<span class="sync ${cls}" role="status"><i></i>${label}</span>`;
}

/* ---------- coquille ---------- */

const TABS = [
  ['today', "Aujourd'hui", 'clock'],
  ['history', 'Historique', 'list'],
  ['data', 'Données', 'data'],
];

export function tabsHtml(active, cls) {
  return `<nav class="tabs ${cls}" aria-label="Sections">${TABS.map(
    ([id, label, ic]) => `<button class="tab ${active === id ? 'on' : ''}" data-act="tab" data-arg="${id}" aria-current="${active === id ? 'page' : 'false'}">${svg(ic)}<span>${label}</span></button>`,
  ).join('')}</nav>`;
}

export function shellHtml({ tab, monthText, status, content }) {
  return `<div class="app"><div class="shell">
  <header class="top">
    <div class="brand"><div class="logo">${svg('clock')}</div><div><div class="brand-name">Suivi horaire</div><div class="brand-sub">${esc(monthText)}</div></div></div>
    ${tabsHtml(tab, 'wide')}
    <span id="z-sync">${syncBadge(status)}</span>
  </header>
  <main class="content" id="content">${content}</main>
  ${tabsHtml(tab, 'bottom')}
</div></div>`;
}

export function loadingHtml(text = 'Chargement…') {
  return `<div class="login"><div class="center small" role="status">${esc(text)}</div></div>`;
}

export function loginHtml({ email = '', error = '', info = '', busy = false }) {
  return `<div class="login"><div class="card">
  <div class="logo" style="background:#0B6B6A;color:#fff;display:flex;align-items:center;justify-content:center">${svg('clock')}</div>
  <h1>Suivi horaire</h1>
  <div class="small">Connectez-vous pour retrouver vos données sur cet appareil.</div>
  <form id="login-form" novalidate>
    <div class="field"><label class="lbl" for="l-email">Adresse e-mail</label>
      <input class="inp" id="l-email" name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(email)}"></div>
    <div class="field"><label class="lbl" for="l-pass">Mot de passe</label>
      <input class="inp" id="l-pass" name="password" type="password" autocomplete="current-password"></div>
    ${error ? `<div class="err" role="alert">${svg('alert', 'i s')}<span>${esc(error)}</span></div>` : ''}
    ${info ? `<div class="hint" role="status" style="color:#0A4F4F;font-weight:600">${esc(info)}</div>` : ''}
    <div style="margin-top:18px"><button class="btn pri" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Connexion…' : 'Se connecter'}</button></div>
    <div class="center"><button class="lnk" type="button" data-act="login-reset">Mot de passe oublié ?</button></div>
  </form></div></div>`;
}

/* ---------- onglet « Aujourd'hui » ---------- */

/** Tout ce que l'écran du jour affiche, calculé à partir de l'état et du brouillon. */
export function todayModel(st, draft, editingId) {
  const P = C.paramsFrom(st.settings);
  const date = C.isDate(draft.date) ? draft.date : C.todayStr();
  const key = C.monthKey(date);
  const sum = C.monthSummary(st.entries, key, P, editingId);
  const before = sum.used;
  const day = C.computeDay(draft, P);
  const pb = C.parseBalance(draft.solde);
  const sim = day.valid;
  const total = before + (sim ? day.quota : 0);
  const remaining = P.max - total;
  const forecast = sim && pb.val != null ? pb.val + day.delta : null;
  const lim = C.limits(draft, P, P.max - before);
  const dup = st.entries.find((e) => e.date === date && e.id !== editingId) || null;
  return { P, date, key, before, day, pb, sim, total, remaining, forecast, lim, dup, canSubmit: sim && pb.val != null && C.isDate(draft.date) };
}

function ringStyle(m) {
  const { P, before, total } = m;
  const scale = Math.max(P.max, total, before);
  const base = Math.min(before, P.max);
  const simEnd = Math.min(total, P.max);
  const c1 = (base / scale) * 100;
  const c2 = Math.max(c1, (simEnd / scale) * 100);
  const redOn = total > P.max || before > P.max;
  const c3 = redOn ? Math.max(c2, (Math.max(total, before) / scale) * 100) : c2;
  const redStart = redOn ? Math.max(c2, (P.max / scale) * 100) : c2;
  return {
    bg: `background:conic-gradient(from 0deg,#0A4F4F 0 ${c1}%,#3AA6A0 ${c1}% ${c2}%,#E3F3F1 ${c2}% ${redStart}%,#B3261E ${redStart}% ${c3}%,#E3F3F1 ${c3}% 100%)`,
    tick: scale > P.max ? `transform:rotate(${(P.max / scale) * 360}deg)` : null,
  };
}

export function quotaCard(m) {
  const { P, before, day, sim, remaining } = m;
  const r = ringStyle(m);
  const over = remaining < 0;
  const low = !over && remaining <= 30 && sim;
  return `<div class="eyebrow" style="color:#0B6B6A">${svg('clock', 'i s')}Quota plages fixes · ${esc(C.MOIS[Number(m.key.slice(5)) - 1])}</div>
  <div class="qwrap">
    <div class="ring" style="${r.bg}">${r.tick ? `<div class="tick" style="${r.tick}"><i></i></div>` : ''}
      <div class="ring-hole">
        <div class="big" style="${over ? 'color:#B3261E' : ''}">${over ? C.MINUS + -remaining + ' min' : remaining + ' min'}</div>
        <div class="small" style="${over ? 'color:#B3261E;font-weight:700' : ''}">${over ? 'de dépassement' : sim ? 'restantes après ce jour' : 'restantes'}</div>
      </div>
    </div>
    <div class="rows">
      <div class="row"><span>Déjà consommé</span><b>${C.qf(before)}</b></div>
      ${sim ? `<div class="row hl"><span>Ce jour (simulation)</span><b>+ ${C.qf(day.quota)}</b></div>
      <div class="row total"><span>Total après ce jour</span><b>${C.qf(m.total)}</b></div>` : ''}
      <div class="row"><span>Quota du mois</span><b>${C.qf(P.max)}</b></div>
    </div>
  </div>
  ${over ? `<div class="alert" role="alert">${svg('alert')}<span>Dépassement de ${C.dur(-remaining)} : votre quota mensuel ${sim ? 'serait dépassé' : 'est dépassé'}.</span></div>` : ''}
  ${low ? `<div class="warnb">${svg('alert')}<span>Quota presque épuisé : il ne resterait que ${C.dur(remaining)}.</span></div>` : ''}`;
}

export function overtimeCard(m) {
  const { P, day, sim, pb, forecast } = m;
  const hasBal = pb.val != null;
  let big = '—';
  let caption = 'Saisissez votre solde actuel pour voir le prévisionnel.';
  if (hasBal && sim) {
    big = C.bal(forecast);
    caption = 'Solde prévisionnel après votre départ';
  } else if (hasBal) {
    big = C.bal(pb.val);
    caption = 'Solde actuel, en attente de vos horaires';
  } else if (sim) {
    big = C.sgn(day.delta);
    caption = 'Écart du jour. Saisissez votre solde pour le prévisionnel.';
  }
  const neg = (sim && hasBal && forecast < 0) || (!sim && hasBal && pb.val < 0);
  const dStyle = day.delta < 0 ? 'background:#FDF0D9;color:#6B3F00' : day.delta > 0 ? 'background:#E3F3F1;color:#0A4F4F' : 'background:#F0EDE5;color:#3E464E';
  const scale = Math.max(P.daily, day.worked);
  return `<div class="eyebrow" style="color:#4A3FB0;justify-content:space-between">
    <span style="display:flex;align-items:center;gap:8px">${svg('trend', 'i s')}Heures supplémentaires</span>
    ${neg ? `<span class="chip" style="background:#FCE8E6;color:#8E1A12">${svg('alert', 'i s')}Solde négatif</span>` : ''}
  </div>
  <div class="otbig" style="color:${neg ? '#B3261E' : '#2E2680'}">${big}</div>
  <div class="small" style="margin-bottom:12px">${caption}</div>
  ${
    sim
      ? `<div class="eq"><span>${hasBal ? C.bal(pb.val) : 'Solde ?'}</span><span class="chip" style="${dStyle}">${C.sgn(day.delta)}</span><span>=</span><b>${big}</b></div>
  <div class="bar" aria-hidden="true"><div class="fill" style="width:${(day.worked / scale) * 100}%"></div><div class="mark" style="left:${(P.daily / scale) * 100}%"></div></div>
  <div class="barlbl"><span>Travaillé : <b style="color:#1B1F23">${C.hm(day.worked)}</b></span><span>Objectif : <b style="color:#1B1F23">${C.hm(P.daily)}</b></span></div>`
      : `<div class="small">Renseignez les quatre horaires pour voir l'écart avec les ${C.hm(P.daily)} obligatoires.</div>`
  }`;
}

export function friseCard(m, draft) {
  const { P, day } = m;
  const tm = C.toMin;
  const A = tm(draft.arrive), LO = tm(draft.lunchOut), LI = tm(draft.lunchIn), D = tm(draft.depart);
  const pts = [A, LO, LI, D].filter((v) => v != null).concat([P.r1[0], P.r1[1], P.r2[0], P.r2[1]]);
  const start = Math.min(7 * 60, Math.floor(Math.min(...pts) / 60) * 60);
  const end = Math.max(18 * 60, Math.ceil(Math.max(...pts) / 60) * 60);
  const span = end - start;
  const pos = (a, b) => `left:${((a - start) / span) * 100}%;width:${((b - a) / span) * 100}%`;
  const bands = [P.r1, P.r2].map((r) => `<div class="band" style="${pos(r[0], r[1])}"><span>${C.hm(r[0])}–${C.hm(r[1])}</span></div>`).join('');
  const worked = [];
  if (A != null && LO != null && A < LO) worked.push([A, LO]);
  if (LI != null && D != null && LI < D) worked.push([LI, D]);
  const workedHtml = worked.map((w) => `<div class="wk" style="${pos(w[0], w[1])}">${C.hm(w[1] - w[0])}</div>`).join('');
  const gaps = C.quotaGaps(day, P);
  const gapsHtml = gaps.map((g) => `<div class="cs" style="${pos(g[0], g[1])}"></div>`).join('');
  const chips = gaps
    .map((g, i) => `<span class="chipq" style="left:${(((g[0] + g[1]) / 2 - start) / span) * 100}%;top:${i % 2 ? 18 : 0}px">${C.MINUS}${g[1] - g[0]} min</span>`)
    .join('');
  let ticks = '';
  for (let h = start / 60; h <= end / 60; h++) ticks += `<span class="${h % 2 ? 'odd' : ''}" style="left:${((h * 60 - start) / span) * 100}%">${h}h</span>`;
  const alt = `Frise de la journée de ${C.hm(start)} à ${C.hm(end)}` + (day.valid ? ` : ${C.dur(day.worked)} travaillées, ${C.dur(day.quota)} décomptées du quota.` : '.');

  let refs;
  if (m.lim) {
    const q = m.lim.quota;
    const o = m.lim.overtime;
    let qT, qTitle, qText, qBtn = false;
    if (!q.ok) {
      qT = '—';
      qTitle = "Quota dépassé quelle que soit l'heure";
      qText = `Même en partant après la fin de la plage, il manquerait ${q.over} min (à cause des horaires du matin et de la pause).`;
    } else if (q.any) {
      qT = 'Libre';
      qTitle = 'Aucune contrainte de quota';
      qText = `Il vous reste ${C.dur(q.remainingBefore)} : vous pouvez partir à n'importe quelle heure.`;
    } else {
      qT = C.hm(q.t);
      qTitle = `Partir à ${C.hm(q.t)} ou après`;
      qText = `pour ne pas dépasser le quota (il vous reste ${C.dur(q.remainingBefore)} avant ce jour).`;
      qBtn = true;
    }
    let oT, oTitle, oText, oBtn = false;
    if (o.now) {
      oT = 'Déjà';
      oTitle = 'Objectif atteint dès le retour';
      oText = `Votre matinée couvre déjà les ${C.hm(P.daily)} obligatoires.`;
    } else {
      oT = C.hm(o.t);
      oTitle = `Partir à ${C.hm(o.t)} ou après`;
      oText = `pour ne pas toucher à vos heures supplémentaires (${C.hm(P.daily)} travaillées).`;
      oBtn = true;
    }
    refs = `<div class="ref q"><div class="t">${qT}</div><div class="d"><b>${esc(qTitle)}</b>${esc(qText)}</div>${qBtn ? '<button data-act="apply-q">Appliquer</button>' : ''}</div>
    <div class="ref o"><div class="t">${oT}</div><div class="d"><b>${esc(oTitle)}</b>${esc(oText)}</div>${oBtn ? '<button data-act="apply-o">Appliquer</button>' : ''}</div>`;
  } else {
    refs = `<div class="soon">Renseignez l'arrivée, le départ déjeuner et le retour : l'application vous indiquera l'heure de départ limite pour votre quota et pour vos heures supplémentaires.</div>`;
  }
  return `<div class="chead"><h2 class="ctitle">Votre journée en un coup d'œil</h2></div>
  <div class="frise">
    <div class="chips">${chips}</div>
    <div class="track" role="img" aria-label="${esc(alt)}">${bands}${gapsHtml}${workedHtml}</div>
    <div class="axis" aria-hidden="true">${ticks}</div>
  </div>
  <div class="legend">
    <div><span class="sw w"></span>Temps travaillé</div>
    <div><span class="sw p"></span>Plage horaire fixe</div>
    <div><span class="sw c"></span>Minutes décomptées du quota</div>
  </div>
  <div class="refs">${refs}</div>`;
}

/** Partie dynamique du formulaire : erreurs, confirmation, bouton de validation. */
export function formDynamic(m, draft, editingId, confirm, editedEntry) {
  const { day, pb, canSubmit } = m;
  const over = Math.max(0, m.total - m.P.max);
  let html = '';
  if (pb.bad) html += `<div class="err" role="alert"><span>Solde : format non reconnu. Exemples : 4h30, 4:30, -0h45.</span></div>`;
  if (day.error) html += `<div class="err" role="alert">${svg('alert', 'i s')}<span>${esc(day.error)}</span></div>`;
  let label = editingId ? 'Enregistrer les modifications' : 'Valider la journée';
  if (canSubmit && over > 0) label = 'Valider malgré le dépassement';
  if (day.valid && pb.val == null) label = 'Renseignez votre solde pour valider';
  if (confirm && canSubmit) {
    html += `<div class="confirm" role="alertdialog" aria-label="Confirmation">
      ${confirm.over ? `<p>Cette journée dépasse votre quota de ${C.dur(over)}. L'enregistrer quand même ?</p>` : ''}
      ${confirm.dup ? `<p>Une utilisation existe déjà le ${C.dm(m.date)}. Elle sera remplacée.</p>` : ''}
      <div class="btnrow"><button class="btn ghost sm" style="flex:1" data-act="confirm-cancel">Annuler</button><button class="btn bad sm" style="flex:1" data-act="confirm-ok">Confirmer</button></div>
    </div>`;
  } else {
    html += `<div style="margin-top:18px"><button class="btn pri" data-act="submit" ${canSubmit ? '' : 'disabled'}>${svg('check')}${label}</button></div>`;
  }
  html += `<div style="display:flex;justify-content:flex-end;margin-top:6px"><button class="lnk" style="color:#3E464E" data-act="clear">Tout effacer</button></div>`;
  return html;
}

export function formTop(editingId, editedEntry) {
  if (!editingId || !editedEntry) return '';
  return `<div class="editban"><span>Vous modifiez l'utilisation du ${C.dm(editedEntry.date)}</span><button class="lnk" data-act="cancel-edit">Annuler</button></div>`;
}

export function notices({ backupDue, lastExportAt, error, storeStatus, mode, dismissedBackup }) {
  let h = '';
  if (error) h += `<div class="notice bad" role="alert">${svg('alert')}<span class="t">${esc(error.message)}</span><button class="btn ghost sm" data-act="error-close">Fermer</button></div>`;
  if (mode === 'local') {
    h += `<div class="notice info" role="status"><span class="t"><b>Mode local :</b> vos données restent sur cet appareil et ne sont pas synchronisées. La synchronisation s'active une fois Firebase configuré.</span></div>`;
  }
  if (backupDue && !dismissedBackup) {
    const when = lastExportAt ? `Dernière sauvegarde : il y a ${C.daysSince(lastExportAt)} jour${C.daysSince(lastExportAt) > 1 ? 's' : ''}.` : "Vous n'avez encore jamais sauvegardé vos données.";
    h += `<div class="notice warn" role="status">${svg('download')}<span class="t">Pensez à sauvegarder vos données. ${when}</span><button class="btn pri sm" data-act="backup-now">Sauvegarder</button><button class="btn ghost sm" data-act="backup-later">Plus tard</button></div>`;
  }
  return h;
}

export function todayHtml(m, draft, editingId, confirm, editedEntry, noticeCtx, last) {
  const hint = last
    ? `<div class="hint">Dernier solde enregistré : <b>${C.bal(last.value)}</b> (${C.dm(last.date)}), à titre indicatif. À ressaisir chaque fois.</div>`
    : '';
  return `<h1 class="h1">${esc(C.dateLong(m.date))}</h1>
  <div class="notices" id="z-notices">${notices(noticeCtx)}</div>
  <div class="counters">
    <article class="card" id="z-quota" aria-label="Quota des plages fixes">${quotaCard(m)}</article>
    <article class="card" id="z-ot" aria-label="Heures supplémentaires">${overtimeCard(m)}</article>
  </div>
  <div class="work">
    <article class="card form">
      <div id="z-formtop">${formTop(editingId, editedEntry)}</div>
      <div class="chead" style="margin-bottom:0">
        <h2 class="ctitle">Ma journée</h2>
        <div class="dateinp"><label class="sr-only" for="f-date">Date de la journée</label><input class="inp" id="f-date" type="date" data-bind="date" value="${esc(draft.date)}"></div>
      </div>
      <div class="fields">
        <div class="full">
          <label class="lbl" for="f-solde">Solde actuel d'heures supplémentaires</label>
          <input class="inp big2" id="f-solde" type="text" inputmode="text" autocomplete="off" autocapitalize="none" placeholder="ex. 4h30" data-bind="solde" value="${esc(draft.solde)}">
          ${hint}
        </div>
        <div><label class="lbl" for="f-arr">Arrivée</label><input class="inp big2" id="f-arr" type="time" data-bind="arrive" value="${esc(draft.arrive)}"></div>
        <div><label class="lbl" for="f-lo">Départ déjeuner</label><input class="inp big2" id="f-lo" type="time" data-bind="lunchOut" value="${esc(draft.lunchOut)}"></div>
        <div><label class="lbl" for="f-li">Retour</label><input class="inp big2" id="f-li" type="time" data-bind="lunchIn" value="${esc(draft.lunchIn)}"></div>
        <div><label class="lbl" for="f-dep">Départ envisagé</label><input class="inp big2" id="f-dep" type="time" data-bind="depart" value="${esc(draft.depart)}"></div>
        <div class="full stepper">
          <button class="sbtn wide" data-act="dep-minus" aria-label="Partir 5 minutes plus tôt">${svg('minus')}5 min</button>
          <button class="sbtn wide" data-act="dep-plus" aria-label="Partir 5 minutes plus tard">${svg('plus')}5 min</button>
        </div>
      </div>
      <div id="z-formdyn">${formDynamic(m, draft, editingId, confirm, editedEntry)}</div>
      <div class="hint">Une simulation ne modifie jamais vos compteurs : seul « Valider » enregistre.</div>
    </article>
    <article class="card" id="z-frise">${friseCard(m, draft)}</article>
  </div>`;
}

/* ---------- onglet « Historique » ---------- */

export function historyHtml(st, key, ui) {
  const P = C.paramsFrom(st.settings);
  const sum = C.monthSummary(st.entries, key, P);
  const rem = sum.remaining;
  const over = rem < 0;
  const rows = sum.rows
    .map(({ entry: e, cumul }) => {
      const isH = e.mode === 'hours';
      const editingManual = ui.manualId === e.id;
      const confirming = ui.delId === e.id;
      return `<div class="entry">
      <div><div class="edate">${esc(C.dateShort(e.date))}</div>${isH ? '' : '<span class="etag">Saisie manuelle</span>'}</div>
      <div class="emain">
        ${
          editingManual
            ? `<div style="display:flex;gap:8px;align-items:center"><label class="small" for="m-edit">Minutes</label><input class="inp" id="m-edit" style="width:96px" type="text" inputmode="numeric" data-bind="manualVal" value="${esc(ui.manualVal)}"></div>`
            : `<div class="emin">${C.qf(e.quota)}</div><div class="ecum">Cumul du mois : ${C.qf(cumul)}</div>
        ${isH ? `<div class="ecum">${C.hm(C.toMin(e.arrive))} · ${C.hm(C.toMin(e.lunchOut))} → ${C.hm(C.toMin(e.lunchIn))} · ${C.hm(C.toMin(e.depart))}</div><div class="eot">Heures sup. ${C.sgn(e.delta)}${e.soldeAfter != null ? ' · solde ' + C.bal(e.soldeAfter) : ''}</div>` : ''}`
        }
      </div>
      <div class="eacts">
        ${editingManual ? `<button class="btn ghost sm" data-act="manual-cancel">Annuler</button><button class="btn pri sm" data-act="manual-save" data-id="${e.id}">Enregistrer</button>` : ''}
        ${confirming ? `<span class="small" style="margin-right:4px">Supprimer ?</span><button class="btn ghost sm" data-act="del-no">Non</button><button class="btn bad sm" data-act="del-yes" data-id="${e.id}">Oui</button>` : ''}
        ${!editingManual && !confirming ? `<button class="ib" data-act="h-edit" data-id="${e.id}" aria-label="Modifier cette utilisation">${svg('pencil')}</button><button class="ib bad" data-act="h-del" data-id="${e.id}" aria-label="Supprimer cette utilisation">${svg('trash')}</button>` : ''}
      </div>
    </div>`;
    })
    .join('');
  const noData = st.entries.length === 0;
  return `<div class="chead" style="margin-top:6px">
    <h1 class="h1" style="margin:0">Historique</h1>
    <div class="mnav">
      <button class="mbtn" data-act="m-prev" aria-label="Mois précédent">${svg('chevL')}</button>
      <div class="mlabel">${esc(C.monthLabel(key))}</div>
      <button class="mbtn" data-act="m-next" aria-label="Mois suivant">${svg('chevR')}</button>
    </div>
  </div>
  <article class="card"><div class="hsum">
    <div><div class="eyebrow" style="color:#0B6B6A">Quota du mois</div>
      <div class="pbar"><i style="width:${Math.min(100, (sum.used / P.max) * 100)}%${over ? ';background:#B3261E' : ''}"></i></div>
      <div class="small">${sum.count} utilisation${sum.count > 1 ? 's' : ''} · ${C.qf(sum.used)} sur ${C.qf(P.max)}</div></div>
    <div style="text-align:right"><div class="big" style="color:${over ? '#B3261E' : '#0A4F4F'}">${over ? C.MINUS + -rem : rem} min</div><div class="small">${over ? 'de dépassement' : 'restantes'}</div></div>
  </div></article>
  ${
    sum.count === 0
      ? `<div class="empty">${
          noData && st.status === 'synced'
            ? "Aucune utilisation enregistrée. Si vous avez une sauvegarde, restaurez-la depuis l'onglet Données."
            : `Aucune utilisation en ${esc(C.monthLabel(key))}. Quota intact : ${C.qf(P.max)}.`
        }</div>`
      : ''
  }
  <div class="list">${rows}</div>
  <div class="hint" style="margin-top:14px">Le total du mois est toujours recalculé à partir des lignes : corriger ou supprimer une ligne met tout à jour. Le quota repart à ${C.qf(P.max)} au changement de mois, sans effacer les mois précédents.</div>`;
}

/* ---------- onglet « Données » ---------- */

const SYNC_TEXT = {
  local: 'Les données restent sur cet appareil (synchronisation non configurée).',
  connecting: 'Connexion au serveur en cours…',
  synced: 'Vos données sont à jour sur le serveur et sur cet appareil.',
  pending: "Des modifications sont en cours d'envoi au serveur.",
  offline: 'Hors ligne : vos modifications sont conservées sur cet appareil et seront envoyées au retour de la connexion.',
};

export function dataHtml(st, ui, ctx) {
  const s = st.settings;
  const f = ui.sform;
  const last = s.lastExportAt ? new Date(s.lastExportAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : 'jamais';
  return `<h1 class="h1" style="margin-top:6px">Données</h1>
  <div class="grid2" style="align-items:start">
    <div class="stack">
      <article class="card">
        <div class="chead" style="margin-bottom:10px"><h2 class="ctitle">Sauvegarde et export</h2></div>
        <div class="stack">
          <button class="btn ghost" data-act="export-json">${svg('download')}Exporter une sauvegarde (JSON)</button>
          <button class="btn ghost" data-act="restore-pick">${svg('upload')}Restaurer une sauvegarde</button>
          <button class="btn ghost" data-act="export-csv">${svg('download')}Exporter l'historique (CSV, pour un tableur)</button>
        </div>
        <input type="file" id="restore-file" accept=".json,application/json" class="hidden" aria-label="Fichier de sauvegarde">
        <div class="kv" style="margin-top:12px"><span>Dernière sauvegarde</span><b>${esc(last)}</b></div>
        <div class="hint">Les sauvegardes automatiques du serveur sont payantes chez Google : l'application vous rappelle donc de sauvegarder vous-même, au moins une fois par mois.</div>
      </article>
      <article class="card">
        <div class="chead" style="margin-bottom:10px"><h2 class="ctitle">Synchronisation</h2>${syncBadge(st.status)}</div>
        <div class="small" style="margin-bottom:10px">${esc(SYNC_TEXT[st.status] || '')}</div>
        ${ctx.email ? `<div class="kv"><span>Compte</span><b>${esc(ctx.email)}</b></div>` : ''}
        ${ctx.mode === 'cloud' ? `<div style="margin-top:12px"><button class="btn ghost" data-act="sign-out">${svg('logout')}Se déconnecter</button></div>` : ''}
      </article>
    </div>
    <article class="card">
      <div class="chead" style="margin-bottom:6px"><h2 class="ctitle">Paramètres</h2></div>
      <div class="small">Modifiables si vos règles changent un jour. Les utilisations déjà enregistrées gardent leurs valeurs d'origine.</div>
      <div class="pgrid">
        <div style="grid-column:1/-1"><label class="lbl" for="p-q">Quota mensuel (minutes)</label><input class="inp" id="p-q" type="text" inputmode="numeric" data-set="quotaMax" value="${esc(f.quotaMax)}"></div>
        <div><label class="lbl" for="p-1s">Plage du matin : début</label><input class="inp" id="p-1s" type="time" data-set="r1s" value="${esc(f.r1s)}"></div>
        <div><label class="lbl" for="p-1e">Plage du matin : fin</label><input class="inp" id="p-1e" type="time" data-set="r1e" value="${esc(f.r1e)}"></div>
        <div><label class="lbl" for="p-2s">Plage de l'après-midi : début</label><input class="inp" id="p-2s" type="time" data-set="r2s" value="${esc(f.r2s)}"></div>
        <div><label class="lbl" for="p-2e">Plage de l'après-midi : fin</label><input class="inp" id="p-2e" type="time" data-set="r2e" value="${esc(f.r2e)}"></div>
        <div style="grid-column:1/-1"><label class="lbl" for="p-d">Durée de travail quotidienne</label><input class="inp" id="p-d" type="time" data-set="daily" value="${esc(f.daily)}"></div>
      </div>
      ${ui.sformError ? `<div class="err" role="alert">${svg('alert', 'i s')}<span>${esc(ui.sformError)}</span></div>` : ''}
      <div class="btnrow" style="margin-top:16px"><button class="btn ghost" data-act="settings-default">Valeurs par défaut</button><button class="btn pri" data-act="settings-save">Enregistrer</button></div>
    </article>
  </div>
  <div class="about">Suivi horaire · version ${esc(ctx.version)}</div>`;
}

/* ---------- fenêtres de dialogue ---------- */

export function restoreDialog(r) {
  const d = r.diff;
  const when = r.parsed.exportedAt ? new Date(r.parsed.exportedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : 'date inconnue';
  if (r.step === 'replace') {
    return `<div class="overlay"><div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t">
    <h2 id="dlg-t">Remplacer toutes les données ?</h2>
    <p>Les <b>${d.onlyHere}</b> utilisation${d.onlyHere > 1 ? 's' : ''} présente${d.onlyHere > 1 ? 's' : ''} ici mais absente${d.onlyHere > 1 ? 's' : ''} du fichier seront supprimées, et vos paramètres seront remplacés par ceux du fichier.</p>
    <p>Une sauvegarde de vos données actuelles sera d'abord proposée en téléchargement.</p>
    <div class="btnrow"><button class="btn ghost" data-act="restore-cancel">Annuler</button><button class="btn bad" data-act="restore-replace-yes">Remplacer</button></div></div></div>`;
  }
  return `<div class="overlay"><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-t">
    <h2 id="dlg-t">Restaurer cette sauvegarde ?</h2>
    <p>Fichier du ${esc(when)} : <b>${r.parsed.entries.length}</b> utilisation${r.parsed.entries.length > 1 ? 's' : ''}.</p>
    <ul><li>${d.added} nouvelle${d.added > 1 ? 's' : ''} (absente${d.added > 1 ? 's' : ''} ici)</li><li>${d.changed} différente${d.changed > 1 ? 's' : ''} de celle${d.changed > 1 ? 's' : ''} d'ici</li><li>${d.identical} identique${d.identical > 1 ? 's' : ''}</li><li>${d.onlyHere} présente${d.onlyHere > 1 ? 's' : ''} ici seulement</li></ul>
    ${r.parsed.rejected ? `<p style="color:#8E1A12">${r.parsed.rejected} ligne${r.parsed.rejected > 1 ? 's' : ''} invalide${r.parsed.rejected > 1 ? 's ont été ignorées' : ' a été ignorée'}.</p>` : ''}
    <p><b>Fusionner</b> (recommandé) ajoute ce qui manque et garde, en cas de différence, la version modifiée le plus récemment. Rien n'est supprimé.</p>
    <div class="btnrow"><button class="btn ghost" data-act="restore-cancel">Annuler</button><button class="btn ghost" data-act="restore-replace">Remplacer tout…</button><button class="btn pri" data-act="restore-merge">Fusionner</button></div></div></div>`;
}

export function signOutDialog(busy, error) {
  return `<div class="overlay"><div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t">
    <h2 id="dlg-t">Se déconnecter ?</h2>
    <p>La copie des données conservée sur cet appareil sera effacée. Vos données restent sur le serveur, et vous les retrouverez en vous reconnectant (connexion Internet nécessaire).</p>
    ${error ? `<p style="color:#8E1A12;font-weight:600">${esc(error)}</p>` : ''}
    <div class="btnrow"><button class="btn ghost" data-act="dialog-close" ${busy ? 'disabled' : ''}>Annuler</button><button class="btn bad" data-act="sign-out-yes" ${busy ? 'disabled' : ''}>${busy ? 'Déconnexion…' : 'Se déconnecter'}</button></div></div></div>`;
}

export function toastHtml(t) {
  if (!t) return '';
  return `<div class="toast" role="status"><span>${esc(t.msg)}</span>${t.kind === 'undo' ? '<button data-act="toast-undo">Annuler</button>' : ''}${t.kind === 'hist' ? '<button data-act="toast-hist">Voir l\'historique</button>' : ''}</div>`;
}
