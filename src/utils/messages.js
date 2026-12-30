// Messages du bot composés dans le panel : mise en forme, embed, boutons rôle / lien, sauvegarde et mise à jour
const { ActionRowBuilder: Row, ButtonBuilder: Btn, ButtonStyle: S, EmbedBuilder, PermissionFlagsBits: P } = require("discord.js");
const db = require("../database/mysql");
const { safeFor, logRole } = require("./safeRoles");
const { toMarkdown, fromMarkdown } = require("./richText");

// l'ancien « Message des rôles » des notifications devient un message comme les autres : il reste en place sur Discord
async function importOld() {
  let old;
  try { [old] = await db.query("SELECT guildId, data FROM jdr_rolemsg"); } catch (e) { if (e.errno === 1146) return; throw e; } // table absente : déjà fait
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    for (const { guildId, data } of old) {
      const d = JSON.parse(data);
      await conn.execute("INSERT INTO jdr_messages (guildId, name, data, channelId, messageId) VALUES (?, ?, ?, ?, ?)", [guildId, "Rôles de notification",
        JSON.stringify({ runs: fromMarkdown(d.content || ""), embed: false, title: "", color: "#5865f2", links: [], roles: d.ids || [], roleLabels: {}, once: [] }), d.channelId, d.messageId]);
      await conn.execute("DELETE FROM jdr_rolemsg WHERE guildId = ?", [guildId]);
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  await db.query("DROP TABLE jdr_rolemsg");
  if (old.length) console.log(`[MESSAGE] ${old.length} message(s) des rôles repris dans Messages du bot`);
}

let ready = null;
const ensure = () => ready || (ready = db.query("CREATE TABLE IF NOT EXISTS jdr_messages (id INT AUTO_INCREMENT PRIMARY KEY, guildId VARCHAR(32), name VARCHAR(80), data MEDIUMTEXT, channelId VARCHAR(32), messageId VARCHAR(32)) DEFAULT CHARSET=utf8mb4")
  .then(importOld)
  .catch(e => { ready = null; throw e; }));
async function sql(q, p) { await ensure(); const [r] = await db.execute(q, p); return r; }

const get = async (guildId, id) => (await sql("SELECT * FROM jdr_messages WHERE guildId = ? AND id = ?", [guildId, id]))[0];
const list = async guildId => (await sql("SELECT * FROM jdr_messages WHERE guildId = ? ORDER BY name", [guildId]))
  .map(m => ({ id: m.id, name: m.name, channelId: m.channelId, published: !!m.messageId, data: JSON.parse(m.data) }));

// ne garde que ce qui est attendu, quelle que soit la requête reçue
function clean(d = {}) {
  const roles = [...new Set((Array.isArray(d.roles) ? d.roles : []).map(String))].slice(0, 20);
  return {
    runs: (Array.isArray(d.runs) ? d.runs : []).slice(0, 2000).map(r => ({ t: String(r?.t || ""), ...Object.fromEntries(["b", "i", "u", "s", "p", "c"].filter(k => r?.[k]).map(k => [k, 1])) })),
    embed: !!d.embed, title: String(d.title || "").slice(0, 256),
    color: /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : "#5865f2",
    links: (Array.isArray(d.links) ? d.links : []).slice(0, 5).map(l => ({ label: String(l?.label || "").trim().slice(0, 80), url: String(l?.url || "").trim().slice(0, 512) })),
    roles,
    roleLabels: Object.fromEntries(roles.map(id => [id, String(d.roleLabels?.[id] || "").trim().slice(0, 80)])),
    once: roles.filter(id => Array.isArray(d.once) && d.once.includes(id)) // « rôle unique » : donné, jamais retiré par le membre
  };
}

async function build(guild, id, d) {
  const text = toMarkdown(d.runs).trim();
  const max = d.embed ? 4096 : 2000;
  if (!text) return { error: "Le message est vide" };
  if (text.length > max) return { error: `Message trop long (${text.length} / ${max}${d.embed ? "" : ", active l’embed pour aller jusqu’à 4096"})` };
  if (d.links.some(l => !l.label || !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(l.url))) return { error: "Chaque bouton lien demande un texte et une adresse en https://" };
  const roles = d.roles.map(r => guild.roles.cache.get(r));
  const ok = roles.length ? await safeFor(guild) : null;
  if (roles.some(r => !ok(r))) return { error: "Un des rôles choisis n’est plus attribuable par le bot" };

  const buttons = [
    roles.map(r => new Btn().setCustomId(`msgrole:${id}:${r.id}`).setLabel(d.roleLabels?.[r.id] || r.name.slice(0, 80)).setStyle(S.Secondary)),
    d.links.map(l => new Btn().setURL(l.url).setLabel(l.label).setStyle(S.Link))
  ];
  const components = [];
  for (const group of buttons) for (let i = 0; i < group.length; i += 5) components.push(new Row().addComponents(group.slice(i, i + 5)));
  const payload = { components, allowedMentions: { parse: ["users", "roles"] } };
  if (d.embed) {
    const embed = new EmbedBuilder().setDescription(text).setColor(parseInt(d.color.slice(1), 16));
    if (d.title.trim()) embed.setTitle(d.title.trim());
    Object.assign(payload, { content: "", embeds: [embed] });
  } else Object.assign(payload, { content: text, embeds: [] });
  return { payload };
}

// null = le message n’existe plus ; toute autre erreur remonte (pour ne jamais publier en double)
async function published(guild, row) {
  if (!row?.messageId) return null;
  try {
    const channel = await guild.channels.fetch(row.channelId);
    return await channel.messages.fetch(row.messageId);
  } catch (e) {
    if (e.code === 10003 || e.code === 10008) return null;
    throw e;
  }
}

async function save(guild, body) {
  const name = String(body.name || "").trim().slice(0, 80);
  if (!name) return { message: "❌ Donne un nom au message pour l’enregistrer" };
  const data = JSON.stringify(clean(body.data));
  const id = Number(body.id) || 0;
  if (id) {
    if (!(await get(guild.id, id))) return { message: "❌ Message introuvable" };
    await sql("UPDATE jdr_messages SET name = ?, data = ? WHERE guildId = ? AND id = ?", [name, data, guild.id, id]);
    return { id, message: "✅ Message enregistré" };
  }
  if ((await list(guild.id)).length >= 50) return { message: "❌ 50 messages enregistrés maximum" };
  const r = await sql("INSERT INTO jdr_messages (guildId, name, data) VALUES (?, ?, ?)", [guild.id, name, data]);
  return { id: r.insertId, message: "✅ Message enregistré" };
}

// enregistre, puis publie ou met à jour le message déjà publié
async function send(guild, body) {
  const saved = await save(guild, body);
  if (!saved.id) return saved;
  const fail = message => ({ id: saved.id, message: `❌ ${message}` });
  const row = await get(guild.id, saved.id);
  const { payload, error } = await build(guild, saved.id, JSON.parse(row.data));
  if (error) return fail(error);
  try {
    const old = await published(guild, row);
    if (old) {
      if (body.channelId && body.channelId !== row.channelId) return fail("Déjà publié dans un autre salon : « Retirer de Discord » avant de changer de salon");
      await old.edit(payload);
      return { id: saved.id, where: `<#${row.channelId}>\n${old.url}`, message: "✅ Message mis à jour sur Discord" };
    }
    const channel = guild.channels.cache.get(String(body.channelId));
    if (!channel || (channel.type !== 0 && channel.type !== 5)) return fail("Choisis un salon");
    const perms = channel.permissionsFor(guild.members.me);
    if (!perms?.has(P.ViewChannel) || !perms.has(P.SendMessages)) return fail("Le bot ne peut pas écrire dans ce salon");
    const sent = await channel.send(payload);
    await sql("UPDATE jdr_messages SET channelId = ?, messageId = ? WHERE id = ?", [channel.id, sent.id, saved.id]);
    return { id: saved.id, where: `<#${channel.id}>\n${sent.url}`, message: "✅ Message envoyé" };
  } catch (e) {
    console.log("[MESSAGE]", e.message);
    return fail("Discord a refusé le message : vérifie les droits du bot et les liens");
  }
}

// retire de Discord ; erase supprime aussi la sauvegarde
async function remove(guild, id, erase) {
  const row = await get(guild.id, Number(id) || 0);
  if (!row) return { message: "❌ Message introuvable" };
  try {
    const old = await published(guild, row);
    if (old) await old.delete();
  } catch (e) {
    console.log("[MESSAGE]", e.message);
    return { id: row.id, message: "❌ Impossible de retirer le message de Discord" };
  }
  if (erase) await sql("DELETE FROM jdr_messages WHERE id = ?", [row.id]);
  else await sql("UPDATE jdr_messages SET channelId = NULL, messageId = NULL WHERE id = ?", [row.id]);
  return { id: erase ? null : row.id, name: row.name, where: row.messageId ? `<#${row.channelId}>` : "", done: erase ? "supprimé" : "retiré de Discord", message: erase ? "✅ Message supprimé" : "✅ Retiré de Discord (la sauvegarde reste)" };
}

// rôle réglé en « rôle unique » dans un message publié : aucun bouton du serveur ne permet au membre de le retirer
const isOnce = async (guildId, roleId) => (await list(guildId)).some(m => m.published && m.data.once?.includes(roleId));

async function handle(interaction) {
  try {
    await interaction.deferReply({ ephemeral: true });
    // « rolebtn:rôle » : boutons de l'ancien message des rôles, tant qu'il n'a pas été mis à jour
    const [kind, ...ids] = interaction.customId.split(":");
    const roleId = ids.at(-1);
    const row = kind === "rolebtn" ? (await sql("SELECT * FROM jdr_messages WHERE guildId = ? AND messageId = ?", [interaction.guild.id, interaction.message.id]))[0] : await get(interaction.guild.id, Number(ids[0]));
    const role = interaction.guild.roles.cache.get(roleId);
    if (row?.messageId !== interaction.message.id || !JSON.parse(row.data).roles.includes(roleId) || !(await safeFor(interaction.guild))(role)) return interaction.editReply("❌ Ce rôle n’est plus disponible");
    const has = interaction.member.roles.cache.has(roleId);
    if (has && await isOnce(interaction.guild.id, roleId)) return interaction.editReply(`✅ Tu as déjà le rôle **${role.name}**`);
    await interaction.member.roles[has ? "remove" : "add"](role);
    logRole(interaction, role, has);
    return interaction.editReply(has ? `➖ Rôle **${role.name}** retiré` : `➕ Rôle **${role.name}** ajouté`);
  } catch (e) {
    console.log("[MESSAGE]", e);
    return interaction.editReply("❌ Impossible de changer ce rôle").catch(() => {});
  }
}

module.exports = { isOnce, list, save, send, remove, handle };
