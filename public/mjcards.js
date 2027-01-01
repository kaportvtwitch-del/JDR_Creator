// MJ › Ma fiche de MJ, Admin › Fiches des MJ, et image du JDR (dans son profil). Utilise h, api, toast, sub… de app.js et rtField de messages.js
// réduit l'image avant l'envoi : carré recadré (« square »), ou image entière ; la transparence d'un logo PNG est gardée
async function shrinkImage(file, max, square) {
  let img;
  try { img = await createImageBitmap(file); } catch { throw new Error("Image illisible : choisis un fichier JPG, PNG ou WebP"); }
  const side = Math.min(img.width, img.height), png = !square && file.type === "image/png";
  const make = (limit, type) => {
    const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
    const k = Math.min(1, limit / (square ? side : Math.max(img.width, img.height)));
    canvas.width = Math.round((square ? side : img.width) * k); canvas.height = Math.round((square ? side : img.height) * k);
    if (type === "image/jpeg") { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    ctx.imageSmoothingQuality = "high";
    if (square) ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    else ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return new Promise((ok, no) => canvas.toBlob(b => (b ? ok(b) : no(new Error("Image illisible"))), type, .88));
  };
  if (png) for (const limit of [max, 640, 360]) { const b = await make(limit, "image/png"); if (b.size < 1.5e6) return b; }
  return make(max, "image/jpeg");
}
async function sendImage(path, blob) {
  const res = await fetch(`/api${path}`, { method: "POST", headers: { "Content-Type": blob.type, "X-Requested-With": "jdr-panel" }, body: blob });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(r.error || `Erreur ${res.status}`), { code: res.status });
  return r;
}
const cardFail = (err) => { if (err.code === 401) return render(); toast(err.message, "err"); };
// bouton qui ouvre le choix d'un fichier, puis l'envoie
function imagePicker(label, run) {
  const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async () => {
    if (!file.files[0]) return;
    button.disabled = true;
    try { await run(file.files[0]); } catch (err) { cardFail(err); }
    button.disabled = false; file.value = "";
  } });
  const button = h("button", { type: "button", class: "btn small", onclick: () => file.click() }, label);
  return [button, file];
}

// ---------- image d'un JDR, sous son profil ----------
function jdrImageBox(jdr) {
  const root = h("div", { class: "mjc-image" });
  const url = `/guilds/${state.gid}/jdr-image?jdr=${encodeURIComponent(jdr)}`;
  const draw = (image) => root.replaceChildren(h("h3", { text: "🖼️ Image du JDR" }), ...(image ? [h("img", { src: image, alt: "Image actuelle du JDR" })] : []),
    sub("Un logo ou une illustration, affiché sur la fiche du forum et sur le site. Une image large s’affiche en grand, un logo carré à côté du titre. Elle est enregistrée dès que tu la choisis."),
    h("div", { class: "recrut-actions" }, imagePicker(image ? "Changer l’image" : "Choisir une image", async (f) => { const r = await sendImage(url, await shrinkImage(f, 1200)); toast(r.message, "ok"); draw(r.image); }),
      image ? h("button", { type: "button", class: "btn small", onclick: async () => {
        if (!confirm("Retirer l’image de ce JDR ?")) return;
        try { const r = await api(`${url}&retirer=1`, { method: "POST", body: {} }); toast(r.message, "ok"); draw(r.image); } catch (err) { cardFail(err); }
      } }, "Retirer l’image") : null));
  api(url).then(r => draw(r.image)).catch((err) => { if (err.code === 401) return render(); root.replaceChildren(sub(err.message)); });
  return root;
}

