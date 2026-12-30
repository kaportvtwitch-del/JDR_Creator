// Admin › Accueil et départs. Utilise h, api, toast, sub, channelOptions… de app.js et rtField de messages.js
function welcomeView() {
  const root = h("div", {});
  const fail = (err) => { if (err.code === 401) return render(); toast(err.message, "err"); };

  // recadre l'image choisie au bon format et la réduit, avant l'envoi
  async function shrink(file, [w, ht]) {
    let img;
    try { img = await createImageBitmap(file); } catch { throw new Error("Image illisible : choisis un fichier JPG, PNG ou WebP"); }
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = ht;
    const k = Math.max(w / img.width, ht / img.height), ctx = canvas.getContext("2d");
    ctx.fillStyle = "#1a1440"; ctx.fillRect(0, 0, w, ht);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (w - img.width * k) / 2, (ht - img.height * k) / 2, img.width * k, img.height * k);
    return new Promise((ok, no) => canvas.toBlob(b => (b ? ok(b) : no(new Error("Image illisible"))), "image/jpeg", .9));
  }

  function draw(s) {
    const c = s.cfg, texts = state.ctx.channels.filter(x => [0, 5].includes(x.type));
    const field = (label, input, help) => h("div", { class: "site-field" }, h("label", {}, label, input), help ? sub(help) : null);
    const input = (value, max) => h("input", { type: "text", maxlength: max, value });
    const color = (value) => h("input", { type: "color", value });
    const toggle = (value, label, paint) => {
      const i = h("input", { type: "checkbox", role: "switch", class: "switch" });
      i.checked = value;
      if (paint) i.addEventListener("change", paint);
      return [i, h("label", { class: "recrut-line" }, label, i)];
    };
    const pick = (value) => { const e = h("select", {}, h("option", { value: "" }, "— choisir un salon —"), channelOptions(texts)); e.value = value; return e; };

    // boutons qui écrivent une variable à l'endroit du curseur
    const VARS = [["{membre}", "Le membre"], ["{pseudo}", "Son pseudo"], ["{serveur}", "Nom du serveur"], ["{nombre}", "Nombre de membres"]];
    const tools = (editor) => {
      return h("div", { class: "tk-chips" }, VARS.map(([v, label]) => h("button", { type: "button", class: "btn small", onmousedown: (e) => e.preventDefault(), onclick: () => editor.insert(v) }, `+ ${label}`)));
    };

    // ---------- arrivée ----------
    const paint = () => { hi.hidden = !on.checked; embedBox.hidden = !embed.checked; hiImage.paint(); byeImage.paint(); bye.hidden = !byeOn.checked; seen.hidden = !s.hidden.includes(channel.value); };
    const [on, onRow] = toggle(c.on, "Message de bienvenue", paint);
    const [mention, mentionRow] = toggle(c.mention, "Mentionner le membre (il reçoit une notification)");
    const [embed, embedRow] = toggle(c.embed, "Message en embed", paint);
    const channel = pick(c.channelId), title = h("input", { type: "text", maxlength: 200, value: c.title, "aria-label": "Titre de l’embed" }), bar = color(c.color);
    channel.addEventListener("change", paint);
    const seen = sub("⚠️ Un nouveau membre ne voit pas ce salon : il ne lira pas son message de bienvenue.");
    const text = rtField({ text: c.text, max: s.max.text, placeholder: "Texte de bienvenue", channels: true });
    const embedBox = h("div", {}, h("div", { class: "site-field" }, "Titre de l’embed (facultatif)", withEmoji(title)), h("label", { class: "recrut-line" }, "Couleur de la bande", bar));

    // ---------- image : la même partie pour l'arrivée (« hi ») et le départ (« bye ») ----------
    const imagePart = (kind, v, active) => {
      const [img, imgRow] = toggle(v.image, "Image dans le message", () => { paint(); preview(0); });
      const [dark, darkRow] = toggle(v.dark, "Assombrir le fond (texte plus lisible)", () => preview());
      const line1 = input(v.line1, 80), line2 = input(v.line2, 80), tint = color(v.tint);
      const position = h("select", {}, [["center", "Au centre, texte en dessous"], ["left", "À gauche"], ["right", "À droite"]].map(([x, l]) => h("option", { value: x }, l)));
      position.value = v.position;
      const shot = h("img", { class: "wl-preview", alt: `Aperçu de l’image ${kind === "bye" ? "de départ" : "de bienvenue"} avec ta photo de profil`, width: s.size[0], height: s.size[1] });
      let timer = 0, seq = 0;
      const preview = (wait = 700) => {
        clearTimeout(timer);
        if (!s.images || !img.checked || !active()) return;
        timer = setTimeout(async () => {
          const mine = ++seq;
          try { const r = await api(`/guilds/${state.gid}/welcome`, { method: "POST", body: { action: "preview", kind, cfg: read() } }); if (mine === seq) shot.src = r.image; }
          catch (err) { if (mine === seq) fail(err); }
        }, wait);
      };
      for (const i of [line1, line2, tint, position]) i.addEventListener("input", () => preview());

      const file = h("input", { type: "file", accept: "image/*", "aria-label": `Changer l’image de fond ${kind === "bye" ? "du départ" : "de l’arrivée"}`, onchange: async () => {
        if (!file.files[0]) return;
        file.disabled = true;
        try {
          const res = await fetch(`/api/guilds/${state.gid}/welcome/background?kind=${kind}`, { method: "POST", headers: { "Content-Type": "image/jpeg", "X-Requested-With": "jdr-panel" }, body: await shrink(file.files[0], s.size) });
          if (res.status === 401) return render();
          const r = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(r.error || `Erreur ${res.status}`);
          toast(r.message, "ok"); back.hidden = false; preview(0);
        } catch (err) { toast(err.message, "err"); }
        file.disabled = false; file.value = "";
      } });
      const back = h("button", { type: "button", class: "btn small", hidden: !v.background, onclick: async () => {
        if (!confirm("Remettre le fond d’origine ? Ton image sera effacée.")) return;
        try { toast((await api(`/guilds/${state.gid}/welcome`, { method: "POST", body: { action: "nobg", kind } })).message, "ok"); back.hidden = true; preview(0); } catch (err) { fail(err); }
      } }, "Remettre le fond d’origine");
      const box = h("div", {}, s.images ? shot : h("div", { class: "tk-alert" }, "⚠️ L’hébergement n’a pas pu installer l’outil qui crée les images : le message partira sans image."),
        field("Image de fond", file, `Format conseillé : ${s.size[0]} × ${s.size[1]}. Une autre taille est recadrée au centre. Elle est enregistrée dès que tu la choisis.`), back,
        field("Place de la photo de profil", position), field("Grande ligne", line1), field("Petite ligne", line2, "Laisse vide pour ne rien écrire. Tu peux utiliser {pseudo}, {serveur} et {nombre}. Les émojis ne s’affichent pas sur l’image."),
        h("label", { class: "recrut-line" }, "Couleur du cercle et de la petite ligne", tint), darkRow);
      return { box, imgRow, preview, paint: () => { box.hidden = !img.checked; }, value: () => ({ image: img.checked, line1: line1.value, line2: line2.value, position: position.value, tint: tint.value, dark: dark.checked }) };
    };
    const hiImage = imagePart("hi", { ...c, background: s.background }, () => on.checked);
    on.addEventListener("change", () => hiImage.preview(0));

    // ---------- départ ----------
    const [byeOn, byeRow] = toggle(c.byeOn, "Message de départ", paint);
    const byeChannel = pick(c.byeChannelId), byeText = rtField({ text: c.bye, max: s.max.bye, placeholder: "Texte de départ" });

    const byeImage = imagePart("bye", { image: c.byeImage, line1: c.byeLine1, line2: c.byeLine2, position: c.byePosition, tint: c.byeTint, dark: c.byeDark, background: s.byeBackground }, () => byeOn.checked);
    byeOn.addEventListener("change", () => byeImage.preview(0));

    const read = () => ({ on: on.checked, channelId: channel.value, mention: mention.checked, embed: embed.checked, title: title.value, color: bar.value, text: text.value, ...hiImage.value(),
      ...Object.fromEntries(Object.entries(byeImage.value()).map(([k, v]) => [`bye${k[0].toUpperCase()}${k.slice(1)}`, v])), byeOn: byeOn.checked, byeChannelId: byeChannel.value, bye: byeText.value });
    const post = async (button, body) => {
      if (text.tooLong || byeText.tooLong) return toast("Texte trop long : la mise en forme compte aussi", "err");
      button.disabled = true;
      try { toast((await api(`/guilds/${state.gid}/welcome`, { method: "POST", body: { ...body, cfg: read() } })).message, "ok"); } catch (err) { fail(err); }
      button.disabled = false;
    };
    const btn = (label, cls, body) => { const b = h("button", { type: "button", class: `btn ${cls}`, onclick: () => post(b, body) }, label); return b; };

    const hi = h("div", {}, field("Salon", channel), seen, mentionRow, embedRow, embedBox, h("div", { class: "site-field" }, "Texte"), tools(text), text, hiImage.imgRow, hiImage.box,
      h("div", { class: "recrut-actions" }, btn("🧪 Envoyer un essai", "small", { action: "test", kind: "hi" })));
    const bye = h("div", {}, field("Salon", byeChannel), tools(byeText), byeText, sub("Le pseudo est écrit en toutes lettres : après un départ, Discord n’affiche plus les mentions correctement. Le message part aussi après une expulsion ou un bannissement."), byeImage.imgRow, byeImage.box,
      h("div", { class: "recrut-actions" }, btn("🧪 Envoyer un essai", "small", { action: "test", kind: "bye" })));
    root.replaceChildren(
      h("div", { class: "card cmd" }, h("h3", { text: "👋 Arrivée d’un membre" }), onRow, hi),
      h("div", { class: "card cmd rss-feed" }, h("h3", { text: "🚪 Départ d’un membre" }), byeRow, bye),
      h("div", { class: "card cmd rss-feed" }, h("div", { class: "recrut-actions" }, btn("Enregistrer", "primary", { action: "save" })), sub("L’essai utilise ton compte et ce qui est affiché ici, même non enregistré. Les bots ne sont pas annoncés.")));
    paint(); hiImage.preview(0); byeImage.preview(0);
  }
  api(`/guilds/${state.gid}/welcome`).then(draw).catch((err) => { if (err.code === 401) return render(); root.replaceChildren(h("div", { class: "card cmd" }, sub(err.message))); });
  return root;
}
