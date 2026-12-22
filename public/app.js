"use strict";
// ==================================================
// Panel web JDR — aucune dépendance. Tout le texte inséré passe par textContent (pas d'injection HTML).
// ==================================================
const $app = document.getElementById("app");
const state = { me: null, gid: null, ctx: null, overview: null, menu: null, section: null };

// ---------- utilitaires ----------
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

function toast(text, type = "") {
  const t = h("div", { class: `toast ${type}`, text });
  document.getElementById("toasts").append(t);
  setTimeout(() => t.remove(), 5000);
}

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: method === "GET" ? {} : { "Content-Type": "application/json", "X-Requested-With": "jdr-panel" },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch {}
  if (res.status === 401) { state.me = null; throw Object.assign(new Error("Non connecté"), { code: 401 }); }
  if (!res.ok) throw new Error(data?.error || `Erreur ${res.status}`);
  return data;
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

function renderMessages(messages, onForce) {
  const box = h("div", { class: "result" });
  let conflict = false;

  for (const m of messages) {
    if (m.content) {
      box.append(h("div", { class: "msg" }, md(m.content)));
      if (m.content.includes("Conflit de créneau")) conflict = true;
    }
    for (const e of m.embeds || []) {
      const card = h("div", { class: "embed", style: e.color != null ? `border-left-color:#${e.color.toString(16).padStart(6, "0")}` : null });
      if (e.title) card.append(h("div", { class: "et" }, md(e.title)));
      if (e.description) card.append(h("div", { class: "ed" }, md(e.description)));
      if (e.fields?.length) {
        card.append(h("div", { class: "ef" }, e.fields.map(f => h("div", {}, h("b", {}, md(f.name)), h("span", { class: "msg" }, md(f.value))))));
      }
      if (e.footer) card.append(h("div", { class: "foot", text: e.footer }));
      box.append(card);
    }
  }

  if (conflict && onForce) {
    box.append(h("div", { class: "actions" }, h("button", { class: "btn danger", onclick: onForce }, "⚠️ Valider quand même")));
  }
  return box;
}

// ---------- champ avec recherche (JDR, sessions, styles, membres…) ----------
function searchField(f, cmdName, getter) {
  const hidden = h("input", { type: "hidden" });
  const input = h("input", { type: "text", placeholder: "Rechercher…", autocomplete: "off" });
  const list = h("div", { class: "list" });
  const wrap = h("div", { class: "search" }, input, list);
  let timer, seq = 0;

  const close = () => list.classList.remove("open");
  const pick = (value, label) => { hidden.value = value; input.value = label; close(); if (wrap.onPick) wrap.onPick(value, label); };

  async function load() {
    const mine = ++seq;
    let items = [];
    try { items = await getter(input.value.trim()); } catch (err) { toast(err.message, "err"); }
    if (mine !== seq) return;

    list.replaceChildren(...(items.length
      ? items.map(it => h("div", { class: "opt", onmousedown: (ev) => { ev.preventDefault(); pick(it.value, it.name); } },
          it.avatar ? h("img", { src: it.avatar, alt: "" }) : null, it.name))
      : [h("div", { class: "empty", text: f.kind === "user" ? "Tape au moins 2 lettres du pseudo" : "Aucun résultat" })]));
    list.classList.add("open");
  }

  input.addEventListener("focus", load);
  input.addEventListener("blur", () => setTimeout(close, 120));
  input.addEventListener("input", () => {
    hidden.value = ""; // il faut choisir dans la liste
    clearTimeout(timer);
    timer = setTimeout(load, 250);
  });

  wrap.getValue = () => hidden.value;
  wrap.reset = () => { hidden.value = ""; input.value = ""; };
  wrap.setValue = (value, label) => { hidden.value = value || ""; input.value = value ? (label || "") : ""; };
  return wrap;
}

