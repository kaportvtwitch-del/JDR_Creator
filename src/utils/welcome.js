// Accueil et départs : message (texte ou embed), mention et image à l'arrivée d'un membre ; texte et image à son départ.
// Tout se règle dans Admin › Accueil et départs. Les bots ne sont pas annoncés.
const { EmbedBuilder, PermissionFlagsBits: P, escapeMarkdown } = require("discord.js");
const repo = require("../database/welcomeRepository");
const image = require("./welcomeImage");
const { channelProblem } = require("./rss");

const DEFAULTS = {
  on: false, channelId: "", mention: true, embed: true, title: "👋 Bienvenue sur {serveur} !", color: "#5865f2",
  text: "Bienvenue {membre} ! Pense à valider le règlement pour accéder à l’ensemble du serveur.",
  image: true, line1: "Bienvenue {pseudo} !", line2: "Membre n° {nombre}", position: "center", tint: "#c9bcff", dark: true,
  byeOn: false, byeChannelId: "", bye: "Snif… {membre} vient de quitter le serveur.",
  byeImage: false, byeLine1: "Au revoir {pseudo}", byeLine2: "", byePosition: "center", byeTint: "#c9bcff", byeDark: true
};
const MAX = { text: 2000, bye: 500 };
const MAX_QUEUE = 5; // arrivée massive : au-delà, les messages partent sans image

const POSITIONS = ["left", "center", "right"];
const str = (v, max) => String(v ?? "").trim().slice(0, max);
const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
function clean(guild, raw) {
  const d = { ...DEFAULTS, ...(raw || {}) };
  const channel = (id) => ([0, 5].includes(guild.channels.cache.get(String(id))?.type) ? String(id) : "");
  const place = (v) => (POSITIONS.includes(v) ? v : DEFAULTS.position);
  return {
    on: d.on === true, channelId: channel(d.channelId), mention: d.mention === true, embed: d.embed === true, title: str(d.title, 200), color: hex(d.color, DEFAULTS.color), text: str(d.text, MAX.text),
    image: d.image === true, line1: str(d.line1, 80), line2: str(d.line2, 80), position: place(d.position), tint: hex(d.tint, DEFAULTS.tint), dark: d.dark === true,
    byeOn: d.byeOn === true, byeChannelId: channel(d.byeChannelId), bye: str(d.bye, MAX.bye),
    byeImage: d.byeImage === true, byeLine1: str(d.byeLine1, 80), byeLine2: str(d.byeLine2, 80), byePosition: place(d.byePosition), byeTint: hex(d.byeTint, DEFAULTS.byeTint), byeDark: d.byeDark === true
  };
}
const config = async (guild) => clean(guild, await repo.get(guild.id));

// {membre}, {pseudo}, {serveur}, {nombre} ; plain : sans mise en forme (titre, image)
function fill(text, member, { mention = false, plain = false } = {}) {
  const safe = plain ? (t) => t : escapeMarkdown;
  const name = member.displayName;
  const values = { membre: mention ? `<@${member.id}>` : `${plain ? "" : "**"}@${safe(name)}${plain ? "" : "**"}`, pseudo: safe(name), serveur: safe(member.guild.name), nombre: String(member.guild.memberCount) };
  return text.replace(/\{(membre|pseudo|serveur|nombre)\}/g, (_, k) => values[k]);
}

async function render(member, cfg, kind = "hi") {
  if (!image.available()) return null;
  const o = kind === "bye" ? { lines: [cfg.byeLine1, cfg.byeLine2], position: cfg.byePosition, color: cfg.byeTint, dark: cfg.byeDark } : { lines: [cfg.line1, cfg.line2], position: cfg.position, color: cfg.tint, dark: cfg.dark };
  // pseudo fait seulement d'émojis ou d'idéogrammes : le nom d'utilisateur, toujours lisible, le remplace
  const shown = image.printable(member.displayName) ? member.displayName : member.user.username;
  const who = { id: member.id, guild: member.guild, displayName: shown };
  const avatar = await fetch(member.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 }), { signal: AbortSignal.timeout(8000) })
    .then(async r => (r.ok ? Buffer.from(await r.arrayBuffer()) : null)).catch(() => null);
  return image.draw({ ...o, background: await repo.getBackground(member.guild.id, kind), avatar, name: shown, lines: o.lines.map(l => fill(l, who, { plain: true })) });
}

