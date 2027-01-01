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
    else if (k === "style") el.style.cssText = v; // l'attribut style est bloqué par la CSP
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
  if (!res.ok) throw Object.assign(new Error(data?.error || `Erreur ${res.status}`), { join: data?.join });
  return data;
}

const paris = (opts) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", ...opts });
const fmtDate = (ts) => paris({ weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(ts));
const fmtDur = (min) => { const hh = Math.floor(min / 60), m = min % 60; return hh ? (m ? `${hh}h${String(m).padStart(2, "0")}` : `${hh}h`) : `${m} min`; };

// texte Discord mis en forme (gras, italique, spoil…)
const md = (text) => RichText.render(text);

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
const SALON_LABELS = { salon_texte: "Créer salon texte", salon_vocal: "Créer salon vocal", fil: "Créer un fil privé dans le salon général" };

function buildField(f, cmdName) {
  const ctx = state.ctx;
  let control, getValue, reset = () => {}, setValue = () => {};

  switch (f.kind) {
    case "textarea": {
      control = rtField({ placeholder: "Ton texte…", max: f.maxLength || 2000 });
      getValue = () => control.value;
      reset = () => control.setText("");
      setValue = (v) => control.setText(v);
      break;
    }
    case "datelist": { // plusieurs dates, retirables avant l'envoi
      const list = [];
      const input = h("input", { type: "datetime-local" });
      const items = h("div");
      const fr = (v) => { const [d, t] = v.split("T"); return `${d.split("-").reverse().join("/")} ${t.slice(0, 5)}`; };
      const paint = () => items.replaceChildren(...list.map((v, i) => h("div", { class: "tbl-head" },
        h("span", { text: fr(v) }), h("span", { class: "grow" }),
        h("button", { class: "btn small danger", type: "button", onclick: () => { list.splice(i, 1); paint(); } }, "✕"))));
      const addDate = () => {
        if (!input.value) return toast("Choisis d'abord une date et une heure", "err");
        if (list.length >= 10) return toast("10 dates maximum", "err");
        if (!list.includes(input.value)) list.push(input.value);
        list.sort(); input.value = ""; paint();
      };
      control = h("div", {}, input, " ", h("button", { class: "btn small", type: "button", onclick: addDate }, "➕ Ajouter une date"), items);
      getValue = () => list.map(fr).join(";");
      reset = () => { list.length = 0; input.value = ""; paint(); };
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
    case "duration": { // heures + minutes ; valeur envoyée : « 3h » ou « 2h30 », comme attendu par le bot
      const pad = (n) => String(n).padStart(2, "0");
      const hours = h("select", { "aria-label": "Heures" }), minutes = h("select", { "aria-label": "Minutes" });
      // une durée déjà enregistrée hors de la liste (ex. 45 min ou 2h20) y est ajoutée, pour ne pas être modifiée sans le vouloir
      const fill = (hh, mm) => {
        const hs = Array.from({ length: 24 }, (_, i) => i + 1), ms = [0, 15, 30, 45];
        if (hh === 0) hs.unshift(0);
        if (!ms.includes(mm)) ms.push(mm);
        hours.replaceChildren(h("option", { value: "" }, "— heures —"), ...hs.map(n => h("option", { value: String(n) }, `${n} h`)));
        minutes.replaceChildren(...ms.sort((a, b) => a - b).map(n => h("option", { value: String(n) }, `${pad(n)} min`)));
        hours.value = hh === null ? "" : String(hh);
        minutes.value = String(mm);
        limit();
      };
      const limit = () => { // 24 h maximum
        minutes.disabled = hours.value === "24";
        if (minutes.disabled) minutes.value = "0";
      };
      hours.addEventListener("change", limit);
      control = h("div", { class: "duration" }, hours, minutes);
      getValue = () => {
        if (hours.value === "") return "";
        const mm = Number(minutes.value);
        return hours.value === "0" ? `${mm}min` : `${hours.value}h${mm ? pad(mm) : ""}`;
      };
      reset = () => fill(null, 0);
      setValue = (v) => {
        const m = /^(?:(\d+)h)?(\d+)?(?:min)?$/.exec(v || "");
        if (m && v) fill(Number(m[1] || 0), Number(m[2] || 0)); else reset();
      };
      reset();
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
      const salon = SALON_LABELS[f.name]; // cochée par défaut, et « décochée » doit être envoyée
      const box = h("input", { type: "checkbox" });
      const on = !!salon || f.name === "presence";
      const byDefault = on && f.name !== "fil"; // cochées par défaut, sauf le fil
      box.checked = byDefault;
      control = h("label", { class: "check" }, box, salon || f.label);
      getValue = () => (on ? box.checked : box.checked ? true : "");
      reset = () => { box.checked = byDefault; };
      setValue = (v) => { box.checked = !!v; };
      const el = h("div", { class: "field" }, control);
      if (f.name === "forcer" || f.name === "annuler") el.style.display = "none"; // proposé par un bouton en cas de conflit
      return { el, getValue, reset, setValue, name: f.name, control };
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
      // salons acceptés par la commande ; sans précision : salons textuels (les forums n'apparaissent que pour les commandes qui les demandent)
      const accepted = ctx.channels.filter(c => f.channelTypes ? f.channelTypes.includes(c.type) : c.type !== 15);
      control = h("select", {}, h("option", { value: "" }, "— choisir un salon —"), channelOptions(accepted));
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

  const label = f.kind === "datelist" ? "Dates proposées (heure de Paris)" : f.kind === "datetime" ? "Date et heure (heure de Paris)" : f.kind === "duration" ? "Durée estimée"
    : f.name === "numero" ? (cmdName === "jdr_session_edit" ? "N° de session" : "N° de session (proposé automatiquement, tu peux le corriger)") : f.label;
  const el = h("div", { class: "field" }, h("label", {}, label, f.required ? h("span", { class: "req" }, " *") : null), control);
  return { el, getValue, reset, setValue, name: f.name, control };
}

// Commandes de modification : le formulaire se remplit avec ce qui est déjà enregistré dès qu'on choisit le JDR / la session.
//   trigger : champ de choix qui déclenche le chargement
//   fields  : champs pré-remplis (seuls ceux que tu modifies sont envoyés)
//   clear   : valeur envoyée à la commande quand tu vides un champ pour l'effacer
const PREFILL = {
  jdr_profil: { trigger: "jdr", fields: ["style", "description"], clear: { description: "-" } },
  jdr_session_edit: { trigger: "id", fields: ["titre", "numero", "date", "duree", "description", "groupe"] }
};

function commandCard(name, opts = {}) {
  const cmd = state.ctx.commands[name];
  if (!cmd) return null;

  const fields = cmd.fields.map(f => buildField(f, name));
  const out = h("div");

  // champ « groupe » : sa liste dépend du JDR (ou de la session) choisi plus haut
  const fieldNamed = (n) => fields.find(f => f.name === n);
  const groupField = fieldNamed("groupe");
  if (groupField) {
    const context = () =>
      `&ctx_jdr=${encodeURIComponent(fieldNamed("jdr")?.getValue() || "")}&ctx_id=${encodeURIComponent(fieldNamed("id")?.getValue() || "")}`;
    // la liste des fils dépend aussi du JDR (« fil » est une simple case dans les autres commandes)
    for (const f of [groupField, fieldNamed("fil")]) if (f) f.control.getCtx = context;
    const jdrField = fieldNamed("jdr");
    if (jdrField) jdrField.control.onPick = () => { groupField.reset(); typedNumber = false; suggestNumber(); }; // autre JDR : autres groupes
    groupField.control.onPick = () => suggestNumber();
  }

  // création (session, sondage) : numéro suivant du JDR ou du groupe, sauf si la personne en a saisi un
  const numberField = PREFILL[name] ? null : fieldNamed("numero");
  let typedNumber = false, numberSeq = 0;
  if (numberField) numberField.control.addEventListener("input", () => { typedNumber = numberField.getValue() !== ""; });
  async function suggestNumber() {
    if (!numberField || typedNumber) return;
    const mine = ++numberSeq, jdr = fieldNamed("jdr").getValue();
    numberField.reset();
    if (!jdr) return;
    try {
      const { next } = await api(`/guilds/${state.gid}/next-number?jdr=${encodeURIComponent(jdr)}&group=${encodeURIComponent(groupField?.getValue() || "")}`);
      if (mine === numberSeq && !typedNumber) numberField.setValue(next);
    } catch {} // sans proposition, le bot numérote lui-même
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

    if (fields.some(f => f.control.tooLong)) return toast("Texte trop long : la mise en forme compte aussi", "err");
    if (cmd.danger && !confirm(`${cmd.label} — confirmer cette action ?`)) return;

    submit.disabled = true;
    try {
      const { messages } = await api(`/guilds/${state.gid}/run`, { method: "POST", body: { command: name, values } });
      out.replaceChildren(renderMessages(messages, cmd.fields.some(f => f.name === "forcer") ? () => run({ forcer: true }) : null));
      if (opts.onDone && messages.some(m => /^✅/.test(m.content || ""))) { opts.onDone(); return; } // fenêtre d'un tableau : on referme et on actualise
      if (pre) {
        // modification réussie : on recharge les valeurs enregistrées (en cas d'erreur ou de conflit, la saisie est conservée)
        if (messages.some(m => /^✅/.test(m.content || ""))) {
          fields.filter(f => f.name !== pre.trigger && !pre.fields.includes(f.name)).forEach(f => f.reset());
          loadPrefill(trigger.getValue());
        }
      } else if (!cmd.auto && !messages.some(m => /^(❌|⛔|⚠️|ℹ️)/.test(m.content || ""))) {
        // le formulaire n'est vidé qu'en cas de réussite : après une erreur ou un conflit, la saisie reste
        fields.filter(f => f.el.style.display !== "none").forEach(f => f.reset()); // les champs imposés (JDR…) restent
        typedNumber = false; suggestNumber();
      }
      refreshOverview();
    } catch (err) {
      if (err.code === 401) return render();
      toast(err.message, "err");
    } finally {
      submit.disabled = false;
    }
  }

  // valeurs imposées par un tableau (JDR, session…) : champs pré-remplis et masqués
  for (const [k, v] of Object.entries(opts.preset || {})) {
    const f = fieldNamed(k);
    if (!f) continue;
    const val = v && typeof v === "object" ? v.value : v;
    f.setValue(val, v && typeof v === "object" ? v.label : undefined);
    f.el.style.display = "none";
    if (pre && k === pre.trigger) loadPrefill(val);
  }
  suggestNumber();

  submit.addEventListener("click", () => run());
  const card = h("div", { class: "card cmd" },
    h("h3", { text: opts.title || cmd.label }),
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

async function quickRun(command, values, okText, after) {
  try {
    const { messages } = await api(`/guilds/${state.gid}/run`, { method: "POST", body: { command, values } });
    const text = messages.map(m => m.content).filter(Boolean).join("\n");
    toast(text || okText, /^(❌|⛔|⚠️)/.test(text) ? "err" : "ok");
    await (after ? after() : refreshOverview());
  } catch (err) { toast(err.message, "err"); }
}

// ---------- fenêtre (formulaire d'une commande ouvert depuis un bouton de tableau) ----------
function openModal(title, content) {
  const back = h("div", { class: "modal-back" });
  const close = () => { back.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  back.append(h("div", { class: "modal", role: "dialog", "aria-label": title },
    h("div", { class: "modal-head" }, h("h3", { text: title }), h("button", { class: "btn small", type: "button", onclick: close }, "✕")),
    content));
  // pas de fermeture au clic à côté : on perdrait la saisie en cours
  document.addEventListener("keydown", onKey);
  document.body.append(back);
  return close;
}

function openCommand(name, { title, preset, onDone } = {}) {
  let close = () => {};
  const card = commandCard(name, { title, preset, onDone: () => { close(); if (onDone) onDone(); } });
  if (!card) return toast("Action non autorisée", "err");
  close = openModal(title || state.ctx.commands[name].label, card);
}

// ---------- tableau avec boutons ----------
//   load()       → lignes          cols → en-têtes         cells(r) → contenu des colonnes
//   actions(r, reload) → boutons de fin de ligne           add { label, cmd, preset(), disabled() } → bouton « Ajouter »
//   toolbar(redraw, reload) → filtres (ex : choix du JDR)  filter(rows) → filtre local     blocked() → message si rien à afficher
function listCard(o) {
  const root = h("div", { class: "card cmd tablecard" });
  let rows = null, seq = 0;

  async function load() {
    const mine = ++seq;
    rows = null; draw();
    try { const r = await o.load(); if (mine !== seq) return; rows = r; }
    catch (err) { if (mine !== seq) return; if (err.code === 401) return render(); toast(err.message, "err"); rows = []; }
    draw();
  }

  function draw() {
    const blocked = o.blocked ? o.blocked() : null;
    const add = o.add ? h("button", {
      class: "btn primary small", type: "button", disabled: !!(o.add.disabled && o.add.disabled()),
      onclick: () => openCommand(o.add.cmd, { title: o.add.label.replace(/^\S+\s/, ""), preset: o.add.preset ? o.add.preset() : null, onDone: load })
    }, o.add.label) : null;

    const head = h("div", { class: "tbl-head" }, h("h3", { text: o.title }), h("span", { class: "grow" }), o.toolbar ? o.toolbar(draw, load) : null, add);
    const shown = rows && (o.filter ? o.filter(rows) : rows);

    let body;
    if (blocked) body = h("div", { class: "empty-state", text: blocked });
    else if (rows === null) body = h("div", { class: "empty-state", text: "Chargement…" });
    else if (!shown.length) body = h("div", { class: "empty-state", text: o.empty || "Rien à afficher" });
    else body = h("div", { class: "tbl-wrap" }, h("table", {},
      h("tr", {}, o.cols.map(c => h("th", { text: c })), h("th")),
      shown.map(r => h("tr", {}, o.cells(r, load).map(c => h("td", {}, c)), h("td", { class: "row-actions" }, o.actions ? o.actions(r, load) : null)))));

    root.replaceChildren(head, body);
  }

  load();
  return root;
}

const rowBtn = (label, onclick, cls = "") => h("button", { class: `btn small ${cls}`, type: "button", onclick }, label);
const sub = (text) => h("div", { class: "sub", text });
const jdrSelect = (jdrs, value, onchange, all) => h("select", { class: "tb-select", onchange: (e) => onchange(e.target.value) },
  h("option", { value: "" }, all || "— choisir un JDR —"),
  jdrs.map(j => h("option", { value: String(j.id), selected: String(j.id) === String(value) }, j.name)));
const tableOf = async (name, extra = "") => (await api(`/guilds/${state.gid}/table?name=${name}${extra}`)).rows;
async function loadOverview() { state.overview = await api(`/guilds/${state.gid}/overview`); return state.overview; }

function jdrsView() {
  const staff = state.ctx.access.staff;
  return listCard({
    title: "📜 Liste des JDR", cols: ["JDR", "MJ principal"], empty: "Aucun JDR",
    load: async () => (await loadOverview()).jdrs,
    add: staff ? { label: "➕ Créer un JDR", cmd: "jdr_create" } : null,
    cells: (j) => [h("strong", { text: j.name }), j.ownerName],
    actions: (j, reload) => !staff ? null : [
      rowBtn("👤 Propriétaire", () => openCommand("jdr_proprietaire", { title: `Propriétaire de « ${j.name} »`, preset: { jdr: { value: String(j.id), label: j.name } }, onDone: reload })),
      rowBtn("📜 Historique", () => openCommand("jdr_historique", { title: `Historique de « ${j.name} »`, preset: { jdr: { value: String(j.id), label: j.name } } })),
      rowBtn("🗑 Supprimer", () => { if (confirm(`Supprimer définitivement « ${j.name} » (salons, rôles et données) ?`)) quickRun("jdr_delete", { id: j.id }, "JDR supprimé", reload); }, "danger")
    ]
  });
}

function sessionsView() {
  let jdrs = state.overview?.jdrs || [], filter = "";
  const label = (id) => jdrs.find(j => String(j.id) === String(id))?.name;
  return listCard({
    title: "🗓️ Sessions à venir", cols: ["Début", "Session"], empty: "Aucune session à venir",
    load: async () => {
      const o = await loadOverview(); jdrs = o.jdrs;
      if (!filter && jdrs.length === 1) filter = String(jdrs[0].id);
      return o.sessions;
    },
    filter: (rows) => filter ? rows.filter(s => String(s.jdrId) === filter) : rows,
    toolbar: (redraw) => jdrs.length > 1 ? jdrSelect(jdrs, filter, (v) => { filter = v; redraw(); }, "Tous mes JDR") : null,
    add: { label: "➕ Ajouter une session", cmd: "jdr_session_add", preset: () => filter ? { jdr: { value: filter, label: label(filter) } } : null },
    cells: (s) => [fmtDate(s.startTs), [h("strong", { text: s.title }), sub(`${s.jdrName}${s.groupName ? ` · 👥 ${s.groupName}` : ""} · ${fmtDur(s.durationMin)} · #${s.id}`)]],
    actions: (s, reload) => [
      rowBtn("✏️ Modifier", () => openCommand("jdr_session_edit", { title: `Modifier « ${s.title} »`, preset: { id: { value: String(s.id), label: `#${s.id} · ${s.title}` } }, onDone: reload })),
      rowBtn("🗑 Supprimer", () => { if (confirm(`Supprimer la session « ${s.title} » ?`)) quickRun("jdr_session_del", { id: s.id }, "Session supprimée", reload); }, "danger")
    ]
  });
}

// ---------- événements du staff (salons, conventions…) ----------
function eventsView() {
  let info = null;
  const root = h("div", { class: "card cmd tablecard" });
  const local = (ts) => { const o = {}; for (const p of new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ts))) o[p.type] = p.value; return `${o.year}-${o.month}-${o.day}T${o.hour}:${o.minute}`; };
  const toBot = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(v); return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}` : ""; };
  const send = async (body, btn) => {
    if (btn) btn.disabled = true;
    try { const s = await api(`/guilds/${state.gid}/events`, { method: "POST", body }); toast(s.message, "ok"); draw(s); return true; }
    catch (err) { if (err.code === 401) render(); else toast(err.message, "err"); return false; }
    finally { if (btn) btn.disabled = false; }
  };
  // poll : même formulaire, avec une durée et plusieurs dates au lieu du début et de la fin
  function edit(e, poll = false) {
    const dates = poll && buildField({ kind: "datelist", name: "dates", required: true }), duration = h("input", { type: "text", maxlength: 10, "aria-label": "Durée", placeholder: "2h, 2h30, 90min" });
    const field = (label, control, req) => h("div", { class: "field" }, h("label", {}, label, req ? h("span", { class: "req" }, " *") : null), control);
    const title = h("input", { type: "text", maxlength: 100, value: e?.title || "", "aria-label": "Titre", placeholder: "Salon du jeu de Lyon" });
    const place = h("input", { type: "text", maxlength: 150, value: e?.place || "", "aria-label": "Lieu", placeholder: "Lyon, Eurexpo" });
    const start = h("input", { type: "datetime-local", "aria-label": "Début", value: e ? local(e.startTs) : "" });
    const end = h("input", { type: "datetime-local", "aria-label": "Fin", value: e ? local(e.startTs + e.durationMin * 60000) : "" });
    // la fin suit le jour du début tant qu'elle n'est pas choisie
    start.addEventListener("change", () => { if (start.value && (!end.value || end.value <= start.value)) end.value = /T2[1-3]/.test(start.value) ? `${start.value.slice(0, 11)}23:59` : `${start.value.slice(0, 11)}${pad2(Number(start.value.slice(11, 13)) + 3)}${start.value.slice(13, 16)}`; });
    const text = rtField({ text: e?.description || "", placeholder: "Infos pratiques, programme…", max: 1500 });
    // options indépendantes ; le salon vocal n'apparaît qu'avec l'événement Discord, le rôle qu'avec un message
    const box = (label, on) => { const i = h("input", { type: "checkbox" }); i.checked = !!on; return [i, h("label", { class: "check" }, i, ` ${label}`)]; };
    const [disc, discL] = box("Créer aussi un événement Discord", e?.discord), [ann, annL] = box(poll ? "Annoncer la date retenue" : e?.announce ? "Annoncé (un message partira si tu le supprimes)" : "Annoncer l’événement maintenant", poll || e?.announce), [priv, privL] = box("🔒 Événement privé", e?.private), [rem, remL] = box("Rappels 24 h et 1 h avant", e?.remind);
    const voice = h("select", { "aria-label": "Salon vocal" }, h("option", { value: "" }, "— aucun salon vocal —"), channelOptions(info.voices, "🔊"));
    voice.value = e?.voiceId || ""; if (voice.selectedIndex < 0) voice.value = "";
    const names = (l) => l.map(r => `@${r.name}`).join(", ");
    const role = h("select", { "aria-label": "Rôle à mentionner" }, h("option", { value: "" }, "— aucun rôle —"), h("option", { value: "spec" }, `Rôles spectateurs (${names(info.spec) || "aucun défini"})`), info.roles.map(r => h("option", { value: r.id }, `@${r.name}`)));
    role.value = e?.mention || ""; if (role.selectedIndex < 0) role.value = "";
    const chan = h("select", { "aria-label": "Salon des messages" }, h("option", { value: "" }), channelOptions(info.texts));
    chan.value = e?.channelId || ""; if (chan.selectedIndex < 0) chan.value = "";
    const warn = sub(""), voiceWarn = sub(""), roleHelp = sub(""), voiceBox = h("div", { class: "ev-discord" }, field("Salon vocal (facultatif)", voice), voiceWarn), msgBox = h("div", { class: "ev-discord" }, field("Salon des messages", chan), field("Rôle à mentionner", role), roleHelp, warn);
    disc.disabled = !info.canManage && !disc.checked;
    // salon visible au-delà du rôle choisi
    const open = (list, id) => { const c = list.find(x => x.id === id); return !!c && (c.everyone || (c.spec && role.value !== "spec" && !info.spec.some(r => r.id === role.value))); };
    const show = () => {
      voiceBox.hidden = !disc.checked; msgBox.hidden = !poll && !ann.checked && !rem.checked && !priv.checked;
      chan.options[0].textContent = priv.checked ? "— choisis un salon —" : info.channel ? `Salon des notifications (#${info.channel})` : "— choisis un salon —";
      msgBox.querySelectorAll("label")[1].textContent = priv.checked ? "Rôle concerné, aussi mentionné" : "Rôle à mentionner";
      roleHelp.textContent = priv.checked ? "Seuls les membres de ce rôle verront l’événement dans leur calendrier." : ""; roleHelp.hidden = !priv.checked;
      const bad = (role.value === "spec" ? info.spec : info.roles.filter(r => r.id === role.value)).filter(r => !r.canPing);
      warn.textContent = [!chan.value && !priv.checked && info.problem ? `⚠️ ${info.problem}.` : "", priv.checked && open(info.texts, chan.value) ? "⚠️ Ce salon est visible par d’autres membres : ils liront les messages." : "",
        bad.length ? `⚠️ Le bot ne peut pas mentionner ${names(bad)} : rends ce rôle mentionnable dans Discord.` : ""].filter(Boolean).join(" "); warn.hidden = !warn.textContent;
      voiceWarn.textContent = priv.checked && (!voice.value || open(info.voices, voice.value)) ? "⚠️ Événement privé : choisis un salon vocal que seul le rôle concerné peut voir, sinon l’événement Discord serait visible par d’autres membres." : ""; voiceWarn.hidden = !voiceWarn.textContent;
    };
    for (const b of [disc, ann, rem, role, priv, chan, voice]) b.addEventListener("change", show);
    show();
    const go = h("button", { class: "btn primary", type: "button", onclick: async () => {
      if (await send({ action: poll ? "poll" : e ? "save" : "add", id: e?.id, title: title.value, place: place.value, ...(poll ? { dates: dates.getValue(), duration: duration.value } : { start: toBot(start.value), end: toBot(end.value) }), private: priv.checked, channelId: chan.value, description: text.value, discord: disc.checked, voiceId: voice.value, announce: ann.checked, remind: rem.checked, mention: role.value }, go)) close();
    } }, poll ? "Publier le sondage" : e ? "Enregistrer" : "Ajouter");
    const close = openModal(poll ? "Sondage de date" : e ? "Modifier l’événement" : "Ajouter un événement", h("div", { class: "card cmd" }, field("Titre", withEmoji(title), true), field("Lieu", place),
      ...(poll ? [dates.el, field("Durée", duration, true)] : [field("Début (heure de Paris)", start, true), field("Fin (heure de Paris)", end, true)]), field("Description", text),
      h("div", { class: "field" }, discL, sub(info.canManage ? "Il s’affiche dans les événements du serveur, où les membres peuvent se dire intéressés." : "⚠️ Donne au rôle du bot la permission « Gérer les événements » pour l’utiliser."), voiceBox),
      h("div", { class: "field" }, privL, sub("Il n’apparaît ni sur le site ni dans les calendriers publics.")),
      h("div", { class: "field" }, annL, remL, poll ? sub("Le sondage part dès que tu le publies. L’événement est créé quand tu valides une date.") : null, msgBox), go));
  }
  function otherDate(p) {
    const at = h("input", { type: "datetime-local", "aria-label": "Autre date" });
    const go = h("button", { class: "btn primary", type: "button", onclick: async () => { if (!at.value) return toast("Choisis une date", "err"); if (await send({ action: "poll_ok", id: p.id, date: toBot(at.value) }, go)) close(); } }, "Créer l’événement");
    const close = openModal(`Autre date pour « ${p.title} »`, h("div", { class: "card cmd" }, h("div", { class: "field" }, h("label", {}, "Date et heure (heure de Paris)"), at), go));
  }
  function draw(s) {
    info = s.info;
    root.replaceChildren(h("div", { class: "tbl-head" }, h("h3", { text: "🎪 Événements à venir" }), h("span", { class: "grow" }),
      h("button", { class: "btn primary small", type: "button", disabled: s.events.length >= s.max, onclick: () => edit() }, "➕ Ajouter un événement"), " ", h("button", { class: "btn small", type: "button", onclick: () => edit(null, true) }, "🗳️ Sondage de date")),
    sub("Salons, conventions, soirées : ils s’affichent avec les sessions dans le calendrier Discord, la Semaine, le planning et le site. Un événement privé 🔒 n’est visible que par le rôle choisi."),
    ...(s.polls.length ? [h("h3", { text: "🗳️ Sondages en cours" }), h("div", { class: "tbl-wrap" }, h("table", {}, s.polls.map(p => h("tr", {},
      h("td", {}, h("strong", { text: `${p.private ? "🔒 " : ""}${p.title}` }), sub(`${p.place ? `📍 ${p.place} · ` : ""}${fmtDur(p.durationMin)}`)),
      h("td", {}, h("table", {}, p.dates.map((d, i) => h("tr", {}, h("td", {}, fmtDate(d.ts)), h("td", {}, `${d.names.length} dispo`, sub(d.names.join(", ") || "—")),
        h("td", {}, rowBtn("✅ Valider", () => { if (confirm(`Créer l’événement « ${p.title} » le ${fmtDate(d.ts)} ?`)) send({ action: "poll_ok", id: p.id, choice: i }); })))))),
      h("td", { class: "row-actions" }, rowBtn("📅 Autre date", () => otherDate(p)), rowBtn("🗑 Annuler", () => { if (confirm(`Annuler le sondage « ${p.title} » ?`)) send({ action: "poll_del", id: p.id }); }, "danger")))))), h("h3", { text: "🎪 Événements" })] : []),
    !s.events.length ? h("div", { class: "empty-state", text: "Aucun événement à venir" })
      : h("div", { class: "tbl-wrap" }, h("table", {}, h("tr", {}, h("th", { text: "Début" }), h("th", { text: "Événement" }), h("th")),
        s.events.map(e => h("tr", {}, h("td", {}, fmtDate(e.startTs)), h("td", {}, h("strong", { text: `${e.private ? "🔒 " : ""}${e.title}` }), sub(`${e.place ? `📍 ${e.place} · ` : ""}jusqu’à ${parisKey(e.startTs) === parisKey(e.startTs + e.durationMin * 60000) ? fmtHM(e.startTs + e.durationMin * 60000) : fmtDate(e.startTs + e.durationMin * 60000)}`), e.discord || e.announce || e.remind ? sub([e.discord && "🎟️ Événement Discord", e.voiceName && `🔊 ${e.voiceName}`, e.announce && "📣 Annoncé", e.remind && "⏰ Rappels"].filter(Boolean).join(" · ")) : null),
          h("td", { class: "row-actions" }, rowBtn("✏️ Modifier", () => edit(e)), rowBtn("🗑 Supprimer", () => { if (confirm(`Supprimer l’événement « ${e.title} » ?${e.announce ? " Un message d’annulation sera envoyé." : ""}`)) send({ action: "delete", id: e.id }); }, "danger")))))));
  }
  root.append(h("div", { class: "empty-state", text: "Chargement…" }));
  api(`/guilds/${state.gid}/events`).then(draw).catch(err => { if (err.code === 401) return render(); root.replaceChildren(sub(err.message)); });
  return root;
}

// confirmation simple d'une date du sondage (bouton « forcer » si conflit)
function confirmDate(jdr, poll, choix, ts, reload) {
  let close = () => {};
  const out = h("div");
  const run = async (forcer) => {
    ok.disabled = true;
    try {
      const { messages } = await api(`/guilds/${state.gid}/run`, { method: "POST", body: { command: "jdr_sondage_valider", values: { jdr, sondage: poll.id, choix, ...(forcer ? { forcer: true } : {}) } } });
      if (messages.some(m => /^✅/.test(m.content || ""))) {
        close(); toast("Session créée"); reload(); return;
      }
      out.replaceChildren(renderMessages(messages, () => run(true)));
    } catch (err) {
      toast(err.message, "err");
    }
    ok.disabled = false;
  };
  const ok = h("button", { class: "btn primary", type: "button", onclick: () => run(false) }, "Confirmer");
  close = openModal("Valider cette date ?", h("div", { class: "card cmd" },
    h("p", {}, h("strong", { text: poll.title })),
    h("p", { text: `📅 ${fmtDate(ts)} · ⏱ ${fmtDur(poll.durationMin)}` }),
    ok, " ", h("button", { class: "btn", type: "button", onclick: () => close() }, "Annuler"),
    out));
}

function permmjView() {
  const card = h("div", { class: "card cmd" }, h("h3", { text: "🔑 Permissions des MJ dans leurs catégories" }));
  const out = h("div");
  api(`/guilds/${state.gid}/mjperms`).then(({ perms }) => {
    const boxes = perms.map(p => ({ key: p.key, label: p.label, input: h("input", { type: "checkbox" }) }));
    boxes.forEach((b, i) => { b.input.checked = perms[i].on; });
    const save = h("button", { class: "btn primary", type: "button" }, "Enregistrer et synchroniser");
    save.addEventListener("click", async () => {
      save.disabled = true;
      try {
        const { messages } = await api(`/guilds/${state.gid}/mjperms`, { method: "POST", body: { perms: boxes.filter(b => b.input.checked).map(b => b.key) } });
        out.replaceChildren(renderMessages(messages));
      } catch (err) { toast(err.message, "err"); }
      save.disabled = false;
    });
    card.append(sub("« Voir le salon » reste toujours actif. S’applique aux salons de chaque JDR. « Gérer les permissions » permet aussi à un MJ de couper l’accès du staff à ses salons : laisse-la décochée, les MJ ont la page « Accès aux salons » pour leurs joueurs et spectateurs."),
      ...boxes.map(b => h("div", {}, h("label", { class: "check" }, b.input, ` ${b.label}`))), save, out);
  }).catch(err => card.append(sub(err.message)));
  return card;
}

// logs : salon, puis un interrupteur par rubrique
function logsView() {
  const card = h("div", { class: "card cmd" }, h("h3", { text: "📋 Logs" }));
  api(`/guilds/${state.gid}/logs`).then((d) => {
    const channel = h("select", { "aria-label": "Salon des logs" }, h("option", { value: "" }, "— Logs désactivés —"),
      channelOptions(state.ctx.channels.filter(c => [0, 5].includes(c.type))));
    channel.value = d.channelId;
    const boxes = d.kinds.map(k => {
      const input = h("input", { type: "checkbox", role: "switch", class: "switch" });
      input.checked = k.on;
      return { key: k.key, manual: k.manual, input, row: h("label", { class: "recrut-line" }, h("span", {}, h("strong", { text: k.label }), sub(k.help)), input) };
    });
    const all = (on) => h("button", { class: "btn small", type: "button", onclick: () => boxes.forEach(b => { b.input.checked = on; }) }, on ? "Tout activer" : "Tout couper");
    const save = h("button", { class: "btn primary", type: "button" }, "Enregistrer");
    save.addEventListener("click", async () => {
      save.disabled = true;
      try {
        const { message } = await api(`/guilds/${state.gid}/logs`, { method: "POST", body: { channelId: channel.value, kinds: boxes.filter(b => b.input.checked).map(b => b.key) } });
        toast(message, message.startsWith("✅") ? undefined : "err");
      } catch (err) { toast(err.message, "err"); }
      save.disabled = false;
    });
    card.append(sub("Le bot note dans ce salon qui a fait quoi, avec lui ou directement dans Discord. Choisis un salon réservé à ton équipe."), channel,
      h("div", { class: "recrut-actions" }, all(true), all(false)), h("h3", { class: "log-group", text: "🤖 Fait avec le bot" }), ...boxes.filter(b => !b.manual).map(b => b.row),
      h("h3", { class: "log-group", text: "✋ Fait à la main dans Discord" }), d.canAudit ? sub("Les actions des autres bots ne sont pas notées.") : h("div", { class: "tk-alert" }, "⚠️ Donne au rôle du bot la permission « Voir les logs du serveur » : sans elle, ces rubriques restent vides."),
      ...boxes.filter(b => b.manual).map(b => b.row), h("div", { class: "actions" }, save));
  }).catch(err => { if (err.code === 401) return render(); card.append(sub(err.message)); });
  return card;
}

// même présentation que Sessions : une carte, les sélecteurs en tête, le contenu empilé
function recrutementView() {
  const card = h("div", { class: "card cmd tablecard" });
  let jdrs = [], pj = "", pg = "";
  const post = async (body) => {
    try {
      const { messages } = await api(`/guilds/${state.gid}/recrutement`, { method: "POST", body });
      toast(String(messages[0]?.content || "Fait").replace(/<@!?\d+>/g, "Le joueur").replace(/\*\*/g, ""));
    } catch (err) { toast(err.message, "err"); }
    load();
  };
  const item = (j) => {
    const slots = j.slots.filter(s => !pg || String(s.id) === pg);
    const inputs = [];
    const box = h("div", { class: "recrut-item" }, h("h4", { text: j.name }));
    const where = h("select", {}, h("option", { value: "" }, "Message privé (MP)"), h("option", { value: "forum" }, "Sujet du forum (public)"),
      channelOptions(j.channels));
    where.value = j.notify;
    for (const s of slots) {
      const sw = h("input", { type: "checkbox", role: "switch", class: "switch" });
      sw.checked = s.open; sw.disabled = !s.canToggle;
      const n = h("input", { type: "number", min: 0, max: 99, inputmode: "numeric", class: "recrut-num" });
      if (s.places !== null) n.value = s.places;
      inputs.push([s, n, sw]);
      box.append(h("div", { class: "recrut-cand" },
        h("label", { class: "recrut-line" }, h("strong", { text: s.name ? `👥 ${s.name}` : "Recrutement" }), sw),
        sub(s.open ? `Ouvert par ${s.openedBy}` : "Fermé"),
        h("div", { class: "recrut-line" }, h("span", { text: `🪑 Places · ${s.used} inscrit(s)` }), n)));
    }
    box.append(sub("Mes notifications de candidature (pour les recrutements que j’ouvre) :"), where,
      sub("⚠️ Pour recevoir les MP du bot, autorise les messages privés des membres de ce serveur (réglages de confidentialité Discord)."));
    // rien n’est envoyé avant « Valider » ; les places partent d’abord pour que l’annonce soit juste
    const save = h("button", { class: "btn primary small", type: "button", onclick: async () => {
      const todo = inputs.filter(([s, n]) => n.value !== "" && Number(n.value) !== s.places)
        .map(([s, n]) => ({ jdr: j.id, action: "places", groupId: s.id, places: Number(n.value) }));
      if (where.value !== j.notify) todo.push({ jdr: j.id, action: "notify", where: where.value }); // avant l’ouverture
      todo.push(...inputs.filter(([s, , sw]) => sw.checked !== s.open).map(([s, , sw]) => ({ jdr: j.id, action: "toggle", groupId: s.id, open: sw.checked })));
      if (!todo.length) return toast("Aucun changement à valider");
      save.disabled = true;
      try {
        for (const body of todo) await api(`/guilds/${state.gid}/recrutement`, { method: "POST", body });
        toast("Recrutement mis à jour");
      } catch (err) { toast(err.message, "err"); }
      load();
    } }, "Valider");
    box.append(save);
    for (const c of j.pending.filter(c => !pg || !c.groupId || String(c.groupId) === pg)) {
      const targets = c.groupId ? j.slots.filter(s => s.id === c.groupId) : j.slots;
      const group = c.groupId ? targets[0]?.name : null;
      box.append(h("div", { class: "recrut-cand" }, h("strong", { text: `✋ ${c.name}${group ? ` → ${group}` : ""}` }), sub(c.message || "Pas de message"),
        h("div", { class: "recrut-actions" },
          targets.map(s => s.free === 0 ? sub(`${s.name || "JDR"} complet : liste d’attente`) : rowBtn(`✅ Accepter${s.name ? ` → ${s.name}` : ""}`, () => post({ jdr: j.id, action: "ok", id: c.id, groupId: s.id }))),
          rowBtn("Refuser", () => { if (confirm(`Refuser ${c.name} ?`)) post({ jdr: j.id, action: "no", id: c.id }); }, "danger"))));
    }
    return box;
  };
  const draw = () => {
    const current = jdrs.find(j => String(j.id) === pj) || (jdrs.length === 1 ? jdrs[0] : null);
    const groups = current ? current.slots.filter(s => s.name) : [];
    const shown = current ? [current] : jdrs;
    card.replaceChildren(
      h("div", { class: "tbl-head" }, h("h3", { text: "✋ Recrutement" }), h("span", { class: "grow" }),
        jdrs.length > 1 ? jdrSelect(jdrs, pj, (v) => { pj = v; pg = ""; draw(); }, "Tous mes JDR") : null,
        groups.length ? h("select", { class: "tb-select", onchange: (e) => { pg = e.target.value; draw(); } },
          h("option", { value: "" }, "Tous les groupes"),
          groups.map(g => h("option", { value: String(g.id), selected: String(g.id) === pg }, g.name))) : null),
      ...(shown.length ? shown.map(item) : [h("div", { class: "empty-state", text: "Aucun JDR à gérer" })]));
  };
  const load = () => api(`/guilds/${state.gid}/recrutement`).then((r) => { jdrs = r.jdrs; draw(); })
    .catch(err => card.replaceChildren(sub(err.message)));
  load();
  return card;
}

function journalView() {
  const card = h("div", { class: "card cmd tablecard" });
  let jdrs = [], pj = "";
  const post = async (body) => {
    try {
      const { message } = await api(`/guilds/${state.gid}/journal`, { method: "POST", body: { jdr: pj, ...body } });
      toast(message); load();
    } catch (err) { toast(err.message, "err"); }
  };
  const editor = (e) => {
    const title = h("input", { type: "text", maxlength: 100, placeholder: "Titre" });
    const summary = rtField({ text: e?.summary, placeholder: "Ce qui s’est passé…", max: 3500 });
    const note = h("textarea", { rows: 3, maxlength: 1000, placeholder: "Note privée MJ (jamais publiée)" });
    title.value = e?.title || ""; note.value = e?.note || "";
    // JDR à groupes : le résumé doit être rattaché à un groupe (ou à tous les joueurs)
    const groups = (jdrs.find(x => x.id === pj)?.targets || []).filter(t => t.id);
    const gone = e?.groupId && !groups.some(g => g.id === e.groupId);
    const group = groups.length || gone ? h("select", {},
      e ? null : h("option", { value: "" }, "— choisir le groupe —"),
      h("option", { value: "0" }, "Tous les joueurs"),
      groups.map(g => h("option", { value: String(g.id) }, `👥 ${g.name}`)),
      gone ? h("option", { value: String(e.groupId) }, "Groupe supprimé") : null) : null;
    if (group && e) group.value = String(e.groupId || 0);
    // n° de session : celui de la dernière partie jouée, modifiable
    const num = h("input", { type: "number", min: 0, max: 9999, "aria-label": "N° de session" });
    let typed = !!e;
    const suggest = () => {
      if (typed) return;
      const id = group ? group.value : "0";
      num.value = id === "" ? "" : (jdrs.find(x => x.id === pj)?.played.find(p => p.id === Number(id))?.n ?? "");
    };
    if (e) num.value = e.num ?? ""; else suggest();
    num.addEventListener("input", () => { typed = num.value !== ""; });
    if (group) group.addEventListener("change", suggest);
    return h("div", {}, group, h("label", { class: "recrut-line" }, "N° de session", num), withEmoji(title), summary, note, h("button", { class: "btn primary small", type: "button",
      onclick: () => group && group.value === "" ? toast("Choisis le groupe du résumé", "err")
        : summary.tooLong ? toast("Résumé trop long : la mise en forme compte aussi", "err") : post({ id: e?.id, groupId: group ? Number(group.value) : null, num: num.value, title: title.value, summary: summary.value, note: note.value }) }, "Publier"));
  };
  const draw = () => {
    const j = jdrs.find(x => x.id === pj);
    const head = h("div", { class: "tbl-head" }, h("h3", { text: "📖 Journal" }), h("span", { class: "grow" }),
      jdrSelect(jdrs, pj, (v) => { pj = v; draw(); }));
    if (!j) return card.replaceChildren(head, h("div", { class: "empty-state", text: "Choisis un JDR" }));
    const channel = h("select", {}, h("option", { value: "" }, "Sujet du forum"), channelOptions(j.channels));
    channel.value = j.cfg.channelId || "";
    const reminder = h("input", { type: "checkbox", role: "switch", class: "switch" });
    reminder.checked = !!j.cfg.reminder;
    const sends = j.targets.map(t => {
      const input = h("input", { type: "checkbox", role: "switch", class: "switch" });
      input.checked = t.on;
      return { id: t.id, input, row: h("label", { class: "recrut-line" }, t.id ? `👥 ${t.name}` : t.name, input) };
    });
    const notify = h("select", {}, h("option", { value: "" }, "Message privé (MP)"), channelOptions(j.channels));
    notify.value = j.notify || "";
    card.replaceChildren(head, sub("Où recevoir MES messages du journal pour ce JDR :"), notify,
      sub("⚠️ Pour les MP : autorise les messages privés des membres de ce serveur. Choisis de préférence un salon réservé aux MJ."),
      sub("Demander un résumé après la session (MP au MJ) :"), ...sends.map(x => x.row), sub("Publier les résumés dans :"), channel,
      h("label", { class: "recrut-line" }, "Rappeler le dernier résumé 24 h avant", reminder),
      h("button", { class: "btn small", type: "button", onclick: () => post({ action: "cfg", notify: notify.value, channelId: channel.value, reminder: reminder.checked, off: sends.filter(x => !x.input.checked).map(x => x.id) }) }, "Valider"),
      h("details", { class: "recrut-item" }, h("summary", { text: "➕ Écrire un résumé" }), editor()),
      ...j.entries.map(e => h("details", { class: "recrut-item" },
        h("summary", { text: `${fmtDate(Number(e.startTs))}${e.groupId ? ` · ${j.targets.find(t => t.id === e.groupId)?.name || "groupe supprimé"}` : ""} · ${e.name || "Sans titre"}${e.status === "pending" ? " (à valider)" : ""}` }),
        editor(e), rowBtn("🗑 Supprimer", () => { if (confirm("Supprimer ce résumé ?")) post({ id: e.id, action: "delete" }); }, "danger"))));
  };
  const load = () => api(`/guilds/${state.gid}/journal`).then((r) => { jdrs = r.jdrs; if (!pj && jdrs.length === 1) pj = jdrs[0].id; draw(); })
    .catch(err => card.replaceChildren(sub(err.message)));
  load();
  return card;
}

const meta = (x) => [x.jdrName, x.groupName && `👥 ${x.groupName}`, fmtDur(x.durationMin)].filter(Boolean).join(" · ");

// joueur : répondre aux sessions et aux sondages (mêmes réponses que les boutons Discord)
function mesSessionsView() {
  const root = h("div", {});
  const send = async (box, body) => {
    const buttons = [...box.querySelectorAll("button.answer")];
    buttons.forEach(b => { b.disabled = true; });
    try { toast((await api(`/guilds/${state.gid}/mes-sessions`, { method: "POST", body })).message); }
    catch (err) { if (err.code === 401) return render(); toast(err.message, "err"); }
    await load();
  };
  const answer = (label, on, onclick) => h("button", { class: `btn small answer${on ? " on" : ""}`, type: "button", "aria-pressed": String(on), onclick }, label);
  const session = (s) => {
    const box = h("div", { class: "recrut-item" }, h("strong", { text: s.title }), sub(`${fmtDate(s.startTs)} · ${meta(s)}`));
    if (s.description) box.append(h("p", { class: "msg" }, md(s.description)));
    if (!s.choices) { box.append(sub("Le MJ ne demande pas de réponse pour cette session.")); return box; }
    if (!s.mine) box.append(h("div", { class: "todo", text: "👉 Tu n’as pas encore répondu" }));
    box.append(h("div", { class: "recrut-actions" }, s.choices.map(c =>
      answer(`${c.icon} ${c.label} (${c.names.length})`, s.mine === c.key, () => { if (s.mine !== c.key) send(box, { action: "presence", id: s.id, status: c.key }); }))));
    for (const c of s.choices) if (c.names.length) box.append(sub(`${c.icon} ${c.names.join(", ")}`));
    return box;
  };
  const poll = (p) => {
    const box = h("div", { class: "recrut-item" }, h("strong", { text: p.title }), sub(meta(p)));
    if (p.description) box.append(h("p", { class: "msg" }, md(p.description)));
    if (!p.dates.some(d => d.mine)) box.append(h("div", { class: "todo", text: "👉 Tu n’as pas encore voté" }));
    p.dates.forEach((d, idx) => box.append(h("div", { class: "recrut-line" },
      h("div", {}, fmtDate(d.ts), sub(`${d.names.length} dispo${d.names.length ? ` : ${d.names.join(", ")}` : ""}`)),
      answer(d.mine ? "✅ Disponible" : "Je suis dispo", d.mine, () => send(box, { action: "vote", id: p.id, idx, on: !d.mine })))));
    return box;
  };
  const card = (title, hint, rows, empty) => h("div", { class: "card cmd tablecard" }, h("div", { class: "tbl-head" }, h("h3", { text: title })), sub(hint),
    ...(rows.length ? rows : [h("div", { class: "empty-state", text: empty })]));
  const load = () => api(`/guilds/${state.gid}/mes-sessions`).then(({ sessions, polls }) => root.replaceChildren(
    ...(polls.length ? [card("🗳️ Sondages de date", "Choisis toutes les dates qui te conviennent ; reclique pour retirer.", polls.map(poll))] : []),
    card("🎲 Mes sessions à venir", "Ta réponse est la même ici et sur Discord : tu peux la changer des deux côtés.", sessions.map(session), "Aucune session à venir")))
    .catch(err => { if (err.code === 401) return render(); root.replaceChildren(h("div", { class: "card cmd" }, sub(err.message))); });
  load();
  return root;
}

// recrutements ouverts du serveur : voir et postuler
function recrutOuvertsView() {
  const card = h("div", { class: "card cmd tablecard" });
  const apply = (j, s) => {
    const text = h("textarea", { rows: 5, maxlength: 1000, placeholder: "Présente-toi : ton expérience, tes disponibilités…" });
    let close;
    const btn = h("button", { class: "btn primary", type: "button", onclick: async () => {
      btn.disabled = true;
      try {
        toast((await api(`/guilds/${state.gid}/recrutements`, { method: "POST", body: { jdr: j.id, groupId: s.id, message: text.value } })).message);
        close();
      } catch (err) { toast(err.message, "err"); btn.disabled = false; }
      load();
    } }, "Envoyer ma candidature");
    close = openModal(`Postuler : ${j.name}${s.name ? ` · ${s.name}` : ""}`, h("div", { class: "card cmd" },
      h("label", {}, "Message de présentation (facultatif)", text), sub("Le MJ reçoit ta candidature, puis le bot t’envoie sa réponse en message privé."), btn));
  };
  const places = (s) => s.places === null ? `${s.used} joueur(s)` : s.free ? `${s.free} place(s) libre(s) sur ${s.places}` : "Complet : liste d’attente";
  const target = decodeURIComponent(location.hash.split("/")[4] || ""); // JDR choisi sur le site
  const item = (j) => {
    const box = h("div", { class: `recrut-item${j.id === target ? " target" : ""}` }, h("h4", { text: j.name }), sub([j.style, j.mj && `MJ : ${j.mj}`].filter(Boolean).join(" · ")));
    if (j.description) box.append(h("p", { class: "msg" }, md(j.description)));
    for (const s of j.slots) box.append(h("div", { class: "recrut-line" },
      h("div", {}, s.name ? h("strong", { text: `👥 ${s.name}` }) : null, sub(`🪑 ${places(s)}`)),
      s.mine === "membre" ? sub("✅ Tu en fais partie") : s.mine === "attente" ? sub("⏳ Candidature en attente")
        : h("button", { class: "btn primary small", type: "button", onclick: () => apply(j, s) }, "✋ Je postule")));
    return box;
  };
  const load = () => api(`/guilds/${state.gid}/recrutements`).then(({ jdrs }) => card.replaceChildren(
    h("div", { class: "tbl-head" }, h("h3", { text: "✋ Recrutements ouverts" })),
    ...(jdrs.length ? jdrs.map(item) : [h("div", { class: "empty-state", text: "Aucun JDR ne recrute pour l’instant" })])))
    .then(() => { if (target) card.querySelector(".target")?.scrollIntoView({ block: "center" }); })
    .catch(err => { if (err.code === 401) return render(); card.replaceChildren(sub(err.message)); });
  load();
  return card;
}

function journalLectureView() {
  const card = h("div", { class: "card cmd tablecard" });
  let jdrs = [], pj = "";
  const draw = () => {
    const j = jdrs.find(x => x.id === pj);
    card.replaceChildren(
      h("div", { class: "tbl-head" }, h("h3", { text: "📖 Journal des parties" }), h("span", { class: "grow" }),
        jdrSelect(jdrs, pj, (v) => { pj = v; draw(); })),
      ...(!j ? [h("div", { class: "empty-state", text: jdrs.length ? "Choisis un JDR" : "Aucun JDR" })]
        : !j.entries.length ? [h("div", { class: "empty-state", text: "Aucun résumé pour l’instant" })]
        : j.entries.map(e => {
          const text = h("p", { class: "msg" }, md(e.summary));
          return h("details", { class: "recrut-item" },
            h("summary", { text: `${fmtDate(e.startTs)}${e.group ? ` · ${e.group}` : ""} · ${e.title}` }), text);
        })));
  };
  api(`/guilds/${state.gid}/journal-lecture`).then((r) => { jdrs = r.jdrs; if (jdrs.length === 1) pj = jdrs[0].id; draw(); })
    .catch(err => card.replaceChildren(sub(err.message)));
  return card;
}

function sondagesView() {
  let jdrs = [], pj = "";
  const preset = (p) => ({ jdr: { value: pj, label: jdrs.find(j => String(j.id) === pj)?.name }, ...(p ? { sondage: p.id } : {}) });
  return listCard({
    title: "🗳️ Sondages de date en cours", cols: ["Sondage", "Disponibilités"], empty: "Aucun sondage en cours",
    load: async () => {
      jdrs = (state.overview || await loadOverview()).jdrs;
      if (!pj && jdrs.length === 1) pj = String(jdrs[0].id);
      return pj ? tableOf("sondages", `&jdr=${encodeURIComponent(pj)}`) : [];
    },
    blocked: () => pj ? null : "Choisis un JDR",
    toolbar: (redraw, reload) => jdrSelect(jdrs, pj, (v) => { pj = v; reload(); }),
    add: { label: "➕ Créer un sondage", cmd: "jdr_sondage_add", disabled: () => !pj, preset: () => preset() },
    cells: (p, reload) => [
      [h("strong", { text: p.title }), sub(`#${p.id}${p.groupName ? ` · 👥 ${p.groupName}` : ""} · ${fmtDur(p.durationMin)}`)],
      h("table", {}, p.dates.map((d, i) => h("tr", {},
        h("td", {}, fmtDate(d.ts)),
        h("td", {}, `${d.names.length} dispo`, sub(d.names.join(", ") || "—")),
        h("td", {}, rowBtn("✅ Valider", () => confirmDate(pj, p, i + 1, d.ts, reload))))))
    ],
    actions: (p, reload) => [
      rowBtn("📅 Autre date", () => openCommand("jdr_sondage_valider", { title: `Autre date pour « ${p.title} »`, preset: preset(p), onDone: reload })),
      rowBtn("🗑 Annuler", () => { if (confirm(`Annuler le sondage « ${p.title} » ?`)) quickRun("jdr_sondage_valider", { jdr: pj, sondage: p.id, annuler: true }, "Sondage annulé", reload); }, "danger")
    ]
  });
}

function playersView() {
  let jdrs = state.overview?.jdrs || [], pj = "";
  return listCard({
    title: "👥 Joueurs", cols: ["Joueur"], empty: "Aucun joueur dans ce JDR",
    load: async () => {
      jdrs = (state.overview || await loadOverview()).jdrs;
      if (!pj && jdrs.length === 1) pj = String(jdrs[0].id);
      return pj ? tableOf("players", `&jdr=${encodeURIComponent(pj)}`) : [];
    },
    blocked: () => pj ? null : "Choisis un JDR pour voir ses joueurs.",
    toolbar: (redraw, reload) => jdrs.length > 1 ? jdrSelect(jdrs, pj, (v) => { pj = v; reload(); }) : null,
    add: { label: "➕ Ajouter un joueur", cmd: "jdr_joueur_add", disabled: () => !pj, preset: () => ({ jdr: { value: pj, label: jdrs.find(j => String(j.id) === pj)?.name } }) },
    cells: (p) => [h("div", { class: "who" }, p.avatar ? h("img", { src: p.avatar, alt: "" }) : null, h("div", {}, h("strong", { text: p.name }), p.username ? sub(`@${p.username}`) : null))],
    actions: (p, reload) => [rowBtn("🗑 Retirer", () => { if (confirm(`Retirer ${p.name} de ce JDR ?`)) quickRun("jdr_joueur_del", { jdr: pj, joueur: p.id }, "Joueur retiré", reload); }, "danger")]
  });
}

function stylesView() {
  return listCard({
    title: "🎨 Styles de JDR", cols: ["Style", "JDR concernés"], empty: "Aucun style",
    load: () => tableOf("styles"),
    add: { label: "➕ Ajouter un style", cmd: "jdr_style_add" },
    cells: (x) => [h("strong", { text: `${x.emoji} ${x.label}` }), String(x.count)],
    actions: (x, reload) => [rowBtn("🗑 Supprimer", () => { if (confirm(`Supprimer le style « ${x.label} » ?`)) quickRun("jdr_style_delete", { nom: x.key }, "Style supprimé", reload); }, "danger")]
  });
}

function groupsView() {
  let jdrs = state.overview?.jdrs || [], pj = "";
  const jdrPreset = () => ({ jdr: { value: pj, label: jdrs.find(j => String(j.id) === pj)?.name } });
  return listCard({
    title: "👥 Groupes de joueurs", cols: ["Groupe", "Joueurs", "Salons"], empty: "Aucun groupe dans ce JDR",
    load: async () => {
      jdrs = (state.overview || await loadOverview()).jdrs;
      if (!pj && jdrs.length === 1) pj = String(jdrs[0].id);
      return pj ? tableOf("groups", `&jdr=${encodeURIComponent(pj)}`) : [];
    },
    blocked: () => pj ? null : "Choisis un JDR pour voir ses groupes.",
    toolbar: (redraw, reload) => jdrs.length > 1 ? jdrSelect(jdrs, pj, (v) => { pj = v; reload(); }) : null,
    add: { label: "➕ Créer un groupe", cmd: "jdr_groupe_add", disabled: () => !pj, preset: jdrPreset },
    cells: (g, reload) => [
      h("strong", { text: g.name }),
      h("div", { class: "chips" }, g.members.length
        ? g.members.map(m => h("span", { class: "chip" }, m.name, m.left ? null : h("button", {
            type: "button", title: `Retirer ${m.name} du groupe`, "aria-label": `Retirer ${m.name}`,
            onclick: () => { if (confirm(`Retirer ${m.name} du groupe « ${g.name} » ?`)) quickRun("jdr_groupe_joueur_del", { jdr: pj, groupe: g.id, joueur: m.id }, "Joueur retiré du groupe", reload); }
          }, "✕")))
        : [h("span", { class: "sub", text: "Aucun joueur" })]),
      [g.hasText ? "💬 Texte" : null, g.hasVoice ? "🔊 Vocal" : null, g.hasThread ? "🧵 Fil" : null].filter(Boolean).join(" · ") || "—"
    ],
    actions: (g, reload) => [
      rowBtn("➕ Joueur", () => openCommand("jdr_groupe_joueur_add", { title: `Ajouter un joueur à « ${g.name} »`, preset: { ...jdrPreset(), groupe: { value: g.id, label: g.name } }, onDone: reload })),
      g.hasText ? null : rowBtn("💬 Créer texte", () => quickRun("jdr_groupe_salon_add", { jdr: pj, groupe: g.id, salon_texte: true, salon_vocal: false }, "Salon créé", reload)),
      g.hasVoice ? null : rowBtn("🔊 Créer vocal", () => quickRun("jdr_groupe_salon_add", { jdr: pj, groupe: g.id, salon_texte: false, salon_vocal: true }, "Salon créé", reload)),
      g.hasThread ? null : rowBtn("🧵 Créer fil", () => quickRun("jdr_groupe_salon_add", { jdr: pj, groupe: g.id, salon_texte: false, salon_vocal: false, fil: true }, "Fil créé", reload)),
      g.hasThread
        ? rowBtn("Détacher le fil", () => { if (confirm(`Détacher le fil de « ${g.name} » ? Il reste sur Discord avec ses messages, mais le bot ne le gère plus.`)) quickRun("jdr_groupe_fil", { jdr: pj, groupe: g.id, detacher: true }, "Fil détaché", reload); })
        : rowBtn("🔗 Relier un fil existant", () => openCommand("jdr_groupe_fil", { title: `Relier un fil à « ${g.name} »`, preset: { ...jdrPreset(), groupe: { value: g.id, label: g.name }, detacher: false }, onDone: reload })),
      rowBtn("🗑 Supprimer", () => { if (confirm(`Supprimer le groupe « ${g.name} », avec son rôle${g.threadLinked ? " et ses salons ? Son fil relié est conservé." : ", ses salons et son fil ?"}`)) quickRun("jdr_groupe_del", { jdr: pj, groupe: g.id }, "Groupe supprimé", reload); }, "danger")
    ]
  });
}

function comjView() {
  let jdrs = [], pj = "";
  return listCard({
    title: "🎙️ MJ secondaires", cols: ["MJ secondaire"], empty: "Aucun MJ secondaire sur ce JDR",
    load: async () => {
      jdrs = (state.overview || await loadOverview()).jdrs.filter(j => j.canOwn);
      if (!pj && jdrs.length === 1) pj = String(jdrs[0].id);
      return pj ? tableOf("comj", `&jdr=${encodeURIComponent(pj)}`) : [];
    },
    blocked: () => pj ? null : "Choisis un JDR pour voir ses MJ secondaires.",
    toolbar: (redraw, reload) => jdrs.length > 1 ? jdrSelect(jdrs, pj, (v) => { pj = v; reload(); }) : null,
    add: { label: "➕ Ajouter un MJ secondaire", cmd: "jdr_mj2_add", disabled: () => !pj, preset: () => ({ jdr: { value: pj, label: jdrs.find(j => String(j.id) === pj)?.name } }) },
    cells: (p) => [h("div", { class: "who" }, p.avatar ? h("img", { src: p.avatar, alt: "" }) : null, h("div", {}, h("strong", { text: p.name }), p.username ? sub(`@${p.username}`) : null))],
    actions: (p, reload) => [rowBtn("🗑 Retirer", () => { if (confirm(`Retirer ${p.name} des MJ secondaires ?`)) quickRun("jdr_mj2_del", { jdr: pj, mj: p.id }, "MJ secondaire retiré", reload); }, "danger")]
  });
}

function syncView() {
  const btn = h("button", { class: "btn primary", type: "button" }, "🔄 Synchroniser");
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    await quickRun("jdr_acces_sync", {}, "Accès synchronisés");
    btn.disabled = false;
  });
  return h("div", { class: "card cmd" },
    h("h3", { text: "🔄 Synchroniser les salons" }),
    h("p", { class: "desc", text: "Réapplique les rôles gestionnaires, staff, modérateurs et spectateurs aux salons des JDR existants. À utiliser après avoir modifié les permissions d’un rôle." }),
    h("div", { class: "actions" }, btn));
}

const ROLE_TABLES = {
  mjrole: { addLabel: "🎲 Définir le rôle MJ", title: "🎲 Rôle MJ automatique", add: "jdr_mjrole_add", del: "jdr_mjrole_del", empty: "Aucun rôle MJ défini : les MJ ne reçoivent pas de rôle commun" },
  staff: { addLabel: "➕ Ajouter un rôle staff", title: "🧰 Rôles staff", add: "jdr_staff_add", del: "jdr_staff_del", empty: "Aucun rôle staff" },
  modo: { addLabel: "➕ Ajouter un rôle modérateur", title: "🔨 Rôles modérateurs", add: "jdr_modo_add", del: "jdr_modo_del", empty: "Aucun rôle modérateur" },
  gestion: { addLabel: "➕ Ajouter un gestionnaire", title: "🛡️ Rôles gestionnaires", add: "jdr_gestion_add", del: "jdr_gestion_del", empty: "Aucun rôle gestionnaire" },
  cm: { addLabel: "➕ Ajouter un rôle CM", title: "📣 Rôles CM", add: "jdr_cm_add", del: "jdr_cm_del", empty: "Aucun rôle CM" },
  spec: { addLabel: "➕ Ajouter un rôle spectateur", title: "👁️ Rôles spectateurs", add: "jdr_spec_add", del: "jdr_spec_del", empty: "Aucun rôle spectateur" }
};
function rolesView(kind) {
  const c = ROLE_TABLES[kind];
  return listCard({
    title: c.title, cols: ["Rôle"], empty: c.empty,
    load: () => tableOf(kind),
    add: { label: c.addLabel, cmd: c.add },
    cells: (r) => [h("span", { class: "role-chip", style: r.color ? `--rc:${r.color}` : null, text: r.name })],
    actions: (r, reload) => [rowBtn("🗑 Retirer", () => { if (confirm(`Retirer le rôle « ${r.name} » ?`)) quickRun(c.del, { role: r.id }, "Rôle retiré", reload); }, "danger")]
  });
}

function streamersView() {
  return listCard({
    title: "🎥 Streamers Twitch surveillés", cols: ["Streamer"], empty: "Aucun streamer surveillé",
    load: () => tableOf("streamers"),
    add: { label: "➕ Ajouter un streamer", cmd: "jdr_twitch_add" },
    cells: (r) => [h("a", { href: `https://twitch.tv/${encodeURIComponent(r.login)}`, target: "_blank", rel: "noopener noreferrer", text: r.displayName })],
    actions: (r, reload) => [rowBtn("🗑 Retirer", () => { if (confirm(`Ne plus surveiller ${r.displayName} ?`)) quickRun("jdr_twitch_delete", { streamer: r.login }, "Streamer retiré", reload); }, "danger")]
  });
}

// options d'un sélecteur de salons, rangées sous le nom de leur catégorie
function channelOptions(channels, icon = "#") {
  const groups = new Map();
  for (const c of channels) {
    const k = c.parentId || ""; // deux catégories peuvent porter le même nom
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  return [...groups.values()].map(chans => h("optgroup", { label: chans[0].parent || "Sans catégorie" }, chans.map(c => h("option", { value: c.id }, `${icon} ${c.name}`))));
}

// tableau « Réglage / Actuel / Modifier » pour les salons, le rôle et le terme
function settingsCard(title, defs) {
  const root = h("div", { class: "card cmd tablecard" }, h("h3", { text: title }));
  const body = h("div", {}, "Chargement…");
  root.append(body);

  async function load() {
    let s;
    try { s = await api(`/guilds/${state.gid}/settings`); }
    catch (err) { if (err.code === 401) return render(); body.replaceChildren(err.message); return; }

    body.replaceChildren(h("table", {},
      h("tr", {}, h("th", { text: "Réglage" }), h("th", { text: "Actuel" }), h("th", { text: "Modifier" })),
      defs.map(d => {
        const value = s[d.key];
        let current = value, input;
        if (d.type === "text") {
          input = h("input", { type: "text", maxlength: 50, placeholder: "Nouveau terme (- pour désactiver)" });
        } else {
          const isRole = d.type === "role";
          const all = isRole ? state.ctx.roles : state.ctx.channels.filter(c => d.types.includes(c.type));
          const found = (isRole ? state.ctx.roles : state.ctx.channels).find(x => x.id === value);
          const name = (x) => `${isRole ? "@" : "#"}${x.name}`;
          current = value ? (found ? `${name(found)}${found.parent ? ` (${found.parent})` : ""}` : "Introuvable (supprimé ?)") : null;
          input = h("select", {},
            h("option", { value: "" }, "Choisir…"),
            isRole ? all.map(x => h("option", { value: x.id }, name(x))) : channelOptions(all),
            isRole || d.noneLabel ? h("option", { value: "none" }, d.noneLabel || "Aucun rôle") : null);
          if (all.some(x => x.id === value)) input.value = value;
        }
        const save = () => {
          if (!input.value.trim()) return toast("Choisis d’abord une valeur", "err");
          const values = input.value === "none" ? { retirer: true } : { [d.field]: input.value };
          if (d.confirm && value && input.value !== value && !confirm(d.confirm)) return;
          if (d.path) { // réglage sans commande Discord
            return api(`/guilds/${state.gid}/${d.path}`, { method: "POST", body: input.value === "none" ? {} : values })
              .then(({ message }) => { toast(message, "ok"); return load(); }, err => toast(err.message, "err"));
          }
          quickRun(d.cmd, values, "Réglage enregistré", load);
        };
        return h("tr", {},
          h("td", {}, h("strong", { text: d.label })),
          h("td", { text: current || "❌ Non défini" }),
          h("td", {}, input, " ", h("button", { class: "btn small", onclick: save }, "Enregistrer")));
      })));
  }

  load();
  return root;
}

const notifsView = () => h("div", {}, settingsCard("🔔 Réglages des notifications", [
  { key: "general", label: "Salon des notifications (lives Twitch et annonces de session)", cmd: "jdr_annonce", field: "salon", types: [0, 5] },
  { key: "twitchRole", label: "Rôle notifié : live Twitch", cmd: "jdr_notification_twitch", field: "role", type: "role" },
  { key: "sessionRole", label: "Rôle notifié : début de session", cmd: "jdr_notification_session", field: "role", type: "role" },
  { key: "recrutRole", label: "Rôle notifié : ouverture d’un recrutement", cmd: "jdr_notification_recrutement", field: "role", type: "role" },
  { key: "socialRole", label: "Rôle notifié : réseaux sociaux (flux RSS)", path: "social-role", field: "role", type: "role" },
  { key: "term", label: "Terme recherché dans les lives", cmd: "jdr_twitch_terme", field: "terme", type: "text" }
]), h("div", { class: "card cmd" }, h("h3", { text: "🎭 Laisser les membres choisir leurs rôles" }),
  sub("Compose un message avec un bouton par rôle de notification : un clic donne le rôle, un autre le retire."),
  h("div", { class: "recrut-actions" }, h("a", { class: "btn small", href: `#/${state.gid}/admin/message` }, "Ouvrir Messages du bot"))));

// flux RSS ou comptes de réseaux sociaux (net) : une carte pour en ajouter un, puis une carte par flux
function rssView(net = false) {
  const root = h("div", {});
  const post = async (body, btn) => {
    if (btn) btn.disabled = true;
    try {
      const s = await api(`/guilds/${state.gid}/${net ? "social" : "rss"}`, { method: "POST", body });
      toast(s.message, "ok");
      if (body.action !== "test") draw(s); // un test ne vide pas une saisie en cours
    } catch (err) { if (err.code === 401) return render(); toast(err.message, "err"); }
    if (btn) btn.disabled = false;
  };
  const button = (label, cls, body, ask) => {
    const b = h("button", { class: `btn small ${cls}`, type: "button", onclick: () => { if (!ask || confirm(ask)) post(body(), b); } }, label);
    return b;
  };
  function fields(s, f) {
    const channel = h("select", {}, h("option", { value: "" }, "— choisir un salon —"), channelOptions(state.ctx.channels.filter(c => [0, 5].includes(c.type))));
    channel.value = f?.channelId || "";
    if (channel.selectedIndex < 0) channel.value = "";
    const text = h("input", { type: "text", maxlength: 300, placeholder: s.defaultText || s.networks?.find(n => n.key === f?.network)?.text || "", value: f?.text || "" });
    if (net) {
      const role = h("select", { onchange: () => { warn.hidden = !s.silent.includes(role.value); } }, h("option", { value: "" }, "Aucune mention"), state.ctx.roles.map(r => h("option", { value: r.id }, `@${r.name}`)));
      role.value = f?.roleId || "";
      if (role.selectedIndex < 0) role.value = "";
      const warn = sub("⚠️ Le bot ne peut pas mentionner ce rôle : rends-le mentionnable, ou donne au bot la permission « Mentionner @everyone, @here et tous les rôles ».");
      warn.hidden = !s.silent.includes(role.value);
      return {
        text, rows: [h("label", { class: "site-field" }, "Salon des annonces", channel), h("label", { class: "site-field" }, "Rôle à mentionner", role), warn, h("label", { class: "site-field" }, "Phrase d’annonce (facultatif)", text)],
        read: () => ({ channelId: channel.value, text: text.value, roleId: role.value })
      };
    }
    const mention = h("input", { type: "checkbox" });
    mention.checked = !!f?.mention;
    return {
      rows: [h("label", { class: "site-field" }, "Salon des annonces", channel), h("label", { class: "site-field" }, "Phrase d’annonce (facultatif)", text),
        h("label", { class: "check" }, mention, ` Mentionner le rôle réseaux sociaux${s.role ? ` (@${s.role.name})` : ""}`)],
      read: () => ({ channelId: channel.value, text: text.value, mention: mention.checked })
    };
  }
  function addSocial(s) {
    const add = fields(s), full = s.feeds.length >= s.max;
    const url = h("input", { type: "text", maxlength: 500 });
    const network = h("select", { onchange: () => paint() }, s.networks.map(n => h("option", { value: n.key }, `${n.icon} ${n.label}`)));
    const label = h("span"), help = sub("");
    const paint = () => {
      const yt = network.value === "youtube", n = s.networks.find(x => x.key === network.value);
      label.textContent = yt ? "Lien de la chaîne, @pseudo ou identifiant" : `Lien RSS du compte ${n.label}`;
      url.placeholder = yt ? "https://www.youtube.com/@machaine" : "https://rss.app/feeds/….xml";
      help.textContent = yt ? "Vidéos, Shorts et lives publiés sur la chaîne sont annoncés." : `${n.label} ne donne pas de liste publique des publications. Crée un lien RSS pour ton compte avec un service comme RSS.app (le délai et le prix dépendent du service), puis colle-le ici.`;
      add.text.placeholder = n.text;
    };
    paint();
    return h("div", { class: "card cmd" }, h("h3", { text: `📱 Réseaux sociaux (${s.feeds.length}/${s.max})` }),
      sub("Le bot annonce chaque nouvelle publication dans le salon choisi. Il regarde toutes les 10 minutes environ. Ce qui est déjà en ligne n’est pas annoncé."),
      full ? sub("Nombre maximum de comptes atteint : supprimes-en un pour en ajouter un autre.")
        : [h("label", { class: "site-field" }, "Réseau", network), h("label", { class: "site-field" }, label, url), help, ...add.rows,
          h("div", { class: "recrut-actions" }, button("Ajouter le compte", "primary", () => ({ action: "add", network: network.value, url: url.value, ...add.read() })))]);
  }
  function draw(s) {
    if (net) return root.replaceChildren(addSocial(s), ...s.feeds.map(f => feedCard(s, f)));
    const url = h("input", { type: "text", inputmode: "url", maxlength: 500, placeholder: "https://exemple.fr/rss.xml" });
    const add = fields(s);
    const full = s.feeds.length >= s.max;
    root.replaceChildren(h("div", { class: "card cmd" }, h("h3", { text: `📰 Flux RSS (${s.feeds.length}/${s.max})` }),
      sub("Le bot annonce chaque nouvel article d’un site dans le salon choisi : titre, résumé, lien et image s’il en trouve une. Il regarde toutes les 10 minutes environ. Les articles déjà en ligne ne sont pas annoncés."),
      !s.role ? sub("🔕 Aucun rôle réseaux sociaux : choisis-le dans Admin › Communauté › Notifications pour pouvoir le mentionner.")
        : !s.role.canPing ? sub(`⚠️ Le bot ne peut pas mentionner @${s.role.name} : rends ce rôle mentionnable, ou donne au bot la permission « Mentionner @everyone, @here et tous les rôles ».`) : null,
      full ? sub("Nombre maximum de flux atteint : supprimes-en un pour en ajouter un autre.")
        : [h("label", { class: "site-field" }, "Adresse du flux, ou du site s’il annonce son flux", url), ...add.rows,
          h("div", { class: "recrut-actions" }, button("Ajouter le flux", "primary", () => ({ action: "add", url: url.value, ...add.read() })))]),
    ...s.feeds.map(f => feedCard(s, f)));
  }
  function feedCard(s, f) {
    const edit = fields(s, f), n = s.networks?.find(x => x.key === f.network);
    const last = f.checkedAt ? `Dernière lecture : ${new Date(f.checkedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}` : "Pas encore lu";
    return h("div", { class: "card cmd rss-feed" }, h("h3", { text: n ? `${n.icon} ${f.title}` : f.title }), h("div", { class: "sub rss-url", text: f.url }),
      sub(!f.enabled ? "⏸️ En pause" : f.error ? `⚠️ ${f.error}` : `✅ Actif · ${last}`), ...edit.rows,
      h("div", { class: "recrut-actions" }, button("Enregistrer", "primary", () => ({ action: "save", id: f.id, ...edit.read() })),
        button("Envoyer un test", "", () => ({ action: "test", id: f.id })),
        button(f.enabled ? "Mettre en pause" : "Reprendre", "", () => ({ action: "toggle", id: f.id, enabled: !f.enabled })),
        button("Supprimer", "danger", () => ({ action: "delete", id: f.id }), `${net ? "Ne plus suivre" : "Supprimer le flux"} « ${f.title} » ?`)));
  }
  api(`/guilds/${state.gid}/${net ? "social" : "rss"}`).then(draw).catch(err => { if (err.code === 401) return render(); root.replaceChildren(h("div", { class: "card cmd" }, sub(err.message))); });
  return root;
}

// même tableau « Réglage / Actuel / Modifier », pour un JDR choisi dans la liste
// single : un seul bouton « Enregistrer » pour tout le tableau (seuls les champs modifiés sont envoyés)
function jdrSettingsCard(title, defs, { single = false, played = false, extra = null } = {}) {
  const root = h("div", { class: "card cmd tablecard" });
  let seq = 0;

  async function load() {
    const mine = ++seq;
    let s;
    try { s = await api(`/guilds/${state.gid}/jdr-settings?jdr=${encodeURIComponent(state.mjJdr || "")}`); }
    catch (err) {
      if (mine !== seq) return;
      if (err.code === 401) return render();
      if (state.mjJdr) { state.mjJdr = ""; return load(); } // JDR d’un autre serveur ou supprimé
      return root.replaceChildren(h("h3", { text: title }), err.message);
    }
    if (mine !== seq) return;

    const head = h("div", { class: "tbl-head" }, h("h3", { text: title }), h("span", { class: "grow" }),
      s.jdrs.length > 1 ? jdrSelect(s.jdrs, s.jdr, (v) => { state.mjJdr = v; load(); }) : null);
    if (!s.jdr) return root.replaceChildren(head, h("div", { class: "empty-state", text: "Choisis un JDR." }));

    const changes = []; // en mode single : un lecteur de changement par ligne
    const tooLong = [];
    const toOption = (o) => h("option", { value: o.value }, o.label);
    // options avec « group » (salons) : rangées sous le nom de leur catégorie
    const grouped = (options) => {
      const groups = new Map();
      for (const o of options) {
        const k = o.groupId || o.group;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(o);
      }
      return [...groups.values()].map(list => list[0].group ? h("optgroup", { label: list[0].group }, list.map(toOption)) : list.map(toOption));
    };

    const table = h("div", { class: "tbl-wrap" }, h("table", {},
      h("tr", {}, h("th", { text: "Réglage" }), h("th", { text: "Actuel" }), h("th", { text: "Modifier" })),
      defs.map(d => {
        const value = s[d.key];
        const options = d.options ? d.options(s) : null;
        let input;
        if (options) {
          input = h("select", {}, h("option", { value: "" }, "Choisir…"), grouped(options));
          if (options.some(o => o.value === value)) input.value = value;
        } else {
          input = rtField({ text: value, placeholder: "Descriptif du JDR (vide pour effacer)", max: 400 });
        }
        const found = options?.find(o => o.value === value);
        const current = options ? found && (found.group ? `${found.label} (${found.group})` : found.label) : value;
        const initial = input.value;
        tooLong.push(() => input.tooLong);
        changes.push(() => (input.value === initial || (options && !input.value) ? null : [d.key, input.value.trim() || "-"]));
        const save = () => {
          if (options && !input.value) return toast("Choisis d’abord une valeur", "err");
          quickRun(d.cmd, { jdr: s.jdr, [d.key]: input.value.trim() || "-" }, "Réglage enregistré", load);
        };
        return h("tr", {},
          h("td", {}, h("strong", { text: d.label })),
          !options && current ? h("td", {}, rtPreview(current)) : h("td", { text: current || d.empty || "❌ Non défini" }),
          h("td", {}, input, single ? null : [" ", h("button", { class: "btn small", type: "button", onclick: save }, "Enregistrer")]));
      })));

    const saveAll = () => {
      const values = Object.fromEntries(changes.map(read => read()).filter(Boolean));
      if (tooLong.some(read => read())) return toast("Texte trop long : la mise en forme compte aussi", "err");
      if (!Object.keys(values).length) return toast("Aucune modification à enregistrer", "err");
      quickRun(defs[0].cmd, { jdr: s.jdr, ...values }, "Profil enregistré", load);
    };
    const count = played ? h("p", {}, "🎲 Sessions déjà jouées : ", s.played.map((p, k) => [k ? " · " : "", p.name ? `${p.name} : ` : "", h("strong", { text: p.n })])) : null;
    root.replaceChildren(head, ...(count ? [count] : []), table, ...(single ? [h("div", { class: "actions" }, h("button", { class: "btn primary", type: "button", onclick: saveAll }, "Enregistrer"))] : []), ...(extra ? [extra(s.jdr)] : []));
  }

  root.append(h("h3", { text: title }), "Chargement…");
  load();
  return root;
}

const fixed = (...pairs) => () => pairs.map(([value, label]) => ({ value, label }));

const profilView = () => jdrSettingsCard("📖 Profil du JDR", [
  { key: "style", label: "Style", cmd: "jdr_profil", options: (s) => [...s.styles, { value: "none", label: "Aucun style" }] },
  { key: "statut", label: "Statut", cmd: "jdr_profil", options: fixed(["en_cours", "🟢 En cours"], ["a_venir", "🔜 À venir"], ["none", "Aucun statut"]) },
  { key: "recrutement", label: "Recrutement", cmd: "jdr_profil", options: fixed(["ouvert", "📣 Recrutement ouvert"], ["ferme", "🚫 Recrutement fermé"], ["none", "Aucun statut de recrutement"]) },
  { key: "description", label: "Description", cmd: "jdr_profil" }
], { single: true, played: true, extra: jdrImageBox });

const rappelsView = () => jdrSettingsCard("⏰ Rappels & annonces", [
  { key: "etat", label: "Rappels (24 h et 1 h avant)", cmd: "jdr_rappel", options: fixed(["on", "🔔 Activés"], ["off", "🔕 Désactivés"]) },
  { key: "salon", label: "Salon d’annonces du JDR", cmd: "jdr_annonce_salon", options: (s) => s.salons, empty: "Non défini (recherche automatique)" }
]);

const calendarView = () => settingsCard("📅 Salons du calendrier et de la liste", [
  { key: "calendar", label: "Calendrier des sessions", cmd: "jdr_calendrier_set", field: "salon", types: [0] },
  { key: "list", label: "Liste des JDR par style", cmd: "jdr_liste_send", field: "salon", types: [0] }
]);

const forumView = () => settingsCard("📚 Forum des JDR", [
  { key: "forum", label: "Salon forum des JDR", cmd: "jdr_forum_set", field: "salon", types: [15], noneLabel: "Aucun forum",
    confirm: "Les sujets de l’ancien forum créés par le bot seront supprimés. Continuer ?" }
]);

// envoi automatique du planning : jour, heure, salon et semaine publiée
const PLANNING_DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const PLANNING_WEEKS = ["Semaine en cours (S)", "Semaine suivante (S+1)"];

function planningView() {
  const root = h("div", { class: "card cmd tablecard" }, h("h3", { text: "🗓️ Envoi automatique du planning" }));
  const body = h("div", {}, "Chargement…");
  root.append(body);

  async function load() {
    let p;
    try { p = (await api(`/guilds/${state.gid}/settings`)).planning; }
    catch (err) { if (err.code === 401) return render(); body.replaceChildren(err.message); return; }

    const channels = state.ctx.channels.filter(c => [0, 5].includes(c.type));
    const option = (value, label) => h("option", { value }, label);
    const day = h("select", {}, option("", "Choisir…"), PLANNING_DAYS.map((n, i) => option(i + 1, n)));
    const time = h("input", { type: "time" });
    const channel = h("select", {}, option("", "Choisir…"), channelOptions(channels));
    const week = h("select", {}, PLANNING_WEEKS.map((n, i) => option(i, n)));

    const found = p && state.ctx.channels.find(c => c.id === p.channelId);
    if (p) {
      day.value = p.dayOfWeek;
      time.value = p.sendTime;
      if (channels.some(c => c.id === p.channelId)) channel.value = p.channelId;
      week.value = p.weekOffset;
    }

    const row = (label, current, input) => h("tr", {},
      h("td", {}, h("strong", { text: label })),
      h("td", { text: current || "❌ Non défini" }),
      h("td", {}, input));

    const save = () => {
      if (!day.value || !time.value || !channel.value) return toast("Choisis le jour, l’heure et le salon", "err");
      quickRun("jdr_planning", { jour: day.value, heure: time.value, salon: channel.value, semaine: week.value }, "Planning enregistré", load);
    };

    const actions = h("div", { class: "actions" },
      h("button", { class: "btn primary", type: "button", onclick: save }, "Enregistrer"),
      p ? [" ", h("button", { class: "btn", type: "button", onclick: () => confirm("Publier le planning maintenant dans le salon enregistré ?") && quickRun("jdr_planning", { publier: true }, "Planning publié", load) }, "Publier maintenant"),
        " ", h("button", { class: "btn danger", type: "button", onclick: () => confirm("Arrêter l’envoi automatique ?") && quickRun("jdr_planning", { desactiver: true }, "Envoi désactivé", load) }, "Désactiver")] : null);

    body.replaceChildren(
      h("p", { class: "desc", text: "Le planning est publié chaque semaine au jour et à l’heure choisis (heure de Paris), avec les descriptifs des sessions." }),
      h("div", { class: "tbl-wrap" }, h("table", {},
        h("tr", {}, h("th", { text: "Réglage" }), h("th", { text: "Actuel" }), h("th", { text: "Modifier" })),
        row("Jour", p && PLANNING_DAYS[p.dayOfWeek - 1], day),
        row("Heure", p && p.sendTime.replace(":", "h"), time),
        row("Salon", p && (found ? `#${found.name}${found.parent ? ` (${found.parent})` : ""}` : "Introuvable (supprimé ?)"), channel),
        row("Semaine publiée", p && PLANNING_WEEKS[p.weekOffset], week))),
      actions);
  }

  load();
  return root;
}

const VIEWS = {
  __transfert: () => transfertView(),
  __planning: planningView,
  __forum: forumView,
  __profil: profilView,
  __rappels: rappelsView,
  __notifs: notifsView,
  __rss: () => rssView(),
  __reseaux: () => rssView(true),
  __welcome: () => welcomeView(),
  __voice: () => voiceView(),
  __access: () => accessView(),
  __mjcard: () => mjCardView(), __mjcards: () => mjSettingsView(),
  __tickets: () => ticketSettingsView(), __tickets_ouverts: () => ticketOpenView(), __tickets_archives: () => ticketArchivesView(),
  __evenements: eventsView,
  __jdrs: jdrsView, __sessions: sessionsView, __sondages: sondagesView, __permmj: permmjView, __recrutement: recrutementView, __messages: messagesView, __logs: logsView, __journal: journalView, __journal_lecture: journalLectureView, __mes_sessions: mesSessionsView, __recrut_ouverts: recrutOuvertsView, __players: playersView, __groups: groupsView, __styles: stylesView, __streamers: streamersView,
  __roles_sync: syncView, __comj: comjView, __roles_staff: () => rolesView("staff"), __roles_modo: () => rolesView("modo"),
  __roles_mjrole: () => rolesView("mjrole"), __roles_gestion: () => rolesView("gestion"), __roles_cm: () => rolesView("cm"), __roles_spec: () => rolesView("spec")
};

// formulaires remplacés par les boutons des tableaux (les commandes restent autorisées côté serveur)
const COVERED = new Set([
  "jdr_create", "jdr_proprietaire", "jdr_historique",
  "jdr_session_add", "jdr_session_edit", "jdr_session_del", "jdr_sondage_add", "jdr_sondage_valider", "jdr_notification_recrutement",
  "jdr_joueur_list", "jdr_joueur_add", "jdr_joueur_del",
  "jdr_groupe_list", "jdr_groupe_add", "jdr_groupe_del", "jdr_groupe_joueur_add", "jdr_groupe_joueur_del", "jdr_groupe_salon_add", "jdr_groupe_fil",
  "jdr_style_liste", "jdr_style_add", "jdr_style_delete",
  "jdr_gestion_list", "jdr_gestion_add", "jdr_gestion_del",
  "jdr_cm_list", "jdr_cm_add", "jdr_cm_del",
  "jdr_spec_list", "jdr_spec_add", "jdr_spec_del",
  "jdr_twitch_liste", "jdr_twitch_add", "jdr_twitch_delete",
  "jdr_mjrole_list", "jdr_mjrole_add", "jdr_mjrole_del", "jdr_staff_list", "jdr_staff_add", "jdr_staff_del", "jdr_modo_list", "jdr_modo_add", "jdr_modo_del",
  "jdr_mj2_list", "jdr_mj2_add", "jdr_mj2_del", "jdr_acces_sync",
  "jdr_calendrier_set", "jdr_liste_send", "jdr_forum_set", "jdr_annonce", "jdr_notification_twitch", "jdr_notification_session", "jdr_twitch_terme",
  "jdr_profil", "jdr_rappel", "jdr_annonce_salon", "jdr_planning"
]);

function specialViews(which) {
  if (which === "__calendrier") return [calendarView(), embedCard(), siteCard("jdr"), siteCard("recrut"), siteCard("streamers"), siteCard("mj"), siteCard("roles")];
  if (which === "__semaine") return [weekView()];
  return VIEWS[which] ? [VIEWS[which]()] : [];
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

const endLabel = (s) => { const end = s.startTs + s.durationMin * 60000; return s.durationMin > 1440 ? fmtDate(end) : fmtHM(end); };
const sessInfo = (s) => s.event ? `${s.private ? "🔒 Événement privé" : "🎪 Événement"}${s.place ? ` · 📍 ${s.place}` : ""}` : `${s.jdrName}${s.groupName ? ` · 👥 ${s.groupName}` : ""} · ${fmtDur(s.durationMin)}`;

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
      h("div", {}, h("h3", { text: `📅 ${title}` }), h("div", { class: "sub", text: `${list.filter(s => !s.event).length} session(s)${list.some(s => s.event) ? ` · ${list.filter(s => s.event).length} événement(s)` : ""} · heure de Paris` })),
      list.some(s => !s.private) ? h("button", { class: "btn small", onclick: () => copyText(weekText(title, list)) }, "📋 Copier pour Discord") : null);

    const note = limited ? h("div", { class: "sub", text: "Les descriptifs des JDR que tu ne gères pas ne sont pas affichés." }) : null;

    if (loading) return h("div", {}, head, h("div", { class: "empty-state" }, "Chargement…"));
    if (!list.length) return h("div", {}, head, h("div", { class: "empty-state" }, "Rien de prévu cette semaine."));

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
        h("div", { class: "wk-time" }, `${fmtHM(s.startTs)} → ${endLabel(s)}`, s.durationMin <= 1440 && parisKey(end) !== k ? h("small", { text: " (+1j)" }) : null),
        h("div", { class: "wk-body" },
          h("strong", { text: s.title }),
          h("div", { class: "sub", text: sessInfo(s) + (s.event ? "" : ` · #${s.id}`) }),
          s.description ? h("div", { class: "msg wk-desc" }, md(s.description)) : null)));
    }

    return h("div", {}, head, note, days);
  }

  // même mise en forme que /jdr_session_semaine, à coller dans un salon d'annonces
  function weekText(title, list) {
    const blocks = list.filter(s => !s.private).map(s => {
      const d = fromKey(parisKey(s.startTs));
      const end = s.startTs + s.durationMin * 60000;
      return `**${FULL_WEEK_DAYS[(d.getUTCDay() + 6) % 7]} ${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)} · ${fmtHM(s.startTs)} → ${endLabel(s)}${s.durationMin <= 1440 && parisKey(end) !== parisKey(s.startTs) ? " (+1j)" : ""}**\n` +
        (s.event ? `🎪 **${s.title}** — *Événement${s.private ? " privé" : ""}*${s.place ? ` · 📍 ${s.place}` : ""}` : `**${s.title}** — *${s.jdrName}*${s.groupName ? ` · 👥 ${s.groupName}` : ""} \`#${s.id}\``) + (s.description ? `\n${s.description}` : "");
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
          title: n ? `${n} au programme` : null,
          onclick: () => pick(mk)
        }, h("span", { text: day.getUTCDate() }), n ? h("em", { text: n }) : null));
      }
      grid.append(row);
    }

    root.replaceChildren(head, grid, h("div", { class: "wk-list" }, weekList()), agenda);
  }

  const agenda = exportBox(); // créé une fois : les cases cochées restent
  load();
  return root;
}