// ---------- formulaire d'une commande ----------
function buildField(f, cmdName) {
  const ctx = state.ctx;
  let control, getValue, reset = () => {}, setValue = () => {};

  switch (f.kind) {
    case "textarea": {
      control = h("textarea", { maxlength: f.maxLength || null });
      getValue = () => control.value;
      reset = () => { control.value = ""; };
      setValue = (v) => { control.value = v || ""; };
      break;
    }
    case "datetime": {
      control = h("input", { type: "datetime-local" });
      getValue = () => {
        const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(control.value);
        return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : ""; // format attendu par le bot : JJ/MM/AAAA HH:mm (heure de Paris)
      };
      reset = () => { control.value = ""; };
      setValue = (v) => { control.value = v || ""; }; // format datetime-local : AAAA-MM-JJTHH:mm
      break;
    }
    case "number": {
      control = h("input", { type: "number", min: f.min, max: f.max });
      getValue = () => control.value;
      reset = () => { control.value = ""; };
      setValue = (v) => { control.value = v ?? ""; };
      break;
    }
    case "boolean": {
      const box = h("input", { type: "checkbox" });
      control = h("label", { class: "check" }, box, f.label);
      getValue = () => (box.checked ? true : "");
      reset = () => { box.checked = false; };
      setValue = (v) => { box.checked = !!v; };
      return { el: h("div", { class: "field" }, control), getValue, reset, setValue, name: f.name, control };
    }
    case "select": {
      control = h("select", {}, h("option", { value: "" }, "— choisir —"), f.choices.map(c => h("option", { value: c.value }, c.name)));
      getValue = () => control.value;
      reset = () => { control.value = ""; };
      setValue = (v) => { control.value = v || ""; };
      break;
    }
    case "role": {
      control = h("select", {}, h("option", { value: "" }, "— choisir un rôle —"), ctx.roles.map(r => h("option", { value: r.id }, r.name)));
      getValue = () => control.value;
      reset = () => { control.value = ""; };
      setValue = (v) => { control.value = v || ""; };
      break;
    }
    case "channel": {
      const groups = new Map();
      for (const c of ctx.channels) {
        const k = c.parent || "Sans catégorie";
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(c);
      }
      control = h("select", {}, h("option", { value: "" }, "— choisir un salon —"),
        [...groups].map(([parent, chans]) => h("optgroup", { label: parent }, chans.map(c => h("option", { value: c.id }, `# ${c.name}`)))));
      getValue = () => control.value;
      reset = () => { control.value = ""; };
      setValue = (v) => { control.value = v || ""; };
      break;
    }
    case "user": {
      control = searchField(f, cmdName, async (q) => q.length < 2 ? [] : (await api(`/guilds/${state.gid}/members?q=${encodeURIComponent(q)}`)).members.map(m => ({ name: `${m.name} (@${m.username})`, value: m.id, avatar: m.avatar })));
      getValue = control.getValue; reset = control.reset; setValue = control.setValue;
      break;
    }
    case "autocomplete":
    case "session": {
      control = searchField(f, cmdName, async (q) => (await api(`/guilds/${state.gid}/autocomplete?command=${cmdName}&option=${f.name}&q=${encodeURIComponent(q)}${control.getCtx ? control.getCtx() : ""}`)).choices);
      getValue = control.getValue; reset = control.reset; setValue = control.setValue;
      break;
    }
    default: {
      control = h("input", { type: "text", maxlength: f.maxLength || null });
      getValue = () => control.value;
      reset = () => { control.value = ""; };
      setValue = (v) => { control.value = v || ""; };
    }
  }

  const label = f.kind === "datetime" ? "Date et heure (heure de Paris)" : f.label;
  const el = h("div", { class: "field" }, h("label", {}, label, f.required ? h("span", { class: "req" }, " *") : null), control);
  return { el, getValue, reset, setValue, name: f.name, control };
}

// Commandes de modification : le formulaire se remplit avec ce qui est déjà enregistré dès qu'on choisit le JDR / la session.
//   trigger : champ de choix qui déclenche le chargement
//   fields  : champs pré-remplis (seuls ceux que tu modifies sont envoyés)
//   clear   : valeur envoyée à la commande quand tu vides un champ pour l'effacer
const PREFILL = {
  jdr_profil: { trigger: "jdr", fields: ["style", "description"], clear: { description: "-" } },
  jdr_session_edit: { trigger: "id", fields: ["titre", "date", "duree", "description", "groupe"] }
};

