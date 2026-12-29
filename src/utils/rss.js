// Flux RSS / Atom : chaque nouvel article est annoncé une seule fois dans le salon choisi (Admin › Flux RSS du panel web)
const crypto = require("crypto");
const { EmbedBuilder, escapeMarkdown, PermissionFlagsBits: P } = require("discord.js");
const { XMLParser } = require("fast-xml-parser");
const { safeFetch, FetchError } = require("./safeFetch");
const repo = require("../database/rssRepository");
const { NETWORKS, isYoutube } = require("./social");
const { getGuildSettings } = require("../database/guildSettingsRepository");

const POLL_MS = 10 * 60 * 1000;
const MAX_ITEMS = 50; // articles lus dans un flux
const BURST = 5;      // annonces au plus par passage : les plus récentes
const DEFAULT_TEXT = "📰 Nouvelle actu !";
const DAY = 864e5;

// ---------- lecture ----------
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", parseTagValue: false, parseAttributeValue: false, processEntities: false, cdataPropName: "#cdata", trimValues: true });
const NAMED = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", ndash: "–", mdash: "—",
  eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", acirc: "â", ccedil: "ç", ocirc: "ô", ucirc: "û", ugrave: "ù", icirc: "î", iuml: "ï", euml: "ë", Eacute: "É", Agrave: "À", oelig: "œ" };
const char = (n) => { try { return n ? String.fromCodePoint(n) : ""; } catch { return ""; } };
const unescape = (s) => String(s).replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,8}));/gi, (all, hex, dec, name) => hex ? char(parseInt(hex, 16)) : dec ? char(Number(dec)) : NAMED[name] ?? all);
const list = (v) => v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
// contenu d'une balise : le CDATA est déjà du texte brut, le reste est à décoder
function raw(v) {
  v = list(v)[0];
  if (v === undefined) return "";
  if (typeof v !== "object") return unescape(v);
  return (v["#cdata"] !== undefined ? list(v["#cdata"]).join("") : "") + (v["#text"] !== undefined ? unescape(v["#text"]) : "");
}
const attr = (v, k) => typeof v === "object" && v && v[`@${k}`] !== undefined ? unescape(v[`@${k}`]).trim() : "";
const plain = (html) => unescape(String(html).slice(0, 20000).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]{0,2000}>/g, " ")).replace(/\s+/g, " ").trim();
const cut = (s, n) => { const c = [...s]; return c.length > n ? `${c.slice(0, n - 1).join("").trimEnd()}…` : s; };
function link(v, base) { try { const u = new URL(v, base); return /^https?:$/.test(u.protocol) && u.href.length <= 1500 ? u.href : ""; } catch { return ""; } }

const atomLink = (e) => { const l = list(e.link).filter(x => typeof x === "object"); return attr(l.find(x => !attr(x, "rel") || attr(x, "rel") === "alternate"), "href"); };
const isImage = (x) => /^image\//i.test(attr(x, "type")) || attr(x, "medium") === "image" || (!attr(x, "type") && !attr(x, "medium") && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(attr(x, "url") || attr(x, "href")));
function imageOf(e, html, base) {
  const media = [...list(e["media:content"]), ...list(e["media:group"]).flatMap(g => list(g?.["media:content"])), ...list(e.enclosure), ...list(e.link).filter(x => attr(x, "rel") === "enclosure")].filter(isImage)
    .concat(list(e["media:thumbnail"]), list(e["media:group"]).flatMap(g => list(g?.["media:thumbnail"])));
  const found = media.map(x => attr(x, "url") || attr(x, "href")).find(Boolean) || unescape(/<img\b[^>]{0,1000}?\ssrc\s*=\s*["']([^"']{1,1500})["']/i.exec(html)?.[1] || "");
  return found ? link(found, base) : "";
}