// ---------- intégration du calendrier sur un site externe (administrateurs) ----------
function exportBox() {
  const gid = state.gid;
  const box = h("details", {}, h("summary", { text: "📅 Ajouter à mon agenda (.ics)" }));
  api(`/guilds/${gid}/ics/filtres`).then(({ jdrs, publicUrl }) => {
    const picked = new Set();
    const query = () => picked.size ? `?s=${[...picked].join(",")}` : "";
    const link = h("a", { class: "btn small", href: `/api/guilds/${gid}/ics/sessions.ics` }, "Télécharger");
    const field = publicUrl ? h("input", { type: "text", readonly: true, value: publicUrl, onclick: (e) => e.target.select() }) : null;
    const check = (value, label) => h("div", {}, h("label", { class: "check" }, h("input", { type: "checkbox", onchange: (e) => {
      if (e.target.checked) picked.add(value); else picked.delete(value);
      link.href = `/api/guilds/${gid}/ics/sessions.ics${query()}`;
      if (field) field.value = publicUrl + query();
    } }), ` ${label}`));
    box.append(sub("Sans case cochée : tout le calendrier."));
    for (const j of jdrs) {
      box.append(...(j.groups.length
        ? [check(j.id, `${j.name} (tous les groupes)`), ...j.groups.map(g => check(`${j.id}.${g.id}`, `↳ ${g.name}`))]
        : [check(j.id, j.name)]));
    }
    box.append(link);
    if (!field) return box.append(sub("Abonnement automatique indisponible : un administrateur doit activer le calendrier public."));
    box.append(sub("Abonnement (mise à jour automatique) :"),
      h("button", { class: "btn small", type: "button", onclick: () => { location.href = field.value.replace(/^https?:/, "webcal:"); } }, "📲 S’abonner"), " ",
      h("button", { class: "btn small", type: "button", onclick: () => navigator.clipboard.writeText(field.value).then(() => toast("Lien copié"), () => field.select()) }, "📋 Copier le lien"),
      field);
  }).catch(() => box.append(sub("Export indisponible pour le moment")));
  return box;
}