function commandCard(name) {
  const cmd = state.ctx.commands[name];
  if (!cmd) return null;

  const fields = cmd.fields.map(f => buildField(f, name));
  const out = h("div");

  // champ « groupe » : sa liste dépend du JDR (ou de la session) choisi plus haut
  const fieldNamed = (n) => fields.find(f => f.name === n);
  const groupField = fieldNamed("groupe");
  if (groupField) {
    groupField.control.getCtx = () =>
      `&ctx_jdr=${encodeURIComponent(fieldNamed("jdr")?.getValue() || "")}&ctx_id=${encodeURIComponent(fieldNamed("id")?.getValue() || "")}`;
    const jdrField = fieldNamed("jdr");
    if (jdrField) jdrField.control.onPick = () => groupField.reset(); // autre JDR : autres groupes
  }

  const pre = PREFILL[name];
  const trigger = pre && fields.find(f => f.name === pre.trigger);
  const initial = {}; // valeurs enregistrées, pour n'envoyer que ce qui change
  let preSeq = 0;

  async function loadPrefill(key) {
    const mine = ++preSeq;
    const targets = fields.filter(f => pre.fields.includes(f.name));
    for (const k of Object.keys(initial)) delete initial[k];
    targets.forEach(f => f.reset());
    if (!key) return;

    try {
      const { values } = await api(`/guilds/${state.gid}/prefill?command=${name}&key=${encodeURIComponent(key)}`);
      if (mine !== preSeq) return; // un autre choix a été fait entre-temps
      for (const f of targets) {
        const v = values[f.name];
        if (v && typeof v === "object") f.setValue(v.value, v.label);
        else f.setValue(v ?? "");
        initial[f.name] = f.getValue();
      }
    } catch (err) {
      if (err.code === 401) return render();
      if (mine === preSeq) toast(err.message, "err");
    }
  }

  if (trigger) trigger.control.onPick = (value) => loadPrefill(value);
  const submit = h("button", { class: `btn ${cmd.danger ? "danger" : "primary"}`, type: "button" }, cmd.auto && !fields.length ? "🔄 Actualiser" : "Valider");

  async function run(extra = {}) {
    const values = { ...extra };
    for (const f of fields) {
      let v = f.getValue();

      if (pre && pre.fields.includes(f.name)) {
        const was = initial[f.name];
        if (was !== undefined && v === was) continue; // inchangé : on n'y touche pas
        if (was && v === "") {                         // champ vidé : effacement seulement là où c'est prévu
          if (pre.clear?.[f.name]) v = pre.clear[f.name];
          else continue;
        }
      }

      if (v !== "" && v !== undefined) values[f.name] = v;
    }

    if (cmd.danger && !confirm(`${cmd.label} — confirmer cette action ?`)) return;

    submit.disabled = true;
    try {
      const { messages } = await api(`/guilds/${state.gid}/run`, { method: "POST", body: { command: name, values } });
      out.replaceChildren(renderMessages(messages, cmd.fields.some(f => f.name === "forcer") ? () => run({ forcer: true }) : null));
      if (pre) {
        // modification réussie : on recharge les valeurs enregistrées (en cas d'erreur ou de conflit, la saisie est conservée)
        if (messages.some(m => /^✅/.test(m.content || ""))) {
          fields.filter(f => f.name !== pre.trigger && !pre.fields.includes(f.name)).forEach(f => f.reset());
          loadPrefill(trigger.getValue());
        }
      } else if (!cmd.auto) fields.forEach(f => f.reset());
      refreshOverview();
    } catch (err) {
      if (err.code === 401) return render();
      toast(err.message, "err");
    } finally {
      submit.disabled = false;
    }
  }

  submit.addEventListener("click", () => run());
  const card = h("div", { class: "card cmd" },
    h("h3", { text: cmd.label }),
    h("p", { class: "desc", text: cmd.description }),
    fields.map(f => f.el),
    h("div", { class: "actions" }, submit),
    out);

  if (cmd.auto) setTimeout(() => run(), 0); // consultation : s'affiche tout de suite
  return card;
}

// ---------- vues spéciales : liste des JDR / sessions ----------
async function refreshOverview() {
  try {
    state.overview = await api(`/guilds/${state.gid}/overview`);
    const spec = document.querySelector("[data-special]");
    if (spec) spec.replaceWith(...specialViews(spec.dataset.special));
  } catch {}
}

async function quickRun(command, values, okText) {
  try {
    const { messages } = await api(`/guilds/${state.gid}/run`, { method: "POST", body: { command, values } });
    const text = messages.map(m => m.content).filter(Boolean).join("\n");
    toast(text || okText, /^(❌|⛔|⚠️)/.test(text) ? "err" : "ok");
    await refreshOverview();
  } catch (err) { toast(err.message, "err"); }
}