function parse(xml, url) {
  let doc;
  try { doc = parser.parse(xml); } catch { doc = {}; }
  const rss = doc.rss?.channel || doc["rdf:RDF"]?.channel, atom = doc.feed;
  const root = list(rss)[0] ?? (atom !== undefined ? atom : undefined);
  if (root === undefined) return null;
  const entries = atom !== undefined && !rss ? list(atom?.entry) : list(root?.item).concat(list(doc["rdf:RDF"]?.item));
  const items = entries.filter(e => e && typeof e === "object").map(e => {
    const html = (raw(e["content:encoded"]) || raw(e.content) || raw(e.description) || raw(e.summary)).slice(0, 60000);
    const href = link(raw(e.link).trim() || atomLink(e) || (attr(list(e.guid)[0], "isPermaLink") !== "false" ? raw(e.guid).trim() : ""), url);
    const title = plain(raw(e.title));
    const id = raw(e.guid).trim() || raw(e.id).trim() || href || title;
    return { key: crypto.createHash("sha1").update(id).digest("hex"), id, title: cut(title || "Nouvel article", 250), url: href, text: cut(plain(raw(e.description) || raw(e.summary) || html), 300),
      image: imageOf(e, html, href || url), date: Date.parse(raw(e.pubDate) || raw(e.published) || raw(e["dc:date"]) || raw(e.updated)) || null };
  }).filter(i => i.id);
  if (items.every(i => i.date)) items.sort((a, b) => b.date - a.date); // du plus récent au plus ancien
  return { title: cut(plain(raw(root?.title)) || new URL(url).hostname, 100), items: items.slice(0, MAX_ITEMS) };
}

