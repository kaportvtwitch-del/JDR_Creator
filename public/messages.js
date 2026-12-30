// Éditeur de texte à boutons (messages du bot, profil, sessions, sondages, journal) et panel Admin › Messages du bot
// (utilise h, api, toast, state, sub de app.js et RichText de richText.js)
const RT_TAGS = { B: "b", STRONG: "b", I: "i", EM: "i", U: "u", S: "s", STRIKE: "s", DEL: "s" };

// contenu de l’éditeur -> morceaux de texte avec leur style
function rtRead(root) {
  const runs = [];
  let text = "", breakNext = false;
  const push = (t, marks) => {
    if (breakNext && text && !text.endsWith("\n") && t !== "\n") { runs.push({ t: "\n" }); text += "\n"; }
    breakNext = false;
    runs.push({ t, ...marks }); text += t;
  };
  const walk = (node, marks) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) { if (c.data) push(c.data.replace(/\u00a0/g, " "), marks); continue; }
      if (c.nodeType !== 1) continue;
      if (c.tagName === "BR") { push("\n", {}); continue; }
      if (c.dataset.raw) { push(c.dataset.raw, marks); continue; } // salon ou émoji du serveur : écrit <#id> ou <:nom:id> sur Discord
      const block = /^(DIV|P|LI)$/.test(c.tagName);
      if (block && text && !text.endsWith("\n")) push("\n", {});
      const own = RT_TAGS[c.tagName] || c.dataset.s;
      walk(c, own ? { ...marks, [own]: 1 } : marks);
      if (block) breakNext = true;
    }
  };
  walk(root, {});
  return runs;
}

// salon mentionné : son nom, d’un seul bloc
const rtChannel = (raw) => h("span", { class: "rt-chan", contenteditable: "false", "data-raw": raw }, `#${state.ctx?.channels.find(c => c.id === raw.slice(2, -1))?.name || "salon"}`);

// salon ou émoji du serveur, d’un seul bloc
const RT_BLOCK = /(<#\d+>|<a?:\w+:\d+>)/;
function rtBlock(raw) {
  if (raw.startsWith("<#")) return rtChannel(raw);
  const img = RichText.emoji(raw);
  img.dataset.raw = raw;
  return img;
}

// morceaux enregistrés -> éditeur (construit sans HTML interprété)
function rtWrite(root, runs) {
  root.replaceChildren();
  for (const r of runs || []) {
    r.t.split("\n").forEach((t, k) => {
      if (k) root.append(document.createElement("br"));
      if (!t) return;
      let node = document.createDocumentFragment();
      node.append(...t.split(RT_BLOCK).map((part, n) => (n % 2 ? rtBlock(part) : part)));
      for (const [key, tag] of [["i", "i"], ["b", "b"], ["s", "s"], ["u", "u"], ["p", "span"], ["c", "span"]]) {
        if (!r[key]) continue;
        const el = document.createElement(tag);
        if (tag === "span") el.dataset.s = key;
        el.append(node); node = el;
      }
      root.append(node);
    });
  }
}

// élément spoiler / encadré qui contient la sélection (ou le curseur), sinon null
function rtInside(editor, key) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !editor.contains(sel.anchorNode)) return null;
  for (let n = sel.getRangeAt(0).commonAncestorContainer; n && n !== editor; n = n.parentNode) if (n.dataset?.s === key) return n;
  return null;
}

// spoiler / encadré : entoure la sélection, ou retire le style si on y est déjà ; le texte reste sélectionné
function rtToggle(editor, key) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !editor.contains(sel.anchorNode)) return toast("Sélectionne d’abord du texte dans le message");
  const range = sel.getRangeAt(0);
  const inside = rtInside(editor, key);
  if (inside) {
    const nodes = [...inside.childNodes];
    inside.replaceWith(...nodes);
    if (nodes.length) { range.setStartBefore(nodes[0]); range.setEndAfter(nodes.at(-1)); sel.removeAllRanges(); sel.addRange(range); }
    return;
  }
  if (range.collapsed) return toast("Sélectionne d’abord du texte");
  const span = document.createElement("span");
  span.dataset.s = key;
  span.append(range.extractContents());
  range.insertNode(span);
  sel.selectAllChildren(span);
}

