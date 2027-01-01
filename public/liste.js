"use strict";
// listes publiques en lecture seule : tous les JDR (avec leur fiche), ceux qui recrutent, les streamers, ou les fiches des MJ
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

const root = document.getElementById("liste");
const token = location.pathname.split("/")[2];
let data = null, error = "", filter = "", style = "", last = "";

const md = (text) => RichText.render(text);
const tag = (x) => x ? h("span", { class: `site-tag ${x.key}`, text: `${x.emoji} ${x.label}` }) : null;
const tags = (j) => h("div", { class: "site-tags" }, tag(j.status), tag(j.recruitment), j.style ? h("span", { class: "site-tag", text: j.style }) : null);
const mj = (j) => j.mj.length ? h("div", { class: "sub", text: `🎙️ MJ : ${j.mj.join(", ")}` }) : null;
const places = (s) => s.places === null ? `${s.used} joueur(s)` : s.free ? `${s.free} place(s) libre(s) sur ${s.places}` : "Complet : liste d’attente";
const picture = (j) => j.image ? h("img", { class: "site-image", src: j.image, alt: "", loading: "lazy" }) : null;
const empty = (text) => h("div", { class: "card empty-state", text });

function sheet(j) {
  return h("article", { class: "card site-sheet" },
    h("a", { class: "btn small", href: "#" }, "← Tous les JDR"),
    picture(j), h("h2", { text: j.name }), tags(j), mj(j),
    h("div", { class: "msg" }, j.description ? md(j.description) : "Pas encore de description."),
    j.played.some(p => p.n) ? h("div", {}, h("h3", { text: "🎲 Sessions déjà jouées" }),
      j.played.map(p => h("div", { text: p.name ? `${p.name} : ${p.n}` : String(p.n) }))) : null);
}

function listJdr() {
  const known = [...new Map(data.jdrs.filter(j => j.status).map(j => [j.status.key, j.status])).values()];
  if (!known.some(s => s.key === filter)) filter = "";
  const pick = (key, label) => h("button", { class: `btn small${filter === key ? " primary" : ""}`, type: "button", "aria-pressed": String(filter === key), onclick: () => { filter = key; draw(); } }, label);
  // styles des JDR affichés : la liste suit ceux du serveur
  const text = (s) => s.replace(/^[^\p{L}\p{N}]+/u, "");
  const styles = [...new Set(data.jdrs.map(j => j.style).filter(Boolean))].sort((a, b) => text(a).localeCompare(text(b), "fr"));
  if (!styles.includes(style)) style = "";
  const select = h("select", { id: "style", "aria-label": "Style", onchange: (e) => { style = e.target.value; draw(); document.getElementById("style")?.focus(); } },
    h("option", { value: "" }, "🎨 Tous les styles"), styles.map(s => h("option", { value: s, selected: s === style }, s)));
  const statuses = known.length > 1 ? [pick("", "Tous"), known.map(s => pick(s.key, `${s.emoji} ${s.label}`))] : null;
  const byStyle = styles.length > 1 || (styles.length && data.jdrs.some(j => !j.style)) ? select : null;
  const shown = data.jdrs.filter(j => (!filter || j.status?.key === filter) && (!style || j.style === style));
  return [
    statuses || byStyle ? h("div", { class: "site-filters" }, statuses, byStyle) : null,
    shown.length ? null : empty("Aucun JDR ne correspond à ces filtres."),
    h("div", { class: "site-grid" }, shown.map(j => h("a", { class: "card site-card", href: `#${encodeURIComponent(j.id)}` }, picture(j), h("h3", { text: j.name }), tags(j), mj(j), h("span", { class: "site-more", text: "Voir la fiche →" }))))
  ];
}

function listRecrut() {
  return [h("div", { class: "site-grid" }, data.jdrs.map(j => h("article", { class: "card site-card" },
    picture(j), h("h3", { text: j.name }), tags(j), mj(j),
    j.description ? h("div", { class: "msg" }, md(j.description)) : null,
    j.slots.map(s => h("div", { class: "sub", text: `${s.name ? `👥 ${s.name} · ` : ""}🪑 ${places(s)}` })),
    // nouvel onglet : Discord refuse la connexion à l'intérieur d'un autre site
    h("a", { class: "btn primary", href: j.apply, target: "_blank", rel: "noopener" }, "✋ Je postule")))),
  data.invite ? h("p", { class: "sub site-invite" }, "Pour postuler, il faut être membre du serveur Discord. ", h("a", { href: data.invite, target: "_blank", rel: "noopener noreferrer" }, "Rejoindre le serveur")) : null];
}

