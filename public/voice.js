// Admin › Vocaux temporaires. Utilise h, api, toast, sub, channelOptions… de app.js
function voiceView() {
  const root = h("div", {});
  const option = (value, label) => h("option", { value }, label);
  const field = (label, input, help) => h("div", { class: "site-field" }, h("label", {}, label, input), help ? sub(help) : null);

  function draw(s) {
    let hubs = s.hubs.map(x => ({ ...x }));
    const list = h("div", {});
    const add = h("button", { type: "button", class: "btn small", onclick: () => { hubs.push({ channelId: "new", categoryId: "", name: s.defaultName, limit: 0, locked: false }); paint(); } }, "➕ Ajouter un hub");
    const paint = () => {
      add.disabled = hubs.length >= s.max;
      list.replaceChildren(...(hubs.length ? hubs.map((x, k) => {
        const hub = h("select", { onchange: () => { x.channelId = hub.value; x.gone = false; } }, x.gone ? option("", "— salon supprimé, choisis-en un —") : null, option("new", "➕ Créer un nouveau salon « Créer un vocal »"), channelOptions(s.voices, "🔊"));
        if (x.gone) x.channelId = "";
        hub.value = x.channelId;
        const cat = h("select", { onchange: () => { x.categoryId = cat.value; } }, option("", "La même que le hub"), s.categories.map(c => option(c.id, c.name)));
        cat.value = x.categoryId; if (cat.selectedIndex < 0) cat.value = x.categoryId = "";
        const name = h("input", { type: "text", maxlength: 80, value: x.name, oninput: () => { x.name = name.value; } });
        const limit = h("input", { type: "number", min: 0, max: 99, value: x.limit, oninput: () => { x.limit = limit.value; } });
        const locked = h("input", { type: "checkbox", role: "switch", class: "switch", onchange: () => { x.locked = locked.checked; } });
        locked.checked = x.locked;
        return h("div", { class: "tk-subject" }, field("Salon à rejoindre (le hub)", hub), field("Catégorie des vocaux créés", cat, "Une catégorie Discord contient 50 salons au plus."),
          field("Nom des vocaux", name, "{pseudo} est remplacé par le pseudo du membre."), field("Nombre de places (0 : sans limite)", limit), h("label", { class: "recrut-line" }, "Fermé dès sa création (liste blanche seulement)", locked),
          h("div", { class: "recrut-actions" }, h("button", { type: "button", class: "btn small danger", onclick: () => { hubs.splice(k, 1); paint(); } }, "Retirer ce hub")));
      }) : [h("div", { class: "empty-state", text: "Aucun hub : les vocaux temporaires sont désactivés." })]));
    };
    paint();
    const save = h("button", { type: "button", class: "btn primary", onclick: async () => {
      save.disabled = true;
      try {
        const r = await api(`/guilds/${state.gid}/voice`, { method: "POST", body: { hubs: hubs.map(({ channelId, categoryId, name, limit, locked }) => ({ channelId, categoryId, name, limit: Number(limit), locked })) } });
        toast(r.message, "ok");
        return draw(r);
      } catch (err) { if (err.code === 401) return render(); toast(err.message, "err"); }
      save.disabled = false;
    } }, "Enregistrer");
    root.replaceChildren(h("div", { class: "card cmd" }, h("h3", { text: "🔊 Vocaux temporaires" }),
      sub("Un membre rejoint le hub : le bot crée un vocal à son nom, l’y déplace et lui donne un panneau pour le gérer. Le vocal est supprimé quand il n’y a plus personne dedans."),
      s.missing.length ? h("div", { class: "tk-alert" }, h("strong", { text: "⚠️ Il manque des permissions au bot" }), h("p", { text: s.missing.join(", ") })) : null,
      s.open ? sub(`Vocaux temporaires ouverts en ce moment : ${s.open}.`) : null,
      list, h("div", { class: "recrut-actions" }, add), h("div", { class: "actions" }, save),
      sub("Retirer un hub ne supprime pas son salon dans Discord. Les vocaux créés reprennent les permissions du hub.")));
  }
  api(`/guilds/${state.gid}/voice`).then(draw).catch((err) => { if (err.code === 401) return render(); root.replaceChildren(h("div", { class: "card cmd" }, sub(err.message))); });
  return root;
}
