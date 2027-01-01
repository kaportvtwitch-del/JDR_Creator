// Fiches des MJ : présentation et photo de chaque MJ, avec ses JDR et leurs groupes.
// Affichées par un bouton dans le sujet de chaque JDR, dans un sujet de forum qui réunit tous les MJ, et sur un site.
const crypto = require("crypto");
const { ActionRowBuilder: Row, ButtonBuilder: Btn, ButtonStyle: S, ChannelType, EmbedBuilder, PermissionFlagsBits: P, PermissionsBitField } = require("discord.js");
const CFG = require("../web/config");
const repo = require("../database/mjCardRepository");
const { getAllJdr } = require("../database/jdrRepository");
const { getCoMjsByJdr } = require("../database/accessRepository");
const { getGroupsByJdr } = require("../database/groupRepository");
const { getProfilesByGuild } = require("../database/profileRepository");
const { getGuildSettings } = require("../database/guildSettingsRepository");
const { refresh } = require("./refresh");

const MAX = { text: 1000, title: 90, intro: 1500 };
const DEFAULTS = { jdrButton: false, forumOn: false, forumId: "", title: "Nos MJ", text: "Clique sur un nom pour découvrir la fiche du MJ." };
const COLOR = 0x9b59b6;
const url = (image) => (image ? CFG.BASE_URL + image.path : null);

// tous les MJ du serveur (principaux et secondaires), avec leurs JDR : Map userId -> { main, co }
async function roster(guild) {
  const [jdrs, co, groups] = await Promise.all([getAllJdr(guild.id), getCoMjsByJdr(guild.id), getGroupsByJdr(guild.id)]);
  const map = new Map();
  const add = (userId, kind, j) => {
    if (!userId) return;
    if (!map.has(userId)) map.set(userId, { main: [], co: [] });
    map.get(userId)[kind].push({ id: j.id, name: j.name, groups: (groups.get(j.id) || []).map(g => g.name) });
  };
  for (const j of [...jdrs].sort((a, b) => a.name.localeCompare(b.name, "fr"))) {
    add(j.ownerId, "main", j);
    for (const id of co.get(j.id) || []) if (id !== j.ownerId) add(id, "co", j);
  }
  return map;
}

const memberOf = async (guild, id) => guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null));