async function welcomeMessage(member, cfg, withImage = true) {
  let file = null;
  if (cfg.image && withImage) file = await render(member, cfg).catch(e => { console.log("[ACCUEIL] image :", e.message); return null; });
  const text = fill(cfg.text, member, { mention: true });
  const payload = { content: "", embeds: [], files: file ? [{ attachment: file, name: "bienvenue.jpg" }] : [], allowedMentions: { users: cfg.mention ? [member.id] : [] } };
  if (cfg.embed) {
    // Discord ne notifie pas une mention placée dans un embed : elle est mise au-dessus
    if (cfg.mention) payload.content = `<@${member.id}>`;
    const embed = new EmbedBuilder().setColor(parseInt(cfg.color.slice(1), 16));
    if (cfg.title) embed.setTitle(fill(cfg.title, member, { plain: true }).slice(0, 256));
    if (text) embed.setDescription(text);
    if (file) embed.setImage("attachment://bienvenue.jpg");
    if (cfg.title || text || file) payload.embeds = [embed];
  } else payload.content = (cfg.mention && !text.includes(`<@${member.id}>`) ? `<@${member.id}> ${text}` : text).trim().slice(0, 2000);
  return payload.content || payload.embeds.length || payload.files.length ? payload : null;
}
// une mention devient illisible après le départ : le pseudo est écrit en toutes lettres
async function byeMessage(member, cfg, withImage = true) {
  const file = cfg.byeImage && withImage ? await render(member, cfg, "bye").catch(e => { console.log("[ACCUEIL] image :", e.message); return null; }) : null;
  const content = fill(cfg.bye, member).slice(0, 2000);
  return content || file ? { content, files: file ? [{ attachment: file, name: "depart.jpg" }] : [], allowedMentions: { parse: [] } } : null;
}

function problem(guild, cfg, kind) {
  const place = (id, withImage) => { // droits du bot dans le salon
    const channel = guild.channels.cache.get(id);
    return channelProblem(guild, id) || (withImage && !channel.permissionsFor(guild.members.me).has(P.AttachFiles) ? `Il manque au bot dans #${channel.name} : Joindre des fichiers` : null);
  };
  if (kind === "bye") return !cfg.byeChannelId ? "Choisis le salon du message de départ" : !cfg.bye && !cfg.byeImage ? "Le message de départ est vide : écris un texte ou active l’image" : place(cfg.byeChannelId, cfg.byeImage);
  if (!cfg.channelId) return "Choisis le salon du message de bienvenue";
  if (!cfg.text && !cfg.image && !(cfg.embed && cfg.title)) return "Le message de bienvenue est vide : écris un texte ou active l’image";
  return place(cfg.channelId, cfg.image);
}

async function save(guild, raw) {
  const cfg = clean(guild, raw);
  const error = (cfg.on && problem(guild, cfg, "hi")) || (cfg.byeOn && problem(guild, cfg, "bye"));
  if (error) return { error };
  await repo.save(guild.id, cfg);
  return { message: "✅ Réglages enregistrés" };
}
// envoie un essai avec les réglages affichés, même non enregistrés
async function test(guild, member, raw, kind) {
  const cfg = clean(guild, raw), error = problem(guild, cfg, kind);
  if (error) return { error };
  const channel = guild.channels.cache.get(kind === "bye" ? cfg.byeChannelId : cfg.channelId);
  const payload = kind === "bye" ? await byeMessage(member, cfg) : await welcomeMessage(member, cfg);
  if (!payload) return { error: "Le message serait vide : l’image n’a pas pu être créée" };
  await channel.send(payload);
  return { message: `✅ Essai envoyé dans #${channel.name}` };
}

// ---------- arrivées et départs ----------
const queues = new Map(); // un envoi à la fois par serveur : l'ordre est gardé
function queue(guildId, run) {
  const q = queues.get(guildId) || { size: 0, last: Promise.resolve() };
  queues.set(guildId, q);
  const crowded = ++q.size > MAX_QUEUE;
  q.last = q.last.then(() => run(crowded)).catch(e => console.log("[ACCUEIL]", e.message)).finally(() => { if (!--q.size) queues.delete(guildId); });
  return q.last;
}
const joined = (member) => member.user.bot ? null : queue(member.guild.id, async (crowded) => {
  const cfg = await config(member.guild);
  if (!cfg.on || problem(member.guild, cfg, "hi")) return;
  const payload = await welcomeMessage(member, cfg, !crowded);
  if (payload) await member.guild.channels.cache.get(cfg.channelId).send(payload);
});
const left = (member) => !member.user || member.user.bot || member.id === member.client.user.id ? null : queue(member.guild.id, async (crowded) => {
  const cfg = await config(member.guild);
  if (!cfg.byeOn || problem(member.guild, cfg, "bye")) return;
  const payload = await byeMessage(member, cfg, !crowded);
  if (payload) await member.guild.channels.cache.get(cfg.byeChannelId).send(payload);
});

module.exports = { MAX, config, clean, render, save, test, joined, left, start: (client) => { client.on("guildMemberAdd", joined); client.on("guildMemberRemove", left); } };