const iframeCode = (url, title) => `<iframe src="${url}" style="width:100%;height:900px;border:0" loading="lazy" title="${title}"></iframe>`;
// code à coller sur le site + boutons Copier et Aperçu
function iframeBox(url, title) {
  const code = iframeCode(url, title);
  const area = h("textarea", { rows: 4, readonly: true }, code);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); toast("Code copié", "ok"); }
    catch { area.select(); toast("Copie le code sélectionné", "err"); }
  };
  return [area, h("button", { class: "btn small", onclick: copy }, "📋 Copier le code"), " ",
    h("a", { href: url, target: "_blank", rel: "noopener", class: "btn small" }, "Aperçu"), " "];
}

// lien seul, pour ce qui ne s'affiche pas dans une page
function linkBox(url) {
  const field = h("input", { type: "text", readonly: true, value: url, "aria-label": "Lien à coller dans les réglages du site" });
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast("Lien copié", "ok"); }
    catch { field.select(); toast("Copie le lien sélectionné", "err"); }
  };
  return [h("div", { class: "site-field" }, field), h("button", { class: "btn small", onclick: copy }, "📋 Copier le lien"), " "];
}

function embedCard() {
  const root = h("div", { class: "card cmd" });
  const url = `/guilds/${state.gid}/embed`;

  async function call(body) {
    try { draw(await api(url, body ? { method: "POST", body } : {})); }
    catch (err) { if (err.code === 401) return render(); toast(err.message, "err"); }
  }

  function draw(c) {
    const title = h("h3", { text: "📅 Calendrier sur un site" });
    const check = h("input", { type: "checkbox" });
    check.checked = c.showDescriptions;
    const option = h("label", {}, check, " Afficher les descriptions (visibles par tout le monde)");

    if (!c.enabled) {
      return root.replaceChildren(title, option,
        h("button", { class: "btn small", onclick: () => call({ showDescriptions: check.checked }) }, "Intégrer"));
    }

    check.addEventListener("change", () => call({ showDescriptions: check.checked }));
    root.replaceChildren(title, option, ...iframeBox(c.url, "Sessions JDR"),
      h("button", { class: "btn small", onclick: () => confirm("L’ancien code ne fonctionnera plus. Continuer ?") && call({ regenerate: true, showDescriptions: check.checked }) }, "Nouveau lien"), " ",
      h("button", { class: "btn small", onclick: () => confirm("Désactiver l’intégration ?") && call({ disable: true }) }, "Désactiver"));
  }

  call();
  return root;
}

