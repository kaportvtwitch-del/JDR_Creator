// MJ › Accès aux salons. Utilise h, api, toast, sub, jdrSelect… de app.js
function accessView() {
  const root = h("div", { class: "card cmd" });
  const ICON = { category: "📁", text: "💬", forum: "🗂️", voice: "🔊" };
  let jdrs = [], pj = "", target = "";
  const fail = (err) => { if (err.code === 401) return render(); toast(err.message, "err"); };
  const title = () => h("h3", { text: "🔐 Accès aux salons" });
  const top = () => jdrs.length > 1 ? jdrSelect(jdrs, pj, (v) => { pj = v; target = ""; load(); }) : null;

  async function load() {
    if (!pj) return root.replaceChildren(title(), top() || "", h("div", { class: "empty-state", text: jdrs.length ? "Choisis un JDR pour régler ses accès." : "Aucun JDR à gérer" }));
    const asked = pj;
    try { const s = await api(`/guilds/${state.gid}/access?jdr=${encodeURIComponent(pj)}`); if (asked === pj) draw(s); }
    catch (err) { if (err.code === 401) return render(); root.replaceChildren(title(), top() || "", sub(err.message)); }
  }

  function draw(s) {
    if (!s.channels.length) return root.replaceChildren(title(), top() || "", h("div", { class: "empty-state", text: "La catégorie de ce JDR est introuvable sur Discord." }));
    const c = s.channels.find(x => x.id === target) || s.channels[0], isCat = c.kind === "category", others = s.channels.filter(x => x.kind !== "category");
    target = c.id;
    const name = (x) => x.kind === "category" ? `📁 Toute la catégorie (${x.name})` : `${ICON[x.kind]} ${x.name}${x.private ? " 🔒" : ""}`;
    const pick = h("select", { "aria-label": "Salon à régler" }, s.channels.filter(x => x.kind === "category").map(x => h("option", { value: x.id }, name(x))), h("optgroup", { label: s.channels[0].name }, others.map(x => h("option", { value: x.id }, name(x)))));
    pick.value = c.id;
    let dirty = false;
    pick.addEventListener("change", () => {
      if (dirty && !confirm("Tes changements ne sont pas enregistrés. Continuer ?")) { pick.value = c.id; return; }
      target = pick.value; draw(s);
    });

    const values = structuredClone(c.values), blocks = h("div", {});
    const label = (k) => k === "SendMessages" && c.kind === "voice" ? "Écrire dans la discussion du vocal" : k === "SendMessages" && c.kind === "forum" ? "Créer un sujet" : k === "SendMessagesInThreads" && c.kind === "forum" ? "Répondre aux sujets" : s.perms.find(p => p.key === k).label;
    const paint = () => blocks.replaceChildren(...s.targets.map(t => h("fieldset", { class: "acc-role" }, h("legend", { text: t.label }), c.keys.map(k => {
      const all = t.key[0] === "g" && !!(values.players?.ViewChannel && values.players[k]), hidden = k !== "ViewChannel" && !values[t.key].ViewChannel && !(t.key[0] === "g" && values.players?.ViewChannel);
      const i = h("input", { type: "checkbox", role: "switch", class: "switch", disabled: all || hidden, onchange: () => { values[t.key][k] = i.checked; dirty = true; paint(); blocks.querySelector(`[data-k="${t.key}-${k}"]`)?.focus(); } });
      i.dataset.k = `${t.key}-${k}`;
      i.checked = all || (values[t.key][k] && !hidden);
      return h("label", { class: "recrut-line" }, all ? `${label(k)} (déjà donné à tous les joueurs)` : label(k), i);
    }))));
    paint();

    const boxes = others.map(x => { const i = h("input", { type: "checkbox" }); i.checked = !x.private; return { x, i }; });
    const list = isCat && others.length ? h("div", { class: "tk-alert" }, h("strong", { text: "⚠️ Tous les salons cochés prendront ces réglages" }),
      h("p", { text: "Leurs réglages actuels pour ces rôles seront remplacés. Les salons privés 🔒 sont décochés : les cocher peut les ouvrir à d’autres membres." }),
      boxes.map(b => h("div", {}, h("label", { class: "check" }, b.i, ` ${name(b.x)}`)))) : null;
    const save = h("button", { type: "button", class: "btn primary", onclick: async () => {
      const sync = boxes.filter(b => b.i.checked), priv = sync.filter(b => b.x.private);
      if (isCat && sync.length && !confirm(`${sync.length} salon(s) vont être synchronisés avec ces réglages.${priv.length ? `\n\nAttention, salons privés compris : ${priv.map(b => b.x.name).join(", ")}` : ""}\n\nContinuer ?`)) return;
      save.disabled = true; save.textContent = "Enregistrement…";
      try {
        const r = await api(`/guilds/${state.gid}/access`, { method: "POST", body: { jdr: pj, target: c.id, values, sync: isCat ? sync.map(b => b.x.id) : [] } });
        toast(r.message, r.message.includes("⚠️") ? "err" : "ok");
        return draw(r);
      } catch (err) { fail(err); }
      save.disabled = false; save.textContent = action;
    } });
    const action = isCat ? "Enregistrer et synchroniser" : "Enregistrer";
    save.textContent = action;

    root.replaceChildren(title(), sub("Choisis ce que tes joueurs, tes groupes et les spectateurs peuvent faire. Le staff, les modérateurs et les MJ gardent toujours leurs accès."), top() || "",
      h("div", { class: "site-field" }, h("label", {}, "Salon à régler", pick)),
      c.group ? sub(`Salon privé du groupe « ${c.group} ».`) : "",
      s.targets.length ? blocks : h("div", { class: "empty-state", text: "Aucun rôle à régler" }), list || "", h("div", { class: "actions" }, save),
      sub("Un fil n’a pas de réglage à lui dans Discord : il suit celui de son salon."));
  }

  root.append(title(), h("div", { class: "empty-state", text: "Chargement…" }));
  api(`/guilds/${state.gid}/access`).then(r => { jdrs = r.jdrs; if (jdrs.length === 1) pj = jdrs[0].id; return load(); }).catch((err) => { if (err.code === 401) return render(); root.replaceChildren(title(), sub(err.message)); });
  return root;
}