function specialViews(which) {
  if (which === "__semaine") return [weekView()];

  const o = state.overview;
  const wrap = h("div", { "data-special": which });
  if (!o) { wrap.append(h("div", { class: "card cmd empty-state" }, "Chargement…")); return [wrap]; }

  if (which === "__jdrs") {
    const rows = o.jdrs.map(j => h("tr", {},
      h("td", { text: j.name }), h("td", { text: j.ownerName }),
      state.ctx.access.staff ? h("td", {}, h("button", { class: "btn danger small", onclick: () => {
        if (confirm(`Supprimer définitivement « ${j.name} » (salons, rôles et données) ?`)) quickRun("jdr_delete", { id: j.id }, "JDR supprimé");
      } }, "🗑 Supprimer")) : null));

    wrap.append(h("div", { class: "card cmd" }, h("h3", {}, "📜 Liste des JDR"),
      o.jdrs.length ? h("table", {}, h("tr", {}, h("th", {}, "JDR"), h("th", {}, "MJ principal"), h("th")), rows) : h("div", { class: "empty-state" }, "Aucun JDR")));
  } else {
    const rows = o.sessions.map(s => h("tr", {},
      h("td", { text: fmtDate(s.startTs) }),
      h("td", {}, h("strong", { text: s.title }), h("div", { class: "sub", text: `${s.jdrName}${s.groupName ? ` · 👥 ${s.groupName}` : ""} · ${fmtDur(s.durationMin)} · #${s.id}` })),
      h("td", {}, h("button", { class: "btn danger small", onclick: () => {
        if (confirm(`Supprimer la session « ${s.title} » ?`)) quickRun("jdr_session_del", { id: s.id }, "Session supprimée");
      } }, "🗑"))));

    wrap.append(h("div", { class: "card cmd" }, h("h3", {}, "🗓️ Sessions à venir"),
      o.sessions.length ? h("table", {}, h("tr", {}, h("th", {}, "Début"), h("th", {}, "Session"), h("th")), rows) : h("div", { class: "empty-state" }, "Aucune session à venir")));
  }
  return [wrap];
}

// ---------- vue « Semaine » : calendrier du mois, un clic sur une semaine affiche ses sessions ----------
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

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("Texte copié, prêt à coller dans Discord", "ok"); }
  catch { toast("Copie impossible sur ce navigateur", "err"); }
}