// listes à intégrer sur un site : chacune a son interrupteur et son lien
function siteCard(kind) {
  const recrut = kind === "recrut";
  const [title, name, about] = {
    jdr: ["🎭 Liste des JDR sur un site", "Liste des JDR", "Tous les JDR du serveur. Un clic ouvre la fiche : statut, recrutement, style, description et sessions jouées."],
    recrut: ["✋ JDR qui recrutent sur un site", "JDR qui recrutent", "Les JDR dont le recrutement est ouvert. « Je postule » ouvre le panel, la connexion Discord, puis la page des recrutements."],
    streamers: ["📺 Streamers sur un site", "Streamers", "Les streamers Twitch suivis par le bot sur ce serveur, avec un lien vers leur chaîne."],
    mj: ["🎙️ Fiches des MJ sur un site", "Nos MJ", "Les MJ qui ont rempli leur fiche et accepté de la montrer sur le site : photo, présentation, JDR et groupes."],
    roles: ["🔑 Rôles Discord pour le site", "Rôles", "Donne à ton site le nom des rôles du serveur, pour choisir qui peut le gérer. Le lien ne montre que les noms et les identifiants des rôles, jamais les membres. Garde-le pour toi."]
  }[kind];
  const root = h("div", { class: "card cmd" });
  const call = async (body) => {
    try { draw(await api(`/guilds/${state.gid}/site/${kind}`, body ? { method: "POST", body } : {})); if (body) toast("Enregistré", "ok"); }
    catch (err) { if (err.code === 401) return render(); toast(err.message, "err"); if (body) call(); }
  };
  function draw(c) {
    const on = h("input", { type: "checkbox", role: "switch", class: "switch" });
    const mj = h("input", { type: "checkbox" });
    const invite = recrut ? h("input", { type: "text", inputmode: "url", value: c.invite, placeholder: "https://discord.gg/…", maxlength: 80 }) : null;
    on.checked = c.enabled; mj.checked = c.showMj;
    const save = (more = {}) => call({ enabled: on.checked, showMj: mj.checked, invite: invite?.value || "", ...more });
    on.addEventListener("change", () => save());
    mj.addEventListener("change", () => save({ enabled: c.enabled }));
    invite?.addEventListener("change", () => save({ enabled: c.enabled }));
    root.replaceChildren(h("h3", { text: title }),
      sub(about),
      h("label", { class: "recrut-line" }, h("strong", { text: kind === "roles" ? (c.enabled ? "Activé" : "Désactivé") : c.enabled ? "Activée" : "Désactivée" }), on),
      kind === "streamers" || kind === "roles" || kind === "mj" ? "" : h("label", {}, mj, " Afficher le nom des MJ (visible par tout le monde)"),
      recrut ? h("label", { class: "site-field" }, "Invitation au serveur Discord, pour les visiteurs qui n’en sont pas membres (facultatif)", invite) : "",
      ...(c.enabled ? [...(kind === "roles" ? linkBox(c.url) : iframeBox(c.url, name)),
        h("button", { class: "btn small", onclick: () => confirm("L’ancien code ne fonctionnera plus. Continuer ?") && save({ regenerate: true }) }, "Nouveau lien")] : [])
    );
  }
  call();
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
        h("a", { class: "btn invite-bot", href: helpLink("") }, "❓ Comment ça marche ?"),
        h("a", { class: "btn invite-bot", href: "/contact" }, "✉️ Nous contacter"),
        h("a", { class: "btn invite-bot", href: BOT_INVITE, target: "_blank", rel: "noopener noreferrer" }, "➕ Inviter le bot sur mon serveur"))));
}