// fiches affichables : le MJ l'a remplie (texte ou photo), il est toujours MJ et membre du serveur
async function visible(guild) {
  const [mjs, cards, images] = await Promise.all([roster(guild), repo.getCards(guild.id), repo.getImages(guild.id)]);
  const out = [];
  for (const [userId, games] of mjs) {
    const card = cards.get(userId), photo = images.get(repo.mjKey(guild.id, userId)) || null;
    if (!card?.text && !photo) continue;
    const member = await memberOf(guild, userId);
    if (member) out.push({ userId, member, name: member.displayName, text: card?.text || "", site: card ? !!card.site : true, photo, ...games });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

async function config(guildId) { return { ...DEFAULTS, ...(await repo.getSettings(guildId)).data }; }

// ---------- message de présentation ----------
function embedOf(guild, c, profiles) {
  const line = (j) => {
    const thread = profiles.get(j.id)?.forumThreadId, name = j.name.replace(/[[\]\\*_`~|]/g, "\\$&");
    return `• ${thread ? `[${name}](https://discord.com/channels/${guild.id}/${thread})` : `**${name}**`}${j.groups.length ? ` (${j.groups.length > 1 ? "groupes" : "groupe"} : ${j.groups.join(", ")})` : ""}`;
  };
  const field = (name, list) => {
    let value = "";
    for (const [i, j] of list.entries()) {
      const l = line(j).slice(0, 400);
      if (value.length + l.length > 980) { value += `… et ${list.length - i} autre(s)`; break; }
      value += `${l}\n`;
    }
    return { name, value };
  };
  return new EmbedBuilder().setColor(COLOR).setTitle(`🎙️ ${c.name}`.slice(0, 256)).setThumbnail(url(c.photo) || c.member.displayAvatarURL({ extension: "png", size: 256 }))
    .setDescription(c.text || "*Pas encore de présentation*")
    .addFields(...(c.main.length ? [field("🎲 Ses JDR", c.main)] : []), ...(c.co.length ? [field("🤝 MJ secondaire", c.co)] : []));
}
const button = (c, label = c.name) => new Btn().setCustomId(`fichemj:${c.userId}`).setLabel(label.slice(0, 80)).setEmoji("🎙️").setStyle(S.Secondary);

async function handle(i) {
  try {
    await i.deferReply({ ephemeral: true });
    const c = (await visible(i.guild)).find(x => x.userId === i.customId.split(":")[1]);
    if (!c) return await i.editReply("ℹ️ Cette fiche n’est plus disponible.");
    await i.editReply({ embeds: [embedOf(i.guild, c, await getProfilesByGuild(i.guild.id))], allowedMentions: { parse: [] } });
  } catch (e) {
    console.log("[FICHE MJ]", e.message);
    await i.editReply("❌ Fiche indisponible, réessaie dans un instant.").catch(() => {});
  }
}

// ---------- sujet de chaque JDR : image, et un bouton par MJ qui a une fiche ----------
async function decorate(guild, embed, jdr, rows) {
  const [cfg, image] = await Promise.all([config(guild.id), repo.getImage(repo.jdrKey(jdr.id))]);
  // image large : en grand sous le texte ; logo carré : à côté du titre
  if (image) embed[image.w / image.h >= 1.3 ? "setImage" : "setThumbnail"](url(image));
  if (!cfg.jdrButton || rows.length >= 5) return rows;
  const mine = (await visible(guild)).filter(c => [...c.main, ...c.co].some(j => j.id === jdr.id)).sort((a, b) => (b.userId === jdr.ownerId) - (a.userId === jdr.ownerId)).slice(0, 5);
  return mine.length ? [...rows, new Row().addComponents(mine.map(c => button(c, mine.length === 1 ? `Le MJ : ${c.name}` : c.name)))] : rows;
}

// ---------- sujet du forum qui réunit tous les MJ ----------
function messagesOf(cfg, cards) {
  const intro = new EmbedBuilder().setColor(COLOR).setTitle(cfg.title);
  const text = [cfg.text, cards.length ? "" : "*Aucune fiche pour l’instant.*"].filter(Boolean).join("\n\n");
  if (text) intro.setDescription(text);
  const out = [];
  for (let i = 0; i === 0 || i < cards.length; i += 25) {
    const rows = [];
    for (let k = i; k < Math.min(i + 25, cards.length); k += 5) rows.push(new Row().addComponents(cards.slice(k, Math.min(k + 5, i + 25)).map(c => button(c))));
    out.push({ content: i ? "**Suite des MJ**" : "", embeds: i ? [] : [intro], components: rows, allowedMentions: { parse: [] } });
  }
  return out;
}

const fetchThread = (guild, id) => (id ? guild.client.channels.fetch(id).catch(e => { if (e.status === 404) return null; throw e; }) : null);

async function removePost(guild, posted) {
  const thread = await fetchThread(guild, posted?.threadId);
  if (thread) await thread.delete("Fiches des MJ : sujet retiré ou déplacé");
  await repo.savePosted(guild.id, null);
}

// crée ou met à jour le sujet ; les messages inchangés ne sont pas renvoyés à Discord
async function syncPost(guild) {
  let { posted } = await repo.getSettings(guild.id);
  const cfg = await config(guild.id);
  if (posted && (!cfg.forumOn || posted.forumId !== cfg.forumId)) { await removePost(guild, posted); posted = null; }
  if (!cfg.forumOn || !cfg.forumId) return;
  const forum = await guild.channels.fetch(cfg.forumId).catch(() => null);
  if (forum?.type !== ChannelType.GuildForum) throw new Error("forum introuvable");

  const wanted = messagesOf(cfg, await visible(guild));
  const hash = (m) => crypto.createHash("sha1").update(JSON.stringify(m)).digest("hex");
  let thread = await fetchThread(guild, posted?.threadId);
  const first = thread && await thread.fetchStarterMessage({ force: true }).catch(() => null);
  if (thread && !first) { await thread.delete().catch(() => {}); thread = null; } // premier message effacé à la main : on repart à neuf

  if (!thread) {
    const tag = forum.flags?.has?.("RequireTag") ? forum.availableTags[0]?.id : null;
    thread = await forum.threads.create({ name: cfg.title.slice(0, 100), autoArchiveDuration: 10080, message: wanted[0], ...(tag ? { appliedTags: [tag] } : {}), reason: "Fiches des MJ" });
    posted = { forumId: forum.id, threadId: thread.id, title: cfg.title, messages: [{ id: thread.id, hash: hash(wanted[0]) }] };
    await repo.savePosted(guild.id, posted);
    await thread.pin("Fiches des MJ").catch(() => {}); // un seul sujet épinglé par forum : tant pis s'il y en a déjà un
  } else if (thread.archived) await thread.setArchived(false);

  const old = posted.messages, next = [];
  for (const [i, m] of wanted.entries()) {
    const h = hash(m), known = old[i] && (i ? await thread.messages.fetch({ message: old[i].id, force: true }).catch(() => null) : first || { id: thread.id });
    if (!known) next.push({ id: (await thread.send(m)).id, hash: h });
    else { if (old[i].hash !== h) await known.edit(m); next.push({ id: known.id, hash: h }); }
  }
  for (const m of old.slice(wanted.length)) await thread.messages.delete(m.id).catch(() => {});
  if (!thread.locked) await thread.setLocked(true, "Fiches des MJ : lecture seule").catch(e => console.log("[FICHE MJ] sujet non verrouillé :", e.message));
  const renamed = posted.title !== cfg.title;
  posted = { ...posted, title: cfg.title, messages: next };
  await repo.savePosted(guild.id, posted);
  // Discord limite les changements de nom : on n'attend pas
  if (renamed) thread.setName(cfg.title.slice(0, 100)).catch(e => console.log("[FICHE MJ]", e.message));
}

// renvoie "" ou la raison de l'échec
const errors = new Map();
async function update(guild) {
  await refresh(`fichesmj:${guild.id}`, async () => {
    try { await syncPost(guild); errors.delete(guild.id); }
    catch (e) { errors.set(guild.id, e.message); console.log("[FICHE MJ] sujet impossible :", e.message); }
  });
  return errors.get(guild.id) || "";
}

// un JDR, un MJ ou un groupe vient de changer : une seule mise à jour pour plusieurs changements rapprochés
const timers = new Map();
function soon(guild) {
  if (!guild || timers.has(guild.id)) return;
  timers.set(guild.id, setTimeout(async () => {
    timers.delete(guild.id);
    try { if ((await repo.getSettings(guild.id)).posted) await update(guild); } catch (e) { console.log("[FICHE MJ]", e.message); }
  }, 3000).unref());
}

// chaque heure : sujet rouvert s'il a été archivé, noms à jour
async function refreshAll(client) {
  for (const id of await repo.activeGuilds()) { const g = client.guilds.cache.get(id); if (g) await update(g); }
}

// fiche modifiée : sujets des JDR de ce MJ, puis sujet commun (en arrière-plan)
async function cardChanged(guild, userId) {
  const games = (await roster(guild)).get(userId);
  const ids = new Set([...(games?.main || []), ...(games?.co || [])].map(j => j.id));
  if ((await config(guild.id)).jdrButton) for (const j of await getAllJdr(guild.id)) if (ids.has(j.id)) await require("./forum").syncJdrPost(guild, j);
  soon(guild);
}

// forum réservé aux fiches : mêmes accès que sa catégorie, mais personne n'y écrit
async function createForum(guild) {
  const main = guild.channels.cache.get((await getGuildSettings(guild.id)).forumChannelId);
  const parent = main?.parent || null, WRITE = P.SendMessages | P.SendMessagesInThreads | P.CreatePublicThreads | P.CreatePrivateThreads;
  const overwrites = new Map((parent ? [...parent.permissionOverwrites.cache.values()] : []).map(o => [o.id, { id: o.id, type: o.type, allow: o.allow.bitfield & ~WRITE, deny: o.deny.bitfield }]));
  const all = overwrites.get(guild.id) || { id: guild.id, type: 0, allow: 0n, deny: 0n };
  overwrites.set(guild.id, { ...all, deny: all.deny | WRITE });
  const me = guild.members.me;
  overwrites.set(me.id, { id: me.id, type: 1, allow: P.ViewChannel | P.SendMessages | P.SendMessagesInThreads | P.CreatePublicThreads, deny: 0n });
  return guild.channels.create({ name: "nos-mj", type: ChannelType.GuildForum, parent, reason: "Fiches des MJ",
    permissionOverwrites: [...overwrites.values()].map(o => ({ ...o, allow: new PermissionsBitField(o.allow), deny: new PermissionsBitField(o.deny) })) });
}

async function saveSettings(guild, v) {
  const before = await config(guild.id);
  const cfg = { jdrButton: v?.jdrButton === true, forumOn: v?.forumOn === true, forumId: String(v?.forumId || ""), title: String(v?.title || "").trim(), text: String(v?.text || "").trim() };
  if (!cfg.title || cfg.title.length > MAX.title) return { error: `Donne un titre au message (${MAX.title} caractères maximum)` };
  if (cfg.text.length > MAX.intro) return { error: `Texte trop long : ${MAX.intro} caractères maximum` };
  const forum = (await getGuildSettings(guild.id)).forumChannelId;
  if (cfg.jdrButton && !forum) return { error: "Définis d’abord le forum des JDR (Admin › Communauté › Forum des JDR)" };
  if (cfg.forumOn && cfg.forumId === "new") {
    try { cfg.forumId = (await createForum(guild)).id; }
    catch (e) { console.log("[FICHE MJ] forum impossible :", e.message); return { error: "Discord a refusé de créer le forum : le bot a besoin de « Gérer les salons », et le serveur doit être un serveur Communauté" }; }
  } else if (cfg.forumOn && guild.channels.cache.get(cfg.forumId)?.type !== ChannelType.GuildForum) return { error: "Choisis le forum où publier les fiches" };
  else if (!cfg.forumOn) cfg.forumId = guild.channels.cache.has(cfg.forumId) ? cfg.forumId : "";
  await repo.saveData(guild.id, cfg);
  const failed = await update(guild);
  if (cfg.jdrButton !== before.jdrButton) require("./forum").syncAllPosts(guild); // un sujet par JDR : sans faire attendre le panel
  return failed
    ? { error: "Réglages enregistrés, mais Discord a refusé le message : vérifie que le bot peut voir ce forum, y créer des sujets et gérer les fils" }
    : { message: `✅ Réglages enregistrés${cfg.jdrButton !== before.jdrButton ? " : les sujets des JDR se mettent à jour" : ""}` };
}

module.exports = { MAX, roster, visible, config, handle, decorate, update, soon, refreshAll, cardChanged, saveSettings, url };
