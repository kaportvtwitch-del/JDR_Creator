// Admin › Transfert du serveur : anciens rôles → nouveaux rôles, JDR et groupes
// (utilise h, api, toast, state, sub, render, openCommand de app.js)
const TR_STATUS = {
  running: "⏳ Transfert en cours", stopped: "⏸️ Transfert en pause", done: "✅ Transfert terminé",
  undoing: "↩️ Annulation en cours", undo_partial: "⚠️ Annulation incomplète", undone: "↩️ Transfert annulé"
};
const TR_ICONS = { 0: "#", 2: "🔊", 4: "📁", 5: "📣", 13: "🎙️", 15: "💬", 16: "🖼️" };
const trNorm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "").replace(/s$/, "");
// fonction probable d'après le nom de l'ancien rôle
const trGuess = (name) => {
  const n = trNorm(name);
  return /spect/.test(n) ? "spec" : /modo|moderat/.test(n) ? "modo" : /staff/.test(n) ? "staff" : /^cm$|community/.test(n) ? "cm" : "";
};

function transfertView() {
  const root = h("div", { "data-transfert": "1" });
  const key = `jdr-transfert-${state.gid}`;
  const path = `/guilds/${state.gid}/transfert`;
  let data = null, draft = { roles: {}, channels: {}, copyAccess: true, copyPerms: true, cleanup: true };
  // brouillon gardé dans ce navigateur : une longue liste ne se perd pas en changeant de page
  try { draft = { ...draft, ...JSON.parse(localStorage.getItem(key)) }; } catch {}
  const track = h("div"), form = h("div"), result = h("div");
  root.append(track, form);

  const fail = (err) => { if (err.code === 401) return render(); toast(err.message, "err"); };
  const changed = () => {
    result.replaceChildren(); // la simulation affichée ne correspond plus
    try { localStorage.setItem(key, JSON.stringify(draft)); } catch {}
  };
  const post = (body) => api(path, { method: "POST", body });

  // valeur d'une liste déroulante <-> destination envoyée au bot
  const toTarget = (d) => {
    const [kind, id] = d.to.split(":");
    return kind === "new" ? { kind, name: d.name } : kind === "keep" || kind === "delete" ? { kind } : kind === "role" ? { kind, id } : kind === "group" ? { kind, id: Number(id) } : { kind, jdr: id };
  };
  const plan = () => ({
    copyAccess: draft.copyAccess, copyPerms: draft.copyPerms, cleanup: draft.cleanup,
    roles: data.roles.filter(r => draft.roles[r.id]?.to).map(r => ({ from: r.id, to: toTarget(draft.roles[r.id]), fn: draft.roles[r.id].fn || null })),
    channels: data.channels.filter(c => draft.channels[c.id]?.name || draft.channels[c.id]?.jdr).map(c => ({ id: c.id, ...draft.channels[c.id] }))
  });

  // ---------- suivi ----------
  function drawTrack(t) {
    if (!t) return track.replaceChildren();
    const p = t.progress || { done: 0, total: 0, failed: 0, errors: [], step: "" };
    const active = ["running", "undoing"].includes(t.status);
    const act = (action, label, cls, ask) => h("button", { class: `btn ${cls}`, type: "button", onclick: async (e) => {
      if (ask && !confirm(ask)) return;
      e.target.disabled = true;
      try { drawTrack((await post({ action })).transfer); poll(); } catch (err) { fail(err); e.target.disabled = false; }
    } }, label);
    const bar = h("progress", { class: "tr-bar", max: String(p.total || 1), "aria-label": "Avancement" });
    if (p.total) bar.value = p.done;
    const n = t.counts;
    const canUndo = ["done", "stopped", "undo_partial"].includes(t.status);

    track.replaceChildren(h("div", { class: "card cmd" },
      h("h3", { text: TR_STATUS[t.status] }),
      active ? h("div", {}, bar, sub(`${p.step}${p.total ? ` — ${p.done} / ${p.total}` : ""}. Tu peux fermer cette page, le bot continue.`)) : null,
      t.status !== "undone" ? h("p", { text: `${n.create || 0} rôle(s) créé(s) · ${n.role || 0} attribution(s) · ${n.access || 0} accès de salon recopié(s) · ${n.channel || 0} salon(s) modifié(s)${n.del ? ` · ${n.del} ancien(s) rôle(s) supprimé(s)` : ""}${n.take ? ` · ${n.take} retrait(s)` : ""}` }) : null,
      p.failed ? h("details", { open: !active }, h("summary", { text: `⚠️ ${p.failed} échec(s)` }), h("ul", {}, p.errors.map(e => h("li", { text: e })))) : null,
      t.old.length ? h("div", {},
        h("h4", { text: t.cleanup || t.old.some(o => o.kept) ? "🧹 Anciens rôles encore présents" : "🧹 Anciens rôles à supprimer sur Discord" }),
        sub("Si tu supprimes toi-même un ancien rôle dans Discord, l’annulation n’est plus possible."),
        h("ul", {}, t.old.map(o => h("li", {}, h("strong", { text: o.name }), ` → ${o.to} : `,
          o.kept ? `⚠️ gardé, ${o.kept}` : o.missing ? `⚠️ ${o.missing} membre(s) sans le nouveau rôle` : "✅ tout le monde a le nouveau rôle",
          o.used.length && !o.kept ? ` · ⚠️ encore utilisé par le bot (${o.used.join(", ")})` : "")))) : null,
      h("div", { class: "actions" },
        t.status === "running" ? act("stop", t.stopping ? "Pause demandée…" : "⏸️ Mettre en pause", "") : null,
        t.status === "stopped" ? act("resume", "▶️ Reprendre", "primary") : null,
        t.status === "done" && (p.failed || t.old.some(o => o.missing || o.kept)) ? act("resume", "🔁 Relancer ce qui manque", "primary") : null,
        canUndo ? act("undo", "↩️ Tout annuler", "danger", `Annuler le transfert ? Les rôles donnés et créés, les accès et les salons modifiés reviennent à leur état d’avant.${n.del ? " Les rôles supprimés sont recréés et rendus à leurs membres : ils ont un nouvel identifiant." : ""}`) : null)));
  }

  let timer = null;
  function poll() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!root.isConnected) return; // page quittée
      try {
        const { transfer } = await api(`${path}/suivi`);
        drawTrack(transfer);
        if (["running", "undoing"].includes(transfer?.status)) return poll();
        load();
      } catch (err) { if (err.code === 401) return render(); poll(); }
    }, 2000);
  }

  // ---------- configuration ----------
  const jdrGroups = () => data.jdrs.map(j => h("optgroup", { label: `JDR : ${j.name}` },
    h("option", { value: `players:${j.id}` }, `🎲 Joueurs de ${j.name}`), h("option", { value: `mj:${j.id}` }, `👑 MJ de ${j.name}`),
    j.groups.map(g => h("option", { value: `group:${g.id}` }, `👥 ${j.name} › ${g.name}`))));

  function roleRow(r) {
    const d = () => (draft.roles[r.id] ||= { to: "", name: r.name, fn: "" });
    const saved = draft.roles[r.id];
    const to = h("select", { "aria-label": `Nouveau rôle pour ${r.name}` },
      h("option", { value: "" }, "— Ne rien faire —"), h("option", { value: "new" }, "✨ Créer un nouveau rôle"),
      h("option", { value: "keep" }, "📌 Garder ce rôle, lui donner une fonction"),
      r.removable ? h("option", { value: "delete" }, "🗑️ Supprimer ce rôle") : null,
      h("optgroup", { label: "Rôles existants" }, data.roles.filter(x => x.target && x.id !== r.id).map(x => h("option", { value: `role:${x.id}` }, x.name))), jdrGroups());
    const name = h("input", { type: "text", maxlength: 100, "aria-label": `Nom du nouveau rôle pour ${r.name}` });
    const fn = h("select", { "aria-label": `Fonction dans le bot pour ${r.name}` }, h("option", { value: "" }, "— Aucune —"), data.functions.map(f => h("option", { value: f.key }, f.label)));
    to.value = saved?.to || "";
    if (saved?.to && to.value !== saved.to) { to.value = ""; saved.to = ""; } // rôle ou JDR supprimé depuis
    name.value = saved?.name || r.name;
    fn.value = saved?.fn || "";
    const paint = () => { name.hidden = to.value !== "new"; fn.hidden = !/^(new|keep|role:)/.test(to.value); };
    to.addEventListener("change", () => {
      const v = d();
      v.to = to.value; v.name = name.value;
      if (/^(new|keep|role:)/.test(v.to) && !v.fn) fn.value = v.fn = trGuess(r.name);
      paint(); changed();
    });
    name.addEventListener("input", () => { d().name = name.value; changed(); });
    fn.addEventListener("change", () => { d().fn = fn.value; changed(); });
    paint();
    return h("tr", {}, h("td", {}, h("span", { class: "role-chip", style: r.color ? `--rc:${r.color}` : null, text: r.name }), sub(`${r.count} membre(s)`)), h("td", {}, to, name), h("td", {}, fn));
  }

  function channelRow(c) {
    const d = () => (draft.channels[c.id] ||= { name: "", jdr: "" });
    const saved = draft.channels[c.id];
    const name = h("input", { type: "text", maxlength: 100, placeholder: c.name, "aria-label": `Nouveau nom de ${c.name}`, oninput: () => { d().name = name.value.trim(); changed(); } });
    name.value = saved?.name || "";
    const jdr = c.type === 4 ? null : h("select", { "aria-label": `JDR où ranger ${c.name}`, onchange: () => { d().jdr = jdr.value; changed(); } },
      h("option", { value: "" }, "— Laisser à sa place —"), data.jdrs.map(j => h("option", { value: j.id }, j.name)));
    if (jdr) { jdr.value = saved?.jdr || ""; if (saved?.jdr && !jdr.value) saved.jdr = ""; }
    return h("tr", {}, h("td", {}, `${TR_ICONS[c.type] || "#"} ${c.name}`, c.parent ? sub(c.parent) : null), h("td", {}, name), h("td", {}, jdr));
  }

  // propositions : seulement pour les lignes vides, tout reste modifiable
  function suggest() {
    let n = 0;
    for (const r of data.roles) {
      if (draft.roles[r.id]?.to) continue;
      const x = trNorm(r.name);
      const jdr = data.jdrs.find(j => trNorm(j.name).length > 2 && x.includes(trNorm(j.name)));
      const twin = data.roles.find(o => o.id !== r.id && o.target && trNorm(o.name) === x && !draft.roles[o.id]?.to && !Object.values(draft.roles).some(v => v.to === `role:${r.id}`));
      const to = jdr ? `${/^(mj|gm|dm)|(mj|gm|dm)$/.test(x.replace(trNorm(jdr.name), "")) ? "mj" : "players"}:${jdr.id}` : twin && twin.count < r.count ? `role:${twin.id}` : "";
      if (!to) continue;
      draft.roles[r.id] = { to, name: r.name, fn: jdr ? "" : trGuess(r.name) };
      n++;
    }
    changed(); drawForm();
    toast(n ? `${n} correspondance(s) proposée(s) : vérifie-les` : "Aucune correspondance évidente trouvée");
  }

  async function preview(btn) {
    btn.disabled = true;
    const sent = plan();
    try {
      const r = await post({ action: "preview", plan: sent });
      const sure = h("input", { type: "checkbox" });
      const go = h("button", { class: "btn primary", type: "button", onclick: async () => {
        if ((r.sensitive.length || r.removals.length) && !sure.checked) return toast("Coche d’abord la confirmation", "err");
        go.disabled = true;
        try {
          const x = await post({ action: "start", plan: sent, confirmed: sure.checked });
          result.replaceChildren(); form.hidden = true;
          drawTrack(x.transfer); poll(); track.scrollIntoView();
        } catch (err) { fail(err); go.disabled = false; }
      } }, "🚚 Lancer le transfert");
      const list = (title, items) => (items.length ? [h("h4", { text: title }), h("ul", {}, items.map(i => h("li", { text: i })))] : null);
      result.replaceChildren(h("div", { class: "card cmd" }, h("h3", { text: "🔍 Simulation (rien n’a encore changé)" }),
        list("⛔ À corriger avant de lancer", r.blockers), list("⚠️ À savoir", r.warnings),
        list("Rôles", r.roles.map(x => (x.kind === "keep" ? `${x.from} : gardé` : x.kind === "delete" ? `${x.from} : 🗑️ supprimé` : `${x.from} → ${x.to}${x.kind === "new" ? " (créé)" : ""} : ${x.give} membre(s) le recevront${x.people - x.give ? `, ${x.people - x.give} l’ont déjà` : ""}`)
          + (x.kind === "delete" ? "" : { deleted: " · ancien rôle retiré puis supprimé", removed: " · ancien rôle retiré", kept: " · ⚠️ ancien rôle gardé" }[x.removal] || "")
          + (x.fn ? ` · fonction ${x.fn}` : "") + (x.access.length ? ` · accès recopiés dans ${x.access.length} salon(s) : ${x.access.slice(0, 6).join(", ")}${x.access.length > 6 ? "…" : ""}` : ""))),
        list("Salons", r.channels.map(x => x.from + (x.to ? ` → renommé « ${x.to} »` : "") + (x.jdr ? ` → rangé dans ${x.jdr}, avec les accès de ce JDR` : ""))),
        r.sensitive.length || r.removals.length ? h("div", { class: "tr-power" }, list("👑 Rôles à pouvoirs", r.sensitive.map(x => `${x.from} → ${x.to} : ${x.count} membre(s)`)),
          list("🗑️ Anciens rôles retirés et supprimés", r.removals.map(x => `${x.from} : ${x.count} membre(s)${x.erase ? ", sans nouveau rôle à la place" : x.stays ? " le perdent, mais le rôle reste sur le serveur" : ""}`)),
          h("label", { class: "check" }, sure, ` J’ai vérifié ${[r.sensitive.length && "les droits donnés", r.removals.length && "les rôles retirés ou supprimés"].filter(Boolean).join(" et ")}`)) : null,
        r.blockers.length ? null : h("div", { class: "actions" }, go)));
      result.scrollIntoView({ behavior: "smooth" });
    } catch (err) { fail(err); }
    btn.disabled = false;
  }

  function drawForm() {
    const option = (k, label, help) => {
      const box = h("input", { type: "checkbox", role: "switch", class: "switch", onchange: () => { draft[k] = box.checked; changed(); } });
      box.checked = draft[k];
      return h("label", { class: "recrut-line" }, h("span", {}, h("strong", { text: label }), sub(help)), box);
    };
    const btn = (label, run, cls = "") => h("button", { class: `btn small ${cls}`, type: "button", onclick: run }, label);
    const table = (heads, rows) => h("div", { class: "tbl-wrap" }, h("table", { class: "tr-table" }, h("tr", {}, heads.map(t => h("th", { text: t }))), rows));
    const check = h("button", { class: "btn primary", type: "button", onclick: () => preview(check) }, "🔍 Simuler le transfert");
    form.replaceChildren(
      h("div", { class: "card cmd tablecard" },
        h("div", { class: "tbl-head" }, h("h3", { text: "🏷️ Ancien rôle → nouveau rôle" }), h("span", { class: "grow" }),
          btn("🎭 Créer un JDR", () => openCommand("jdr_create", { onDone: load })), btn("👥 Créer un groupe", () => openCommand("jdr_groupe_add", { onDone: load })), btn("🪄 Proposer", suggest),
          btn("Tout vider", () => { if (confirm("Vider toutes les correspondances ?")) { draft.roles = {}; draft.channels = {}; changed(); drawForm(); } })),
        sub("Le bot donne le nouveau rôle, puis retire et supprime l’ancien si l’option du bas est activée. Crée d’abord tes JDR et groupes pour pouvoir y envoyer leurs joueurs."),
        table(["Ancien rôle", "Devient", "Fonction dans le bot"], data.roles.map(roleRow))),
      h("details", { class: "card cmd tablecard", open: Object.values(draft.channels).some(c => c.name || c.jdr) },
        h("summary", {}, h("strong", { text: "📁 Salons existants : renommer, ranger dans un JDR (facultatif)" })),
        sub("Un salon rangé dans un JDR garde ses messages et prend les accès de ce JDR."),
        table(["Salon", "Nouveau nom", "Ranger dans"], data.channels.map(channelRow))),
      h("div", { class: "card cmd" }, h("h3", { text: "⚙️ Options" }),
        option("cleanup", "Retirer et supprimer les anciens rôles", "Chaque membre reçoit d’abord le nouveau rôle. L’ancien est supprimé quand plus personne n’en a besoin. Coupé : les membres gardent aussi leur ancien rôle."),
        option("copyAccess", "Recopier les accès aux salons publics", "Le nouveau rôle voit les mêmes salons que l’ancien : rien ne se ferme quand tu supprimes l’ancien."),
        option("copyPerms", "Recopier les permissions du serveur", "Pour les rôles créés par le transfert."),
        h("div", { class: "actions" }, check)), result);
  }

  async function load() {
    try {
      data = await api(path);
      drawTrack(data.transfer);
      const t = data.transfer?.status;
      // un transfert commencé se termine ou s'annule avant d'en préparer un autre
      form.hidden = ["running", "undoing", "stopped"].includes(t);
      drawForm();
      if (["running", "undoing"].includes(t)) poll();
    } catch (err) {
      if (err.code === 401) return render();
      form.replaceChildren(h("div", { class: "card cmd" }, sub(err.message)));
    }
  }
  load();
  return root;
}