// ---------- fiche d'un MJ ----------
function mjCardView() {
  const root = h("div", { class: "card cmd" }, "Chargement…");
  const url = (user) => `/guilds/${state.gid}/mj-card${user ? `?user=${user}` : ""}`;
  const load = (user) => api(url(user)).then(draw).catch((err) => { if (err.code === 401) return render(); root.replaceChildren(sub(err.message)); });

  function draw(s) {
    const text = rtField({ text: s.text, max: s.max, placeholder: "Présente-toi : ton style de jeu, tes univers, ce que tu aimes à ta table…" });
    const start = text.value, site = h("input", { type: "checkbox", role: "switch", class: "switch" });
    site.checked = s.site;
    const dirty = () => text.value !== start || site.checked !== s.site;
    const who = s.mjs.length > 1 ? h("select", { onchange: () => { if (dirty() && !confirm("Ta présentation n’est pas enregistrée. Changer de fiche quand même ?")) { who.value = s.user; return; } load(who.value); } }, s.mjs.map(m => h("option", { value: m.id, selected: m.id === s.user }, m.name))) : null;
    const photo = h("div", { class: "mjc-photo" });
    // la photo part seule : le texte en cours de saisie reste à l'écran
    const paint = (src) => photo.replaceChildren(src ? h("img", { src, alt: "Photo de la fiche" }) : h("div", { class: "mjc-vide", "aria-hidden": "true" }, "🎙️"),
      h("div", {}, h("div", { class: "recrut-actions" }, imagePicker(src ? "Changer la photo" : "Choisir une photo", async (f) => { const r = await sendImage(`/guilds/${state.gid}/mj-card/photo?user=${s.user}`, await shrinkImage(f, 512, true)); toast(r.message, "ok"); paint(r.photo); }),
        src ? h("button", { type: "button", class: "btn small", onclick: async () => {
          if (!confirm("Retirer cette photo ?")) return;
          try { const r = await api(url(s.user), { method: "POST", body: { action: "nophoto" } }); toast(r.message, "ok"); paint(r.photo); } catch (err) { cardFail(err); }
        } }, "Retirer la photo") : null),
        sub(src ? "Recadrée en carré, au centre." : "Sans photo, la fiche montre la photo de profil Discord.")));
    paint(s.photo);
    const games = (title, list) => list.length ? h("div", { class: "site-field" }, h("strong", { text: title }), h("ul", { class: "mjc-jdr" }, list.map(j => h("li", { text: `${j.name}${j.groups.length ? ` (${j.groups.join(", ")})` : ""}` })))) : null;
    const save = h("button", { type: "button", class: "btn primary", onclick: async () => {
      if (text.tooLong) return toast("Texte trop long : la mise en forme compte aussi", "err");
      save.disabled = true;
      try { const r = await api(url(s.user), { method: "POST", body: { action: "save", text: text.value, site: site.checked } }); toast(r.message, "ok"); draw(r); } catch (err) { cardFail(err); }
      save.disabled = false;
    } }, "Enregistrer la fiche");
    root.replaceChildren(h("h3", { text: s.mine ? "🪪 Ma fiche de MJ" : "🪪 Fiche de MJ" }), ...(who ? [h("label", { class: "site-field" }, "Fiche à modifier", who)] : []),
      ...(s.isMj ? [] : [h("div", { class: "tk-alert" }, "Cette fiche s’affichera quand la personne sera MJ principal ou secondaire d’un JDR.")]),
      photo, h("div", { class: "site-field" }, "Présentation"), text,
      ...[games("🎲 JDR affichés", s.main), games("🤝 MJ secondaire de", s.co)].filter(Boolean), sub("Les JDR et leurs groupes s’ajoutent tout seuls."),
      h("label", { class: "recrut-line" }, "Montrer aussi cette fiche sur le site du serveur", site),
      sub("La fiche devient visible dès qu’elle a un texte ou une photo. Pour la retirer, vide le texte et retire la photo."), h("div", { class: "recrut-actions" }, save));
  }
  load("");
  return root;
}

// ---------- où publier les fiches (admins) ----------
function mjSettingsView() {
  const root = h("div", { class: "card cmd" }, "Chargement…");
  function draw(s) {
    const c = s.cfg, toggle = (on) => { const i = h("input", { type: "checkbox", role: "switch", class: "switch" }); i.checked = on; return i; };
    const inJdr = toggle(c.jdrButton), on = toggle(c.forumOn);
    const forum = h("select", {}, h("option", { value: "" }, "— choisir un forum —"), h("option", { value: "new" }, "➕ Créer un forum « nos-mj »"), channelOptions(state.ctx.channels.filter(x => x.type === 15)));
    forum.value = c.forumId; if (forum.selectedIndex < 0) forum.value = "";
    const title = h("input", { type: "text", maxlength: s.max.title, value: c.title, "aria-label": "Titre du sujet" }), text = rtField({ text: c.text, max: s.max.intro, placeholder: "Texte du message", channels: true });
    const box = h("div", {}, h("label", { class: "site-field" }, "Forum", forum), sub("Le forum des JDR, ou un autre. Le bot y crée un seul sujet, verrouillé : les membres cliquent sur un MJ et voient sa fiche, sans pouvoir écrire."),
      h("div", { class: "site-field" }, "Titre du sujet", withEmoji(title)), h("div", { class: "site-field" }, "Texte du message"), text);
    const paint = () => { box.hidden = !on.checked; };
    on.addEventListener("change", paint); paint();
    const save = h("button", { type: "button", class: "btn primary", onclick: async () => {
      if (text.tooLong) return toast("Texte trop long : la mise en forme compte aussi", "err");
      if (c.forumOn && s.thread && (!on.checked || forum.value !== c.forumId) && !confirm("Le sujet actuel des fiches sera supprimé. Continuer ?")) return;
      save.disabled = true;
      try {
        const r = await api(`/guilds/${state.gid}/mj-settings`, { method: "POST", body: { jdrButton: inJdr.checked, forumOn: on.checked, forumId: forum.value, title: title.value, text: text.value } });
        toast(r.message, "ok");
        if (forum.value === "new") state.ctx = await api(`/guilds/${state.gid}/context`); // le nouveau forum entre dans la liste
        draw(r);
      } catch (err) { cardFail(err); }
      save.disabled = false;
    } }, "Enregistrer et publier");
    root.replaceChildren(h("h3", { text: "🎙️ Fiches des MJ" }), sub("Chaque MJ remplit sa fiche dans MJ › Ma fiche de MJ. Tu choisis ici où elles s’affichent sur Discord. Pour ton site, active-les dans Configuration › Intégration site/Discord."),
      h("p", {}, h("strong", { text: `${s.ready.length} fiche(s) prête(s) sur ${s.total} MJ` }), s.ready.length ? ` : ${s.ready.join(", ")}` : ""),
      h("label", { class: "recrut-line" }, "Bouton « Le MJ » dans le sujet de chaque JDR", inJdr), h("label", { class: "recrut-line" }, "Sujet qui réunit tous les MJ", on), box,
      h("div", { class: "recrut-actions" }, save, s.thread ? h("a", { class: "btn small", href: s.thread, target: "_blank", rel: "noopener" }, "Voir le sujet") : null));
  }
  api(`/guilds/${state.gid}/mj-settings`).then(draw).catch((err) => { if (err.code === 401) return render(); root.replaceChildren(sub(err.message)); });
  return root;
}
