// Tickets : réglages (Admin › Tickets), tickets ouverts et archives (menu Tickets). Utilise h, api, toast, sub… de app.js et rtField de messages.js
const ticketDate = (ts) => new Date(ts).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const ticketFail = (root) => (err) => { if (err.code === 401) return render(); root.replaceChildren(h("div", { class: "card cmd" }, sub(err.message))); };

function ticketSettingsView() {
  const root = h("div", {});
  const option = (value, label) => h("option", { value }, label);
  const select = (value, ...options) => { const s = h("select", {}, options); s.value = value; if (s.selectedIndex < 0) s.value = ""; return s; };
  const field = (label, input, help) => h("div", { class: "site-field" }, h("label", {}, label, input), help ? sub(help) : null);

  function draw(s) {
    const c = s.cfg, texts = state.ctx.channels.filter(x => [0, 5].includes(x.type));
    const roles = (none) => [option("", none), state.ctx.roles.map(r => option(r.id, `@${r.name}`))];
    const title = h("input", { type: "text", maxlength: 200, value: c.title, "aria-label": "Titre du message" });
    const text = rtField({ text: c.text, max: 3000, placeholder: "Texte du message" });
    const color = h("input", { type: "color", value: c.color });
    const placeholder = h("input", { type: "text", maxlength: 100, value: c.placeholder });
    const welcome = rtField({ text: c.welcome, max: 1500, placeholder: "Message d’accueil du ticket" });
    const channel = select(c.channelId, option("", "— choisir un salon —"), channelOptions(texts));
    const category = select(c.categoryId, option("", "Aucune catégorie"), s.categories.map(x => option(x.id, x.name)));
    const seen = sub("⚠️ Ce salon est visible par tous les membres : les fichiers des tickets y seraient lisibles par tous.");
    const paintSeen = () => { seen.hidden = !s.open.includes(archive.value); };
    const archive = select(c.logChannelId, option("", "Aucun"), channelOptions(texts));
    archive.addEventListener("change", paintSeen); paintSeen();
    const max = select(String(c.max), [1, 2, 3, 4, 5].map(n => option(String(n), String(n))));
    const keep = select(String(c.keep), s.keep.map(n => option(String(n), n ? `${n} mois` : "Sans limite")));
    const mention = select(c.mention, roles("Aucune mention"));

    // rôles qui gèrent les tickets
    const managers = new Set(c.managers), managerList = h("div", { class: "tk-chips" });
    const paintManagers = () => managerList.replaceChildren(...[...managers].map(id => {
      const name = state.ctx.roles.find(r => r.id === id)?.name || "Rôle";
      return h("button", { type: "button", class: "btn small", "aria-label": `Retirer ${name}`, onclick: () => { managers.delete(id); paintManagers(); } }, `@${name} ✕`);
    }));
    const pick = h("select", { "aria-label": "Ajouter un rôle", onchange: () => { if (pick.value) managers.add(pick.value); pick.value = ""; paintManagers(); } }, roles("➕ Ajouter un rôle…"));
    paintManagers();

    // sujets
    let subjects = c.subjects.map(x => ({ ...x }));
    const list = h("div", {}), add = h("button", { type: "button", class: "btn small", onclick: () => { subjects.push({ emoji: "", label: "", description: "", mention: "" }); paint(); list.lastChild.querySelector("[data-name]").focus(); } }, "➕ Ajouter un sujet");
    const move = (k, d) => { const [x] = subjects.splice(k, 1); subjects.splice(k + d, 0, x); paint(); };
    const paint = () => {
      add.disabled = subjects.length >= s.max;
      list.replaceChildren(...subjects.map((x, k) => {
        const bind = (key, props) => { const i = h("input", { type: "text", value: x[key] || "", ...props, oninput: () => { x[key] = i.value; } }); return i; };
        const role = select(x.mention, roles("Rôle à mentionner : celui par défaut"));
        role.setAttribute("aria-label", "Rôle à mentionner pour ce sujet");
        role.addEventListener("change", () => { x.mention = role.value; });
        const act = (label, name, run, off, cls = "") => h("button", { type: "button", class: `btn small ${cls}`, "aria-label": name, disabled: off, onclick: run }, label);
        return h("div", { class: "tk-subject" },
          h("div", { class: "tk-row" }, bind("emoji", { maxlength: 64, placeholder: "Émoji", "aria-label": "Émoji", class: "tk-emoji" }), bind("label", { maxlength: 80, placeholder: "Nom du sujet", "aria-label": "Nom du sujet", "data-name": "1" })),
          bind("description", { maxlength: 100, placeholder: "Petite description (facultatif)", "aria-label": "Description du sujet" }), role,
          h("div", { class: "recrut-actions" }, act("↑", "Monter", () => move(k, -1), k === 0), act("↓", "Descendre", () => move(k, 1), k === subjects.length - 1), act("Retirer", "Retirer ce sujet", () => { subjects.splice(k, 1); paint(); }, false, "danger")));
      }));
    };
    paint();

    const actions = h("div", { class: "recrut-actions" });
    const post = async (action, ask) => {
      if (ask && !confirm(ask)) return;
      if (text.tooLong || welcome.tooLong) return toast("Texte trop long : la mise en forme compte aussi", "err");
      actions.querySelectorAll("button").forEach(b => { b.disabled = true; });
      const cfg = { title: title.value, text: text.value, color: color.value, placeholder: placeholder.value, welcome: welcome.value, channelId: channel.value, categoryId: category.value, logChannelId: archive.value,
        managers: [...managers], mention: mention.value, max: max.value, keep: keep.value, subjects };
      try {
        const r = await api(`/guilds/${state.gid}/tickets/settings`, { method: "POST", body: { action, cfg } });
        toast(r.message, "ok");
        return draw(r);
      } catch (err) { if (err.code === 401) return render(); toast(err.message, "err"); }
      actions.querySelectorAll("button").forEach(b => { b.disabled = false; });
    };
    const btn = (label, cls, run) => h("button", { type: "button", class: `btn ${cls}`, onclick: run }, label);
    actions.append(...(s.published
      ? [btn("Enregistrer et mettre à jour", "primary", () => post("save")), btn("Retirer le message", "danger", () => post("unpublish", "Retirer le message de Discord ? Plus personne ne pourra ouvrir de ticket. Les tickets ouverts et les archives restent."))]
      : [btn("Enregistrer", "", () => post("save")), btn("Enregistrer et publier", "primary", () => post("publish"))]));

    root.replaceChildren(
      h("div", { class: "card cmd" }, h("h3", { text: "🎫 Tickets" }),
        sub("Un membre choisit un sujet, écrit sa demande, et le bot ouvre un salon privé avec l’équipe. À la fermeture, la conversation est gardée dans le menu Tickets du panel et le salon est supprimé."),
        h("p", {}, s.published ? "🟢 Le message est en ligne : les membres peuvent ouvrir un ticket." : "⚪ Le message n’est pas encore publié."),
        s.readable === false ? h("div", { class: "tk-alert" }, h("strong", { text: "⚠️ Une option est à activer avant de publier" }),
          h("p", {}, "Sans elle, Discord cache au bot le texte des messages et les archives seraient vides. Ouvre le ", h("a", { href: "https://discord.com/developers/applications", target: "_blank", rel: "noopener noreferrer" }, "portail Discord"),
            ", choisis ton bot, puis ", h("strong", { text: "Bot › Privileged Gateway Intents" }), " : active ", h("strong", { text: "Message Content Intent" }), ", enregistre et recharge cette page.")) : null,
        s.readable === null ? h("div", { class: "tk-alert" }, "⚠️ Discord ne répond pas : recharge la page dans un moment.") : null,
        s.missing.length ? h("div", { class: "tk-alert" }, `⚠️ Il manque des permissions au bot : ${s.missing.join(", ")}.`) : null),
      h("div", { class: "card cmd rss-feed" }, h("h3", { text: "1. L’équipe" }),
        h("div", { class: "site-field" }, "Rôles qui gèrent les tickets", managerList, pick, sub("Ils voient tous les tickets, le fil de l’équipe et les archives.")),
        field("Rôle à mentionner à l’ouverture", mention, "Tu peux en choisir un autre pour un sujet précis."),
        s.silent.length ? sub("ℹ️ Un rôle non mentionnable ne reçoit pas de notification du bot : rends-le mentionnable dans Discord.") : null),
      h("div", { class: "card cmd rss-feed" }, h("h3", { text: "2. Les sujets" }), sub(`De 1 à ${s.max} choix dans le menu.`), list, h("div", { class: "recrut-actions" }, add)),
      h("div", { class: "card cmd rss-feed" }, h("h3", { text: "3. Le message" }), field("Salon du message", channel), h("div", { class: "site-field" }, "Titre", withEmoji(title)), text,
        h("label", { class: "recrut-line" }, "Couleur de la bande", color), field("Texte du menu", placeholder)),
      h("div", { class: "card cmd rss-feed" }, h("h3", { text: "4. Le ticket" }), field("Catégorie des tickets", category, "Les salons des tickets y sont créés. Une catégorie Discord contient 50 salons au plus."),
        h("div", { class: "site-field" }, "Message d’accueil"), welcome, field("Tickets ouverts en même temps par membre", max)),
      h("div", { class: "card cmd rss-feed" }, h("h3", { text: "5. Les archives" }), field("Garder les archives pendant", keep, "Compté à partir de la fermeture. Ensuite, elles sont effacées toutes seules."),
        field("Salon d’archives (facultatif)", archive, "Reçoit un résumé de chaque ticket fermé et une copie de ses fichiers. Sans ce salon, les fichiers et captures des tickets sont perdus à la fermeture ; le texte est toujours gardé."), seen),
      h("div", { class: "card cmd rss-feed" }, actions));
  }
  api(`/guilds/${state.gid}/tickets/settings`).then(draw).catch(ticketFail(root));
  return root;
}