const ACCEPT = "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, text/html;q=0.5";
// « url » peut aussi être la page d'un site qui annonce son flux ; url renvoyée = adresse du flux
async function readFeed(url) {
  let page;
  try { page = await safeFetch(url, { accept: ACCEPT }); }
  catch (e) {
    // le service de flux de YouTube répond parfois « introuvable » pendant quelques heures, même pour une chaîne qui existe
    if (isYoutube(url) && /« (404|5\d\d) »/.test(e.message)) throw new FetchError("YouTube ne donne pas la liste des vidéos pour l’instant. Réessaie plus tard, ou vérifie la chaîne si cela dure");
    throw e;
  }
  let feed = parse(page.text, page.url);
  if (feed) return { url, ...feed };
  for (const [tag] of page.text.slice(0, 300000).matchAll(/<link\b[^>]{0,1000}>/gi)) {
    if (!/type\s*=\s*["']?application\/(rss|atom)\+xml/i.test(tag)) continue;
    const href = link(unescape(/href\s*=\s*["']([^"']+)/i.exec(tag)?.[1] || ""), page.url);
    if (!href) continue;
    page = await safeFetch(href, { accept: ACCEPT });
    feed = parse(page.text, page.url);
    if (feed) return { url: href, ...feed };
  }
  throw new FetchError("Aucun flux RSS trouvé à cette adresse");
}

// beaucoup de sites (WordPress…) ne mettent pas l'image dans le flux : on regarde celle prévue pour les partages
async function pageImage(url) {
  if (!url) return "";
  try {
    const page = await safeFetch(url, { accept: "text/html", timeout: 8e3 });
    for (const [tag] of page.text.slice(0, 300000).matchAll(/<meta\b[^>]{0,2000}>/gi)) {
      if (/(property|name)\s*=\s*["']?(og:image|twitter:image)["'\s]/i.test(tag)) return link(unescape(/content\s*=\s*["']([^"']+)/i.exec(tag)?.[1] || ""), page.url);
    }
  } catch { /* sans image */ }
  return "";
}

// ---------- envoi ----------
const NEEDS = [[P.ViewChannel, "Voir le salon"], [P.SendMessages, "Envoyer des messages"], [P.EmbedLinks, "Intégrer des liens"]];
function channelProblem(guild, channelId) {
  const channel = guild.channels.cache.get(channelId);
  if (!channel || ![0, 5].includes(channel.type)) return "Salon introuvable : choisis-en un autre";
  const perms = channel.permissionsFor(guild.members.me);
  const missing = NEEDS.filter(([p]) => !perms?.has(p)).map(([, n]) => n);
  return missing.length ? `Il manque au bot dans #${channel.name} : ${missing.join(", ")}` : null;
}
async function socialRole(guild) {
  const id = (await getGuildSettings(guild.id)).socialRoleId;
  return (id && guild.roles.cache.get(id)) || null;
}

async function announce(guild, feed, item, { test = false } = {}) {
  const channel = guild.channels.cache.get(feed.channelId);
  const network = NETWORKS[feed.network]; // absent pour un flux RSS
  const role = test ? null : network ? guild.roles.cache.get(feed.roleId) || null : feed.mention ? await socialRole(guild) : null;
  const content = `${test ? "🧪 **Test** · " : ""}${role ? `<@&${role.id}> ` : ""}${feed.text || network?.text || DEFAULT_TEXT}`;
  const allowedMentions = role ? { roles: [role.id] } : { parse: [] };
  // YouTube : avec le lien dans le message, Discord affiche la vidéo et son lecteur
  if (feed.network === "youtube" && item.url) return void await channel.send({ content: `${content}\n**${escapeMarkdown(item.title)}**\n${item.url}`, allowedMentions });
  const image = item.image || await pageImage(item.url);
  const embed = new EmbedBuilder().setColor(network?.color ?? 0xf26522).setTitle(item.title).setFooter({ text: feed.title });
  if (item.url) embed.setURL(item.url);
  if (item.text) embed.setDescription(item.text);
  if (item.date) embed.setTimestamp(item.date);
  if (image) embed.setImage(image);
  const payload = { content, embeds: [embed], allowedMentions };
  try { await channel.send(payload); }
  catch (e) {
    if (!image || e.status !== 400) throw e;
    embed.setImage(null); // image refusée par Discord : l'annonce part sans elle
    await channel.send(payload);
  }
}

// ---------- vérification ----------
async function checkFeed(guild, feed, items) {
  const keys = items.map(i => i.key);
  if (!feed.primed) {
    await repo.markSeen(feed.id, keys);
    await repo.setPrimed(feed.id);
    return repo.setResult(feed.id, null);
  }
  const problem = channelProblem(guild, feed.channelId);
  if (problem) return repo.setResult(feed.id, problem); // rien n'est noté comme vu : annoncé une fois le salon réparé
  const seen = await repo.seenItems(feed.id);
  // un vieil article peut réapparaître dans le flux quand un autre est supprimé : il n'est pas nouveau
  const fresh = items.filter(i => !seen.has(i.key) && !(i.date && i.date < Number(feed.since) - DAY));
  await repo.markSeen(feed.id, keys.filter(k => !seen.has(k) && !fresh.slice(0, BURST).some(i => i.key === k)));
  let error = null;
  for (const item of fresh.slice(0, BURST).reverse()) {
    if (!await repo.claim(feed.id, item.key)) continue;
    try { await announce(guild, feed, item); }
    catch (e) {
      error = "Discord a refusé une annonce";
      console.log(`[RSS] envoi impossible (${guild.id}) :`, e.message);
      if (!(e.status >= 400 && e.status < 500)) { await repo.release(feed.id, item.key); break; } // panne passagère : nouvel essai au prochain passage
    }
  }
  await repo.prune(feed.id, keys);
  await repo.setResult(feed.id, error);
}

const waits = new Map(); // adresse en panne → { fails, next } : essais de plus en plus espacés (6 h au plus, 1 h pour YouTube dont les pannes sont courtes)
async function checkRss(client) {
  const byUrl = new Map(); // un flux suivi par plusieurs serveurs n'est lu qu'une fois
  for (const f of await repo.listActive()) if (client.guilds.cache.has(f.guildId)) byUrl.set(f.url, [...(byUrl.get(f.url) || []), f]);
  for (const url of waits.keys()) if (!byUrl.has(url)) waits.delete(url);
  const queue = [...byUrl].filter(([url]) => !(waits.get(url)?.next > Date.now()));
  const worker = async () => {
    for (let next; (next = queue.shift());) {
      const [url, feeds] = next;
      try {
        const { items } = await readFeed(url);
        waits.delete(url);
        for (const f of feeds) await checkFeed(client.guilds.cache.get(f.guildId), f, items);
      } catch (e) {
        if (!(e instanceof FetchError)) { console.log("[RSS] erreur :", e.message); continue; }
        const fails = (waits.get(url)?.fails || 0) + 1;
        waits.set(url, { fails, next: Date.now() + Math.min(POLL_MS * 2 ** (fails - 1), (isYoutube(url) ? 1 : 6) * 36e5) - 5e3 });
        for (const f of feeds) await repo.setResult(f.id, e.message);
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
}

module.exports = { POLL_MS, DEFAULT_TEXT, parse, readFeed, checkRss, checkFeed, announce, channelProblem, socialRole, FetchError, waits };
