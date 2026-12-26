"use strict";
// calendrier public en lecture seule (rendu repris du panel)
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

const paris = (opts) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", ...opts });
const fmtDate = (ts) => paris({ weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(ts));
const fmtDur = (min) => { const hh = Math.floor(min / 60), m = min % 60; return hh ? (m ? `${hh}h${String(m).padStart(2, "0")}` : `${hh}h`) : `${m} min`; };

// mini-markdown Discord (**gras**, *italique*, `code`, ~~barré~~) sur du texte déjà échappé
function md(text) {
  const frag = document.createDocumentFragment();
  const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|__[^_\n]+__)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) frag.append(text.slice(last, m.index));
    const tok = m[0];
    let el;
    if (tok.startsWith("`")) el = h("code", { text: tok.slice(1, -1) });
    else if (tok.startsWith("**")) el = h("strong", { text: tok.slice(2, -2) });
    else if (tok.startsWith("~~")) el = h("s", { text: tok.slice(2, -2) });
    else if (tok.startsWith("__")) el = h("u", { text: tok.slice(2, -2) });
    else el = h("em", { text: tok.slice(1, -1) });
    frag.append(el);
    last = m.index + tok.length;
  }
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}

const MONTH_NAMES = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];
const WEEK_DAYS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];
const FULL_WEEK_DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

const pad2 = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
const fromKey = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const addDays = (d, n) => new Date(d.getTime() + n * 86400000); // dates « à plat » en UTC : pas de piège d'heure d'été
const mondayOf = (d) => addDays(d, -((d.getUTCDay() + 6) % 7));
const rangeLabel = (monday) => {
  const sunday = addDays(monday, 6);
  return `${pad2(monday.getUTCDate())}/${pad2(monday.getUTCMonth() + 1)} → ${pad2(sunday.getUTCDate())}/${pad2(sunday.getUTCMonth() + 1)}/${sunday.getUTCFullYear()}`;
};

const parisDayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });
const parisKey = (ts) => { const o = {}; for (const p of parisDayFmt.formatToParts(new Date(ts))) o[p.type] = p.value; return `${o.year}-${o.month}-${o.day}`; };
const fmtHM = (ts) => paris({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ts)).replace(":", "h");

function isoWeekNumber(d) {
  const thu = addDays(d, 3 - ((d.getUTCDay() + 6) % 7));
  const jan4 = new Date(Date.UTC(thu.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((thu - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
}

const root = document.getElementById("embed");
const token = location.pathname.split("/")[2];
const today = fromKey(parisKey(Date.now()));
let y = today.getUTCFullYear(), m = today.getUTCMonth() + 1;
let sel = dayKey(mondayOf(today)), sessions = [], error = "", seq = 0;

async function load() {
  const mine = ++seq;
  try {
    const res = await fetch(`/embed/${token}/data?year=${y}&month=${m}`);
    const data = await res.json();
    if (mine !== seq) return;
    error = res.ok ? "" : data.error;
    sessions = res.ok ? data.sessions : [];
  } catch {
    if (mine !== seq) return;
    error = "Calendrier momentanément indisponible";
  }
  draw();
}

function go(delta) {
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  y = d.getUTCFullYear(); m = d.getUTCMonth() + 1; sel = null; sessions = [];
  load();
}

function draw() {
  const head = h("div", { class: "cal-head" },
    h("button", { class: "btn small", onclick: () => go(-1) }, "‹"),
    h("h3", { text: `${MONTH_NAMES[m - 1]} ${y}` }),
    h("button", { class: "btn small", onclick: () => go(1) }, "›"));
  const grid = h("div", { class: "cal" },
    h("div", { class: "cal-row cal-dow" }, h("span"), WEEK_DAYS.map((n) => h("span", { text: n }))));

  const last = new Date(Date.UTC(y, m, 0));
  for (let mon = mondayOf(new Date(Date.UTC(y, m - 1, 1))); mon <= last; mon = addDays(mon, 7)) {
    const mk = dayKey(mon), pick = () => { sel = mk; draw(); };
    const row = h("div", { class: `cal-row${mk === sel ? " sel" : ""}` },
      h("button", { class: "cal-wk", onclick: pick }, `S${isoWeekNumber(mon)}`));
    for (let i = 0; i < 7; i++) {
      const day = addDays(mon, i), k = dayKey(day);
      const n = sessions.filter((s) => parisKey(s.startTs) === k).length;
      row.append(h("button", {
        class: `cal-day${day.getUTCMonth() + 1 !== m ? " other" : ""}${k === dayKey(today) ? " today" : ""}`, onclick: pick
      }, h("span", { text: day.getUTCDate() }), n ? h("em", { text: n }) : null));
    }
    grid.append(row);
  }

  const list = sessions.filter((s) => sel && dayKey(mondayOf(fromKey(parisKey(s.startTs)))) === sel);
  const items = list.map((s) => h("div", { class: "wk-sess" },
    h("div", { class: "wk-time" }, fmtDate(s.startTs).slice(0, -6).trim(),
      h("div", { class: "sub", text: `${fmtHM(s.startTs)} → ${fmtHM(s.startTs + s.durationMin * 60000)}` })),
    h("div", { class: "wk-body" },
      h("strong", { text: s.title }),
      h("div", { class: "sub", text: `${s.jdrName}${s.groupName ? ` · 👥 ${s.groupName}` : ""} · ${fmtDur(s.durationMin)}` }),
      s.description ? h("div", { class: "msg wk-desc" }, md(s.description)) : null)));
  const empty = error || (sel ? "Aucune session prévue cette semaine." : "Clique sur une semaine pour voir ses sessions.");

  root.replaceChildren(head, grid, h("div", { class: "wk-list" },
    items.length ? items : h("div", { class: "empty-state" }, empty)), exportBox);
}

// export .ics : sans case cochée = tous les JDR
const exportBox = h("details", {}, h("summary", { text: "📅 Ajouter à mon agenda (.ics)" }));
async function buildExport() {
  const res = await fetch(`/embed/${token}/filtres`);
  if (!res.ok) return;
  const picked = new Set();
  const url = () => `${location.origin}/embed/${token}/sessions.ics${picked.size ? `?s=${[...picked].join(",")}` : ""}`;
  const link = h("a", { class: "btn small", href: url() }, "Télécharger");
  const field = h("input", { readonly: true, value: url(), onclick: (e) => e.target.select() });
  const box = (value, label) => h("div", {}, h("label", {}, h("input", { type: "checkbox", onchange: (e) => {
    if (e.target.checked) picked.add(value); else picked.delete(value);
    link.href = field.value = url();
  } }), ` ${label}`));
  for (const j of await res.json()) {
    exportBox.append(j.groups.length
      ? h("div", {}, box(j.id, `${j.name} (tous les groupes)`), j.groups.map((g) => box(`${j.id}.${g.id}`, `↳ ${g.name}`)))
      : box(j.id, j.name));
  }
  exportBox.append(link, h("div", { class: "sub", text: "Pour une mise à jour automatique, abonne ton agenda à ce lien :" }), field);
}

load();
buildExport();
setInterval(load, 3600e3); // page laissée ouverte : actualisation chaque heure