// liens présents en bas de toutes les pages (aussi écrits dans conditions, confidentialite et contact .html)
function siteFooter() {
  return h("footer", { class: "site-foot" },
    h("a", { href: "#/" }, "Accueil"),
    h("a", { href: "/conditions" }, "Conditions d’utilisation"),
    h("a", { href: "/confidentialite" }, "Politique de confidentialité"),
    h("a", { href: "/contact" }, "Contact"));
}

// ---------- coquille ----------
function setRoute() {
  const [, gid, menu, section] = location.hash.split("/");
  state.gid = gid || null; state.menu = menu || null; state.section = section || null;
}

async function loadGuild() {
  state.ctx = null; state.overview = null;
  state.ctx = await api(`/guilds/${state.gid}/context`);
  await refreshOverview(); // sinon l’accueil du serveur reste sur « Chargement… »
}

// menu déroulant de l'en-tête : on reste sur la même section (accueil du serveur si elle n'y est pas accessible)
function guildSelect() {
  return h("select", {
    class: "tb-select guild-select", "aria-label": "Changer de serveur",
    onchange: (e) => {
      state.mjJdr = "";
      location.hash = `#/${e.target.value}${state.menu && state.section ? `/${state.menu}/${state.section}` : ""}`;
    }
  }, state.me.guilds.map(g => h("option", { value: g.id, selected: g.id === state.gid }, g.name)));
}