function weekView() {
  const root = h("div", { class: "card cmd weekcal" });
  const today = fromKey(parisKey(Date.now()));
  const todayKey = dayKey(today);

  let y = today.getUTCFullYear(), m = today.getUTCMonth() + 1; // on arrive sur le mois en cours…
  let sel = dayKey(mondayOf(today));                           // …avec la semaine en cours choisie
  let byDay = new Map();
  let limited = false; // vue MJ : descriptifs des autres JDR masqués
  let loading = true, seq = 0;

  // lundis des semaines affichées pour le mois
  function gridWeeks() {
    const first = new Date(Date.UTC(y, m - 1, 1));
    const last = new Date(Date.UTC(y, m, 0));
    const weeks = [];
    for (let mon = mondayOf(first); mon <= last; mon = addDays(mon, 7)) weeks.push(mon);
    return weeks;
  }

  async function load() {
    const mine = ++seq;
    loading = true;
    draw();
    try {
      const data = await api(`/guilds/${state.gid}/week?year=${y}&month=${m}`);
      if (mine !== seq) return; // un autre mois a été demandé entre-temps
      byDay = new Map();
      limited = !!data.limited;
      for (const s of data.sessions) {
        const k = parisKey(s.startTs);
        if (!byDay.has(k)) byDay.set(k, []);
        byDay.get(k).push(s);
      }
    } catch (err) {
      if (mine !== seq) return;
      if (err.code === 401) return render();
      byDay = new Map();
      toast(err.message, "err");
    }
    loading = false;
    draw();
  }

  function go(delta) {
    m += delta;
    if (m < 1) { m = 12; y--; }
    if (m > 12) { m = 1; y++; }

    // la semaine choisie reste affichée si elle est dans le nouveau mois, sinon on retombe sur la semaine en cours (si visible)
    const keys = gridWeeks().map(dayKey);
    if (!keys.includes(sel)) {
      const thisWeek = dayKey(mondayOf(today));
      sel = keys.includes(thisWeek) ? thisWeek : null;
    }
    load();
  }

  function goToday() {
    y = today.getUTCFullYear(); m = today.getUTCMonth() + 1;
    sel = dayKey(mondayOf(today));
    load();
  }

  function pick(mondayKey) { sel = mondayKey; draw(); }

  function sessionsOf(monday) {
    const list = [];
    for (let i = 0; i < 7; i++) list.push(...(byDay.get(dayKey(addDays(monday, i))) || []));
    return list.sort((a, b) => a.startTs - b.startTs);
  }

  function weekList() {
    if (!sel) return h("div", { class: "empty-state" }, "Clique sur une semaine (S50…) ou sur un jour pour voir ses sessions.");

    const monday = fromKey(sel);
    const list = sessionsOf(monday);
    const title = `Semaine ${isoWeekNumber(monday)} — ${rangeLabel(monday)}`;

    const head = h("div", { class: "wk-head" },
      h("div", {}, h("h3", { text: `📅 ${title}` }), h("div", { class: "sub", text: `${list.length} session(s) · heure de Paris` })),
      list.length ? h("button", { class: "btn small", onclick: () => copyText(weekText(title, list)) }, "📋 Copier pour Discord") : null);

    const note = limited ? h("div", { class: "sub", text: "Les descriptifs des JDR que tu ne gères pas ne sont pas affichés." }) : null;

    if (loading) return h("div", {}, head, h("div", { class: "empty-state" }, "Chargement…"));
    if (!list.length) return h("div", {}, head, h("div", { class: "empty-state" }, "Aucune session prévue cette semaine."));

    const days = [];
    let lastDay = null;
    for (const s of list) {
      const k = parisKey(s.startTs);
      if (k !== lastDay) {
        const d = fromKey(k);
        days.push(h("h4", { class: "wk-day", text: `${FULL_WEEK_DAYS[(d.getUTCDay() + 6) % 7]} ${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}` }));
        lastDay = k;
      }

      const end = s.startTs + s.durationMin * 60000;
      days.push(h("div", { class: "wk-sess" },
        h("div", { class: "wk-time" }, `${fmtHM(s.startTs)} → ${fmtHM(end)}`, parisKey(end) !== k ? h("small", { text: " (+1j)" }) : null),
        h("div", { class: "wk-body" },
          h("strong", { text: s.title }),
          h("div", { class: "sub", text: `${s.jdrName}${s.groupName ? ` · 👥 ${s.groupName}` : ""} · ${fmtDur(s.durationMin)} · #${s.id}` }),
          s.description ? h("div", { class: "msg wk-desc" }, md(s.description)) : null)));
    }

    return h("div", {}, head, note, days);
  }

  // même mise en forme que /jdr_session_semaine, à coller dans un salon d'annonces
  function weekText(title, list) {
    const blocks = list.map(s => {
      const d = fromKey(parisKey(s.startTs));
      const end = s.startTs + s.durationMin * 60000;
      return `**${FULL_WEEK_DAYS[(d.getUTCDay() + 6) % 7]} ${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)} · ${fmtHM(s.startTs)} → ${fmtHM(end)}${parisKey(end) !== parisKey(s.startTs) ? " (+1j)" : ""}**\n` +
        `**${s.title}** — *${s.jdrName}*${s.groupName ? ` · 👥 ${s.groupName}` : ""} \`#${s.id}\`` + (s.description ? `\n${s.description}` : "");
    });
    return [`📅 **${title}**`, ...blocks].join("\n\n");
  }

  function draw() {
    const head = h("div", { class: "cal-head" },
      h("button", { class: "btn small", title: "Mois précédent", onclick: () => go(-1) }, "‹"),
      h("h3", { text: `${MONTH_NAMES[m - 1]} ${y}` }),
      h("button", { class: "btn small", title: "Mois suivant", onclick: () => go(1) }, "›"),
      h("span", { class: "grow" }),
      h("button", { class: "btn small", onclick: goToday }, "Aujourd’hui"));

    const grid = h("div", { class: "cal" },
      h("div", { class: "cal-row cal-dow" }, h("span"), WEEK_DAYS.map(n => h("span", { text: n }))));

    for (const monday of gridWeeks()) {
      const mk = dayKey(monday);
      const row = h("div", { class: `cal-row${mk === sel ? " sel" : ""}` },
        h("button", { class: "cal-wk", title: "Voir les sessions de cette semaine", onclick: () => pick(mk) }, `S${isoWeekNumber(monday)}`));

      for (let i = 0; i < 7; i++) {
        const day = addDays(monday, i), k = dayKey(day), n = (byDay.get(k) || []).length;
        row.append(h("button", {
          class: `cal-day${day.getUTCMonth() + 1 !== m ? " other" : ""}${k === todayKey ? " today" : ""}`,
          title: n ? `${n} session(s)` : null,
          onclick: () => pick(mk)
        }, h("span", { text: day.getUTCDate() }), n ? h("em", { text: n }) : null));
      }
      grid.append(row);
    }

    root.replaceChildren(head, grid, h("div", { class: "wk-list" }, weekList()));
  }

  load();
  return root;
}