function listStreamers() {
  // en live d'abord ; un live dont la date limite est passée n'est plus affiché
  const on = (s) => !!s.live && s.live.until * 1000 > Date.now();
  const l = [...data.streamers].sort((a, b) => on(b) - on(a));
  return [h("div", { class: "site-grid" }, l.map(s => h("a", { class: `card site-card${on(s) ? " site-live" : ""}`, href: `https://www.twitch.tv/${encodeURIComponent(s.login)}`, target: "_blank", rel: "noopener noreferrer" },
    h("div", { class: "site-streamer" }, s.avatar ? h("img", { src: s.avatar, alt: "", loading: "lazy", width: 56, height: 56, referrerpolicy: "no-referrer" }) : null,
      h("div", {}, h("h3", { text: s.name }), on(s) ? h("span", { class: "site-badge", text: "EN LIVE" }) : null)),
    on(s) && s.live.title ? h("p", { class: "site-title", text: s.live.title }) : null,
    h("span", { class: "site-more", text: on(s) ? "Regarder le live →" : "Voir la chaîne Twitch →" }))))];
}

function listMj() {
  const games = (title, l) => l.length ? h("div", {}, h("strong", { text: title }), h("ul", { class: "site-jdr" }, l.map(j => h("li", { text: `${j.name}${j.groups.length ? ` (${j.groups.join(", ")})` : ""}` })))) : null;
  return [h("div", { class: "site-grid" }, data.mjs.map(m => h("article", { class: "card site-card" },
    h("div", { class: "site-streamer" }, h("img", { src: m.photo, alt: "", loading: "lazy", width: 88, height: 88, referrerpolicy: "no-referrer" }), h("h3", { text: m.name })),
    m.text ? h("div", { class: "msg" }, md(m.text)) : null, games("🎲 Ses JDR", m.main), games("🤝 MJ secondaire", m.co))))];
}

function draw() {
  let content;
  if (error) content = [empty(error)];
  else if (data.kind === "streamers") content = data.streamers.length ? listStreamers() : [empty("Aucun streamer pour l’instant.")];
  else if (data.kind === "mj") content = data.mjs.length ? listMj() : [empty("Aucune fiche de MJ pour l’instant.")];
  else if (data.kind === "roles") content = [empty("Ce lien fonctionne. Il ne s’intègre pas dans une page : colle-le dans les réglages de ton site.")];
  else if (!data.jdrs.length) content = [empty(data.kind === "recrut" ? "Aucun JDR ne recrute pour l’instant." : "Aucun JDR pour l’instant.")];
  else if (data.kind === "recrut") content = listRecrut();
  else {
    let id = ""; try { id = decodeURIComponent(location.hash.slice(1)); } catch {}
    const j = id && data.jdrs.find(x => x.id === id);
    content = j ? [sheet(j)] : listJdr();
  }
  root.replaceChildren(...content.filter(Boolean));
}

async function load() {
  try {
    const res = await fetch(`/liste/${token}/data`);
    const text = await res.text();
    if (text === last) return; // rien de neuf : on ne dérange pas la lecture
    const next = JSON.parse(text);
    error = res.ok ? "" : next.error;
    if (res.ok) data = next;
    last = text;
  } catch {
    if (data) return; // coupure passagère : la dernière liste reste affichée
    error = "Liste momentanément indisponible";
  }
  draw();
}

window.addEventListener("hashchange", () => { if (data) { draw(); window.scrollTo(0, 0); } });
load();
// page laissée ouverte : actualisée toutes les 20 secondes, et dès qu'on revient sur l'onglet
const refresh = () => { if (!document.hidden) load(); };
setInterval(refresh, 20e3);
document.addEventListener("visibilitychange", refresh);