// ---------- menu de gauche : chaque menu se déplie, un seul ouvert à la fois ----------
const menuPath = (m, s) => { const g = m.groups?.find(x => x.id === s.group); return `${m.icon} ${m.label}${g ? ` › ${g.icon} ${g.label}` : ""}`; };
function navFold(label, open, content, cls = "") {
  const box = h("details", { class: `nav-fold ${cls}` }, h("summary", { onclick: () => { if (!box.open) for (const d of box.parentElement.children) if (d !== box && d.tagName === "DETAILS") d.open = false; } }, label), h("div", {}, content));
  box.open = open;
  return box;
}
// link(menu, section, libellé) crée le lien ; current(section) : page affichée ; alone : une entrée seule devient un lien direct
function navMenus(menus, link, current, alone) {
  const single = (m) => alone && m.sections.length === 1;
  const only = menus.filter(m => !single(m)).length === 1; // un seul menu à déplier : autant l'ouvrir
  return menus.map(m => {
    if (single(m)) return link(m, m.sections[0], `${m.icon} ${m.label}`);
    const links = (list) => list.map(s => link(m, s, `${s.icon} ${s.label}`));
    const here = (list) => list.some(s => current(m, s));
    const inside = (g) => m.sections.filter(s => s.group === g.id);
    return navFold(`${m.icon} ${m.label}`, only || here(m.sections), [
      ...(m.groups || []).filter(g => inside(g).length).map(g => navFold(`${g.icon} ${g.label}`, here(inside(g)), links(inside(g)), "nav-sub")),
      ...links(m.sections.filter(s => !m.groups?.some(g => g.id === s.group)))
    ]);
  });
}