// ---------- accueil ----------
function homeView() {
  const o = state.overview;
  const box = h("div", { class: "card cmd" }, h("h3", {}, "🎭 Mes prochaines sessions"));
  if (!o) box.append(h("div", { class: "empty-state" }, "Chargement…"));
  else if (!o.mine.length) box.append(h("div", { class: "empty-state" }, "Aucune session à venir pour tes JDR."));
  else box.append(h("table", {}, o.mine.map(s => h("tr", {},
    h("td", { text: fmtDate(s.startTs) }),
    h("td", {}, h("strong", { text: s.title }), h("div", { class: "sub", text: `${s.jdrName}${s.groupName ? ` · 👥 ${s.groupName}` : ""} · ${fmtDur(s.durationMin)}` }))))));
  return [h("h1", {}, "Bienvenue"), h("p", { class: "sub" }, "Choisis une section dans le menu de gauche."), box];
}

// ---------- présentation du bot (écran de connexion et choix du serveur) ----------
const DISCORD_INVITE = "https://discord.gg/XT2nRmBYYx";
const BOT_INVITE = "https://discord.com/oauth2/authorize?client_id=1515749805639471195";

function discordLink(cls = "btn discord") {
  return h("a", { class: cls, href: DISCORD_INVITE, target: "_blank", rel: "noopener noreferrer" }, "💬 Rejoindre notre serveur Discord JDR");
}

function botIntro() {
  const feat = (icon, title, text) => h("div", { class: "feat" }, h("div", { class: "fi", text: icon }), h("strong", { text: title }), h("span", { text }));
  return h("section", { class: "intro" },
    h("img", { class: "banner", src: "/img/banniere.webp", alt: "JDR Creator, le bot Discord des jeux de rôle", width: "1400", height: "495" }),
    h("div", { class: "intro-body" },
      h("img", { class: "logo", src: "/img/logo.webp", alt: "", width: "96", height: "96" }),
      h("div", {},
        h("h1", { text: "JDR Creator" }),
        h("p", { class: "tagline", text: "Le bot Discord qui organise tes parties de jeu de rôle : JDR, sessions, annonces et lives Twitch." }))),
    h("div", { class: "feats" },
      feat("🎲", "JDR clés en main", "Création des salons et des rôles, fiche du JDR, joueurs, MJ et spectateurs."),
      feat("📅", "Sessions & calendrier", "Planifie tes sessions, consulte le planning de la semaine, reçois des rappels."),
      feat("📣", "Annonces & Twitch", "Annonces de sessions et notifications de live, avec le rôle à mentionner."),
      feat("🛡️", "Gestion par rôles", "Chacun ne voit, selon ses rôles Discord, que ce qu’il a le droit de gérer.")),
    h("div", { class: "invite" },
      h("span", { text: "Une question, envie de jouer avec nous ou de découvrir la communauté ?" }),
      h("div", { class: "invite-btns" },
        discordLink(),
        h("a", { class: "btn invite-bot", href: BOT_INVITE, target: "_blank", rel: "noopener noreferrer" }, "➕ Inviter le bot sur mon serveur"))));
}

// ---------- coquille ----------
function setRoute() {
  const [, gid, menu, section] = location.hash.split("/");
  state.gid = gid || null; state.menu = menu || null; state.section = section || null;
}

async function loadGuild() {
  state.ctx = null; state.overview = null;
  state.ctx = await api(`/guilds/${state.gid}/context`);
  refreshOverview();
}