// éditeur complet : boutons, zone de texte et compteur. runs() = morceaux, value = markdown Discord
// max : nombre ou fonction ; les marques de mise en forme comptent, comme sur Discord
// channels : ajoute la liste « Insérer un salon »
function rtField({ runs, text = "", placeholder = "Ton message…", max = 2000, channels = false }) {
  const editor = h("div", { class: "rt-editor", contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": placeholder, "data-placeholder": placeholder });
  rtWrite(editor, runs || RichText.fromMarkdown(text || ""));
  const count = h("div", { class: "rt-count" });
  const value = () => RichText.toMarkdown(rtRead(editor)).trim();
  const limit = () => (typeof max === "function" ? max() : max);
  const paint = () => {
    const n = value().length;
    count.textContent = `${n} / ${limit()}`;
    count.classList.toggle("over", n > limit());
  };
  editor.addEventListener("paste", (e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); });
  editor.addEventListener("input", () => {
    if (!editor.textContent && !editor.querySelector("img") && editor.querySelectorAll("br").length < 2) editor.replaceChildren(); // de nouveau vide : l’indication revient
    paint(); sync();
  });
  // boutons allumés : styles du texte sélectionné, ou de ce qu’on va taper
  const tools = [];
  const sync = () => {
    const here = document.activeElement === editor && editor.contains(window.getSelection().anchorNode);
    for (const [button, isOn] of tools) {
      const on = here && isOn();
      button.classList.toggle("on", on);
      button.setAttribute("aria-pressed", String(on));
    }
  };
  // Ctrl+B sans sélection, ou passage à un autre champ : la sélection ne bouge pas
  for (const type of ["keyup", "focus", "blur"]) editor.addEventListener(type, sync);
  const tool = (label, title, cls, run, isOn) => {
    const button = h("button", { type: "button", class: `btn small ${cls}`, title, "aria-label": title, "aria-pressed": "false",
      onmousedown: (e) => e.preventDefault(), onclick: () => { editor.focus(); run(); paint(); sync(); } }, label);
    tools.push([button, isOn]);
    return button;
  };
  const cmd = (c) => [() => document.execCommand(c), () => document.queryCommandState(c)];
  const mark = (key) => [() => rtToggle(editor, key), () => !!rtInside(editor, key)];
  const [emoji, emojis] = emojiPicker((x) => insert(x), true);
  const salon = channels ? h("select", { class: "rt-salon", "aria-label": "Insérer un salon", onchange: () => { if (salon.value) insert(`<#${salon.value}>`); salon.value = ""; } },
    h("option", { value: "" }, "# Insérer un salon…"), channelOptions(state.ctx.channels)) : null;
  const box = h("div", { class: "rt-field" }, h("div", { class: "rt-bar" },
    tool("G", "Gras", "rt-b", ...cmd("bold")), tool("I", "Italique", "rt-i", ...cmd("italic")),
    tool("S", "Souligné", "rt-u", ...cmd("underline")), tool("ab", "Barré", "rt-s", ...cmd("strikeThrough")),
    tool("Encadré", "Surligné sur fond gris", "", ...mark("c")),
    tool("👁 Spoil", "Texte masqué", "", ...mark("p")), emoji, salon), emojis, editor, count);
  paint();
  // position du curseur gardée quand on passe par une liste ou un bouton
  let caret = null;
  const keep = () => { const sel = window.getSelection(); if (sel.rangeCount && editor.contains(sel.anchorNode)) caret = sel.getRangeAt(0).cloneRange(); };
  editor.addEventListener("input", keep); // « selectionchange » arrive parfois après la frappe
  const insert = (t) => {
    keep();
    const range = caret && editor.contains(caret.startContainer) ? caret : document.createRange();
    if (range !== caret) { range.selectNodeContents(editor); range.collapse(false); }
    range.deleteContents();
    const end = document.createTextNode(RT_BLOCK.test(t) ? " " : t);
    range.insertNode(end);
    if (end.data !== t) end.before(rtBlock(t));
    range.setStartAfter(end); range.collapse(true);
    caret = range.cloneRange();
    editor.focus();
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    paint();
  };
  return Object.defineProperties(box, {
    insert: { value: insert },
    value: { get: value },
    tooLong: { get: () => value().length > limit() },
    runs: { value: () => rtRead(editor) },
    setText: { value: (t) => { rtWrite(editor, RichText.fromMarkdown(t || "")); paint(); } },
    refresh: { value: paint },
    sync: { value: () => { keep(); sync(); } }
  });
}

// curseur ou sélection déplacés : un seul écouteur pour tous les éditeurs de la page
document.addEventListener("selectionchange", () => { for (const box of document.querySelectorAll(".rt-field")) box.sync(); });

// texte enregistré, affiché mis en forme (lecture seule)
function rtPreview(text) {
  const el = h("div", { class: "rt-view" });
  rtWrite(el, RichText.fromMarkdown(text || ""));
  return el;
}

function messagesView() {
  const card = h("div", { class: "card cmd tablecard" });
  let data = null, current = 0;
  const load = () => api(`/guilds/${state.gid}/messages`).then((r) => { data = r; draw(); })
    .catch(err => card.replaceChildren(sub(err.message)));

  const draw = () => {
    const msg = data.messages.find(m => m.id === current);
    const d = msg?.data || { runs: [], embed: false, title: "", color: "#5865f2", links: [], roles: [] };
    const links = d.links.map(l => ({ ...l }));
    const roles = new Set(d.roles);
    const roleLabels = { ...d.roleLabels };
    const once = new Set(d.once); // rôles que le membre ne peut pas retirer

    const picker = h("select", { onchange: () => { current = Number(picker.value); draw(); } },
      h("option", { value: "0" }, "➕ Nouveau message"),
      data.messages.map(m => h("option", { value: String(m.id) }, `${m.published ? "🟢" : "💾"} ${m.name}`)));
    picker.value = String(msg?.id || 0);
    const name = h("input", { type: "text", maxlength: 80, placeholder: "Nom de la sauvegarde (ex. Règlement)" });
    name.value = msg?.name || "";
    const channel = h("select", {}, h("option", { value: "" }, "— choisir un salon —"), data.channels.map(c => h("option", { value: c.id }, `#${c.name}`)));
    channel.value = msg?.channelId || "";
    channel.disabled = !!msg?.published;

    const embed = h("input", { type: "checkbox", role: "switch", class: "switch", onchange: () => { embedBox.hidden = !embed.checked; editor.refresh(); } });
    embed.checked = d.embed;
    const editor = rtField({ runs: d.runs, channels: true, max: () => (embed.checked ? 4096 : 2000) });
    const title = h("input", { type: "text", maxlength: 256, placeholder: "Titre de l’embed (facultatif)", "aria-label": "Titre de l’embed" });
    title.value = d.title;
    const color = h("input", { type: "color", value: d.color });
    const embedBox = h("div", {}, withEmoji(title), h("label", { class: "recrut-line" }, "Couleur de la bande", color));
    embedBox.hidden = !d.embed;

    // une ligne par bouton rôle : texte modifiable, sinon le nom du rôle
    const roleList = h("div");
    const paintRoles = () => roleList.replaceChildren(...[...roles].map(id => {
      const role = data.roles.find(r => r.id === id)?.name || "Rôle indisponible";
      const label = h("input", { type: "text", maxlength: 80, placeholder: role, oninput: () => { roleLabels[id] = label.value; } });
      label.value = roleLabels[id] || "";
      const mode = h("select", { "aria-label": `Fonctionnement du bouton ${role}`, onchange: () => { once[mode.value ? "add" : "delete"](id); } },
        h("option", { value: "" }, "🔁 Classique : un clic donne le rôle, un autre le retire"),
        h("option", { value: "1" }, "🔒 Rôle unique : donne le rôle, le membre ne peut pas le retirer"));
      mode.value = once.has(id) ? "1" : "";
      return h("div", { class: "recrut-cand" }, sub(`Rôle : ${role} — texte du bouton`), label, mode,
        h("button", { type: "button", class: "btn small danger", onclick: () => { roles.delete(id); once.delete(id); delete roleLabels[id]; paintRoles(); } }, "Retirer ce rôle"));
    }));
    const rolePick = h("select", { onchange: () => { if (rolePick.value) roles.add(rolePick.value); rolePick.value = ""; paintRoles(); } },
      h("option", { value: "" }, "➕ Ajouter un bouton rôle…"), data.roles.map(r => h("option", { value: r.id }, r.name)));

    const linkList = h("div");
    const paintLinks = () => linkList.replaceChildren(...links.map((l, k) => {
      const label = h("input", { type: "text", maxlength: 80, placeholder: "Texte du bouton", oninput: () => { l.label = label.value; } });
      const url = h("input", { type: "url", maxlength: 512, placeholder: "https://…", oninput: () => { l.url = url.value; } });
      label.value = l.label; url.value = l.url;
      return h("div", { class: "recrut-cand" }, label, url, h("button", { type: "button", class: "btn small danger", onclick: () => { links.splice(k, 1); paintLinks(); } }, "Retirer ce lien"));
    }));
    const addLink = h("button", { type: "button", class: "btn small", onclick: () => { if (links.length >= 5) return toast("5 liens maximum", "err"); links.push({ label: "", url: "" }); paintLinks(); } }, "🔗 Ajouter un bouton lien");

    const actions = h("div", { class: "recrut-actions" });
    const post = async (action, ask) => {
      if (ask && !confirm(ask)) return;
      actions.querySelectorAll("button").forEach(b => { b.disabled = true; });
      try {
        const r = await api(`/guilds/${state.gid}/messages`, { method: "POST", body: { action, id: msg?.id, name: name.value, channelId: channel.value,
          data: { runs: editor.runs(), embed: embed.checked, title: title.value, color: color.value, links, roles: [...roles], roleLabels, once: [...once] } } });
        const ok = r.message.startsWith("✅");
        toast(r.message, ok ? undefined : "err");
        // en cas d’erreur la saisie reste ; on retient seulement la sauvegarde créée
        if (ok) { current = r.id || 0; return load(); }
        if (r.id && r.id !== msg?.id) { current = r.id; return load(); }
      } catch (err) { toast(err.message, "err"); }
      actions.querySelectorAll("button").forEach(b => { b.disabled = false; });
    };
    const btn = (label, cls, run) => h("button", { type: "button", class: `btn small ${cls}`, onclick: run }, label);
    actions.append(btn("💾 Enregistrer", "", () => post("save")),
      btn(msg?.published ? "🔄 Mettre à jour sur Discord" : "📨 Envoyer", "primary", () => post("send")));
    if (msg?.published) actions.append(btn("Retirer de Discord", "", () => post("unpublish", "Retirer ce message de Discord ? La sauvegarde reste.")));
    if (msg) actions.append(btn("🗑 Supprimer", "danger", () => post("delete", "Supprimer la sauvegarde et le message sur Discord ?")));

    paintRoles(); paintLinks();
    card.replaceChildren(h("div", { class: "tbl-head" }, h("h3", { text: "✉️ Messages du bot" })),
      picker, name, channel, editor,
      h("label", { class: "recrut-line" }, "Message en embed", embed), embedBox,
      sub("Boutons rôle : choisis pour chacun « Classique » (notifications…) ou « Rôle unique » (règlement…)."), rolePick, roleList,
      linkList, addLink, actions);
  };
  load();
  return card;
}