function shell() {
  const { ctx } = state;
  const menu = ctx.menus.find(m => m.id === state.menu);
  const section = menu?.sections.find(s => s.id === state.section);

  const nav = h("nav", { id: "nav" }, h("a", { href: `#/${state.gid}`, class: !section ? "on" : "" }, "🏠 Accueil"),
    navMenus(ctx.menus, (m, s, label) => h("a", { href: `#/${state.gid}/${m.id}/${s.id}`, class: s === section ? "on" : "", "aria-current": s === section ? "page" : null }, label), (m, s) => s === section, true));

  const main = h("main");
  if (!section) main.append(...homeView());
  else {
    main.append(h("h1", {}, `${section.icon} ${section.label}`), h("p", { class: "sub" }, `${menuPath(menu, section)} · `,
      h("a", { href: helpLink(`${menu.id}/${section.id}`) }, "Comment ça marche ?")));
    for (const c of section.commands) {
      if (c.startsWith("__")) main.append(...specialViews(c));
      else if (!COVERED.has(c)) { const card = commandCard(c); if (card) main.append(card); }
    }
  }
  main.append(siteFooter());

  const header = h("header", {},
    h("button", { class: "btn small", id: "burger", onclick: () => nav.classList.toggle("open") }, "☰"),
    h("a", { class: "btn small to-home", href: "#/", title: "Accueil du bot", "aria-label": "Accueil du bot" }, "🎲", h("span", { text: " Accueil du bot" })),
    guildSelect(),
    h("span", { class: "grow" }),
    h("a", { class: "btn small", href: helpLink("") }, "❓ Aide"),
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
      h("a", { class: "btn primary", href: `/auth/login${state.gid ? `?vers=${encodeURIComponent(location.hash)}` : ""}` }, "Se connecter avec Discord"),
      h("p", { style: "font-size:.8rem;margin-top:1.2rem" }, "Seule ton identité Discord est lue ; tes droits viennent de tes rôles sur le serveur.")), siteFooter());
}