function shell() {
  const { ctx } = state;
  const nav = h("nav", { id: "nav" }, h("a", { href: `#/${state.gid}`, class: !state.menu ? "on" : "" }, "🏠 Accueil"),
    ctx.menus.flatMap(m => [
      h("h4", { text: `${m.icon} ${m.label}` }),
      m.sections.map(s => h("a", { href: `#/${state.gid}/${m.id}/${s.id}`, class: state.menu === m.id && state.section === s.id ? "on" : "" }, `${s.icon} ${s.label}`))
    ]));

  const menu = ctx.menus.find(m => m.id === state.menu);
  const section = menu?.sections.find(s => s.id === state.section);

  const main = h("main");
  if (!section) main.append(...homeView());
  else {
    main.append(h("h1", {}, `${section.icon} ${section.label}`), h("p", { class: "sub" }, `${menu.icon} ${menu.label}`));
    for (const c of section.commands) {
      if (c.startsWith("__")) main.append(...specialViews(c));
      else { const card = commandCard(c); if (card) main.append(card); }
    }
  }

  const header = h("header", {},
    h("button", { class: "btn small", id: "burger", onclick: () => nav.classList.toggle("open") }, "☰"),
    h("span", { class: "title" }, "🎲 Panel JDR"),
    h("span", { class: "badge", text: ctx.guild.name }),
    h("span", { class: "grow" }),
    h("a", { class: "btn small", href: "#/" }, "Changer de serveur"),
    h("img", { src: state.me.user.avatar, alt: "" }), h("span", { text: state.me.user.name }),
    h("button", { class: "btn small", onclick: async () => { await api("/logout", { method: "POST" }).catch(() => {}); state.me = null; render(); } }, "Déconnexion"));

  nav.addEventListener("click", (e) => { if (e.target.tagName === "A") nav.classList.remove("open"); });
  return h("div", { class: "shell" }, header, nav, main);
}

function loginView() {
  const err = new URLSearchParams(location.search).get("erreur");
  const msgs = { refuse: "Connexion refusée sur Discord.", etat: "Session de connexion expirée, réessaie.", connexion: "Connexion impossible, réessaie dans un instant." };
  return h("div", { class: "landing" }, botIntro(),
    h("div", { class: "card login" },
      h("h2", {}, "🎲 Panel JDR"),
      h("p", {}, "Gère tes JDR, sessions, annonces et Twitch depuis le navigateur."),
      err ? h("p", { style: "color:var(--bad)", text: msgs[err] || "Erreur de connexion." }) : null,
      h("a", { class: "btn primary", href: "/auth/login" }, "Se connecter avec Discord"),
      h("p", { style: "font-size:.8rem;margin-top:1.2rem" }, "Seule ton identité Discord est lue ; tes droits viennent de tes rôles sur le serveur.")));
}

function guildsView() {
  const { guilds } = state.me;
  return h("div", { class: "landing" }, botIntro(), h("div", { class: "guild-pick" },
    h("h2", { style: "text-align:center" }, "Choisis un serveur"),
    guilds.length
      ? h("div", { class: "guilds" }, guilds.map(g => h("a", { class: "card guild", href: `#/${g.id}`, style: "text-decoration:none;color:inherit" },
          g.icon ? h("img", { src: g.icon, alt: "" }) : h("div", { class: "ph", text: g.name.slice(0, 1) }),
          h("div", {}, h("strong", { text: g.name }), h("div", { class: "badges" }, g.badges.map(b => h("span", { class: "badge", text: b })))))))
      : h("div", { class: "card" }, "Le bot n’est sur aucun serveur dont tu es membre."),
    h("p", { style: "text-align:center" }, h("button", { class: "btn small", onclick: async () => { await api("/logout", { method: "POST" }).catch(() => {}); state.me = null; render(); } }, "Déconnexion"))));
}

async function render() {
  setRoute();

  try {
    if (!state.me) state.me = await api("/me");
  } catch (err) {
    if (err.code !== 401) toast(err.message, "err");
    return $app.replaceChildren(loginView());
  }

  if (!state.gid) return $app.replaceChildren(guildsView());

  try {
    if (!state.ctx || state.ctx.guild.id !== state.gid) await loadGuild();
  } catch (err) {
    if (err.code === 401) return render();
    toast(err.message, "err");
    location.hash = "#/";
    return;
  }

  $app.replaceChildren(shell());
}

window.addEventListener("hashchange", render);
render();