function ticketOpenView() {
  const root = h("div", {});
  api(`/guilds/${state.gid}/tickets/open`).then(({ rows }) => root.replaceChildren(h("div", { class: "card cmd" }, h("h3", { text: `🎫 Tickets ouverts (${rows.length})` }),
    rows.length ? rows.map(t => h("div", { class: "recrut-item" }, h("strong", { text: `#${t.num} · ${t.subject}` }), h("div", { text: t.title }),
      sub(`${t.user} · ouvert le ${ticketDate(t.createdAt)} · ${t.claimed ? `🙋 ${t.claimed}` : "⏳ personne ne s’en occupe"}`),
      t.channelId ? h("a", { class: "btn small", href: `https://discord.com/channels/${state.gid}/${t.channelId}`, target: "_blank", rel: "noopener noreferrer" }, "Ouvrir dans Discord") : null))
      : h("div", { class: "empty-state", text: "Aucun ticket ouvert." })))).catch(ticketFail(root));
  return root;
}

function ticketArchivesView() {
  const root = h("div", {});
  let q = "", page = 1, seq = 0;
  const search = h("input", { type: "search", maxlength: 100, placeholder: "Numéro, pseudo, sujet ou titre", "aria-label": "Chercher un ticket" });
  const body = h("div", {});
  const list = h("div", { class: "card cmd" }, h("h3", { text: "🗃️ Archives des tickets" }),
    h("form", { class: "tk-row", onsubmit: (e) => { e.preventDefault(); q = search.value.trim(); page = 1; load(); } }, search, h("button", { class: "btn", type: "submit" }, "Chercher")), body);

  async function load() {
    const mine = ++seq;
    root.replaceChildren(list);
    try {
      const r = await api(`/guilds/${state.gid}/tickets/archives?page=${page}&q=${encodeURIComponent(q)}`);
      if (mine !== seq) return;
      if (page > r.pages) { page = r.pages; return load(); }
      const go = (label, d, off) => h("button", { class: "btn small", type: "button", disabled: off, onclick: () => { page += d; load(); } }, label);
      body.replaceChildren(sub(`${r.total} ticket${r.total > 1 ? "s" : ""} archivé${r.total > 1 ? "s" : ""}${q ? " pour cette recherche" : ""}`),
        ...(r.rows.length ? r.rows.map(t => h("div", { class: "recrut-item" }, h("strong", { text: `#${t.num} · ${t.subject}` }), h("div", { text: t.title }),
          sub(`${t.user} · fermé le ${ticketDate(t.closedAt)}${t.closed ? ` par ${t.closed}` : ""}${t.messages === null ? "" : ` · ${t.messages} message${t.messages > 1 ? "s" : ""}`}`),
          h("button", { class: "btn small", type: "button", onclick: () => read(t.id, r.admin) }, "Lire")))
          : [h("div", { class: "empty-state", text: q ? "Aucun ticket ne correspond." : "Aucun ticket archivé." })]),
        r.pages > 1 ? h("div", { class: "recrut-actions" }, go("← Précédents", -1, page <= 1), h("span", { text: `Page ${page} / ${r.pages}` }), go("Suivants →", 1, page >= r.pages)) : "");
    } catch (err) { if (mine === seq) ticketFail(root)(err); }
  }

  async function read(id, admin) {
    let t;
    try { t = await api(`/guilds/${state.gid}/tickets/archives/${id}`); }
    catch (err) { if (err.code === 401) return render(); return toast(err.message, "err"); }
    const file = (f) => h("div", { class: "sub" }, `📎 ${f.n}${f.k === 1 ? ` (copié dans #${t.log.salon})` : f.k === 0 ? " (fichier non gardé)" : ""}`);
    const talk = (rows) => rows.length ? rows.map(m => h("div", { class: `tk-msg${m.u === t.userId ? " tk-author" : ""}` }, h("div", { class: "tk-who" }, h("strong", { text: m.a }), m.b ? h("span", { class: "site-tag", text: "BOT" }) : null, h("span", { class: "sub", text: ticketDate(m.t) })),
      m.c ? h("div", { class: "msg" }, md(m.c)) : null, m.f.map(file))) : h("div", { class: "empty-state", text: "Aucun message." });
    const del = async () => {
      if (!confirm(`Supprimer définitivement l’archive du ticket #${t.num} ?`)) return;
      try { toast((await api(`/guilds/${state.gid}/tickets/archives/${id}/delete`, { method: "POST", body: {} })).message, "ok"); load(); }
      catch (err) { if (err.code === 401) return render(); toast(err.message, "err"); }
    };
    root.replaceChildren(
      h("div", { class: "card cmd" }, h("div", { class: "recrut-actions" }, h("button", { class: "btn small", type: "button", onclick: load }, "← Retour aux archives"), admin ? h("button", { class: "btn small danger", type: "button", onclick: del }, "Supprimer l’archive") : null),
        h("h3", { text: `🎫 #${t.num} · ${t.subject}` }), h("p", {}, h("strong", { text: t.title })),
        sub(`Ouvert par ${t.user} le ${ticketDate(t.createdAt)}. Fermé le ${ticketDate(t.closedAt)}${t.closed ? ` par ${t.closed}` : ""}.${t.claimed ? ` Pris en charge par ${t.claimed}.` : ""}`), t.reason ? h("p", { text: `Raison : ${t.reason}` }) : null),
      ...(t.log ? [h("div", { class: "card cmd rss-feed" }, h("h3", { text: "💬 Conversation" }), talk(t.log.main)), t.log.staff.length ? h("div", { class: "card cmd rss-feed" }, h("h3", { text: "🔒 Fil de l’équipe" }), talk(t.log.staff)) : ""]
        : [h("div", { class: "card cmd rss-feed" }, sub("Conversation non archivée."))]));
    window.scrollTo(0, 0);
  }
  load();
  return root;
}