// venu d'un site pour postuler, mais pas encore membre du serveur Discord
function joinView({ name, invite }) {
  return h("div", { class: "landing" }, h("div", { class: "card login" },
    h("h2", { text: "Rejoins d’abord le serveur" }),
    h("p", { text: `Pour postuler, tu dois être membre du serveur Discord « ${name} ».` }),
    invite ? h("p", {}, h("a", { class: "btn discord", href: invite, target: "_blank", rel: "noopener noreferrer" }, "💬 Rejoindre le serveur")) : null,
    h("p", {}, h("button", { class: "btn primary", type: "button", onclick: render }, "C’est fait, continuer"), " ",
      h("a", { class: "btn", href: "#/" }, "Mes serveurs"))), siteFooter());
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
    h("p", { style: "text-align:center" }, h("button", { class: "btn small", onclick: async () => { await api("/logout", { method: "POST" }).catch(() => {}); state.me = null; render(); } }, "Déconnexion"))), siteFooter());
}

async function renderHelp() {
  const hash = location.hash;
  try {
    if (!helpData) {
      const res = await fetch("/help.json");
      if (!res.ok) throw new Error();
      helpData = await res.json();
    }
  } catch {
    toast("Aide indisponible, réessaie dans un instant", "err");
    location.hash = "#/";
    return;
  }
  if (location.hash !== hash) return; // on a changé de page entre-temps
  window.scrollTo(0, 0);
  $app.replaceChildren(helpView(hash.split("/").slice(2).join("/"), state.me ? state.ctx : null));
}

async function render() {
  if (location.hash === "#/aide" || location.hash.startsWith("#/aide/")) return renderHelp();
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
    if (err.join) return $app.replaceChildren(joinView(err.join));
    toast(err.message, "err");
    location.hash = "#/";
    return;
  }

  $app.replaceChildren(shell());
}

window.addEventListener("hashchange", render);
render();

// Petits écrans : les tableaux s'affichent en fiches (voir style.css), chaque case reprend le titre de sa colonne
new MutationObserver(() => {
  for (const table of document.querySelectorAll(".tablecard table")) {
    const titles = [...table.querySelectorAll("th")].map(th => th.textContent);
    for (const td of table.querySelectorAll("td:not([data-label])")) {
      if (titles[td.cellIndex]) td.dataset.label = titles[td.cellIndex];
    }
  }
}).observe(document.body, { childList: true, subtree: true });
