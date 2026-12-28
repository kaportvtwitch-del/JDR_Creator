// Message à boutons pour prendre / retirer des rôles (un par serveur)
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits: P } = require("discord.js");
const db = require("../database/mysql");
const { getGuildSettings } = require("../database/guildSettingsRepository");
const { getRole } = require("./recrutement");
const { getAccessRoleIds } = require("./accessRoles");
const { getCmRoles } = require("../database/sessionRepository");
const { record } = require("./logs");
const { getAllJdr } = require("../database/jdrRepository");

let ready = null;
const ensure = () => ready || (ready = db.query("CREATE TABLE IF NOT EXISTS jdr_rolemsg (guildId VARCHAR(32) PRIMARY KEY, data TEXT) DEFAULT CHARSET=utf8mb4")
  .catch(e => { ready = null; throw e; }));
async function load(guildId) {
  await ensure();
  const [r] = await db.execute("SELECT data FROM jdr_rolemsg WHERE guildId = ?", [guildId]);
  return r.length ? JSON.parse(r[0].data) : null;
}

// jamais de rôle à pouvoirs : n'importe quel membre peut cliquer
const DANGER = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageMessages, P.ManageWebhooks, P.KickMembers,
  P.BanMembers, P.ModerateMembers, P.MentionEveryone, P.ManageNicknames, P.ViewAuditLog, P.ManageThreads, P.MoveMembers, P.MuteMembers,
  P.DeafenMembers, P.ManageEvents, P.ManageGuildExpressions, P.ViewGuildInsights].filter(Boolean);
const safe = role => !!role && role.id !== role.guild.id && !role.managed && role.editable && !DANGER.some(p => role.permissions.has(p, false));

// rôles sans pouvoir sur Discord mais qui donnent des droits dans le bot (gestionnaires, staff, modos, CM, MJ d'un JDR)
async function reservedRoles(guild) {
  const [access, cm, jdrs] = await Promise.all([getAccessRoleIds(guild), getCmRoles(guild.id), getAllJdr(guild.id)]);
  return new Set([...access, ...cm, ...jdrs.map(j => j.mjRoleId)]);
}
// filtre à utiliser partout où un membre peut se donner un rôle
async function safeFor(guild) {
  const reserved = await reservedRoles(guild);
  return role => safe(role) && !reserved.has(role.id);
}

async function notifRoles(guild) {
  const s = await getGuildSettings(guild.id);
  return { live: s.twitchRoleId || null, session: s.sessionRoleId || null, recrut: await getRole(guild.id), social: s.socialRoleId || null };
}

async function state(guild) {
  const ok = await safeFor(guild);
  return {
    saved: await load(guild.id), notifs: await notifRoles(guild),
    roles: [...guild.roles.cache.values()].filter(ok).sort((a, b) => b.position - a.position).map(r => ({ id: r.id, name: r.name })),
    channels: [...guild.channels.cache.values()].filter(c => c.type === 0 || c.type === 5).sort((a, b) => a.rawPosition - b.rawPosition).map(c => ({ id: c.id, name: c.name }))
  };
}

async function fetchMessage(guild, saved) {
  const channel = saved && guild.channels.cache.get(saved.channelId);
  return channel ? channel.messages.fetch(saved.messageId).catch(() => null) : null;
}

async function remove(guild) {
  const saved = await load(guild.id);
  const message = await fetchMessage(guild, saved);
  if (message) await message.delete();
  await db.execute("DELETE FROM jdr_rolemsg WHERE guildId = ?", [guild.id]);
  return "✅ Message supprimé";
}

// action : "send" (nouveau message) ou "edit" (modifie celui en place)
async function publish(guild, action, body) {
  const content = String(body.content || "").trim();
  const channel = guild.channels.cache.get(String(body.channelId));
  if (!content || content.length > 2000) return "❌ Rédige un message (2000 caractères maximum)";
  if (!channel || (channel.type !== 0 && channel.type !== 5)) return "❌ Choisis un salon textuel";

  const notifs = await notifRoles(guild);
  const ok = await safeFor(guild);
  const picks = ["live", "session", "recrut", "social"].filter(k => body[k]);
  const extra = (Array.isArray(body.extra) ? body.extra : []).map(String);
  const ids = [...new Set([...picks.map(k => notifs[k]), ...extra])].filter(id => ok(guild.roles.cache.get(id)));
  if (!ids.length || ids.length > 25) return "❌ Choisis de 1 à 25 rôles attribuables par le bot";

  const components = [];
  for (let i = 0; i < ids.length; i += 5) {
    components.push(new ActionRowBuilder().addComponents(ids.slice(i, i + 5).map(id =>
      new ButtonBuilder().setCustomId(`rolebtn:${id}`).setLabel(guild.roles.cache.get(id).name.slice(0, 80)).setStyle(ButtonStyle.Secondary))));
  }
  const payload = { content, components, allowedMentions: { parse: [] } };
  const old = await fetchMessage(guild, await load(guild.id));
  let message;
  try {
    message = action === "edit" && old && old.channelId === channel.id ? await old.edit(payload) : await channel.send(payload);
  } catch (e) {
    console.log("[ROLES]", e.message);
    return "❌ Envoi impossible : vérifie les droits du bot dans ce salon";
  }
  if (old && old.id !== message.id) await old.delete().catch(() => {});
  const data = { channelId: channel.id, messageId: message.id, content, ids, extra, live: !!body.live, session: !!body.session, recrut: !!body.recrut, social: !!body.social };
  await db.execute("REPLACE INTO jdr_rolemsg (guildId, data) VALUES (?, ?)", [guild.id, JSON.stringify(data)]);
  return action === "edit" ? "✅ Message mis à jour" : "✅ Message envoyé";
}

const logRole = (interaction, role, removed) => record(interaction.guild, "boutons", {
  title: removed ? "Rôle retiré" : "Rôle pris", text: `${removed ? "➖" : "➕"} <@&${role.id}>`, userId: interaction.user.id });

async function handle(interaction) {
  try {
    await interaction.deferReply({ ephemeral: true });
    const id = interaction.customId.split(":")[1];
    const saved = await load(interaction.guild.id);
    const role = interaction.guild.roles.cache.get(id);
    if (saved?.messageId !== interaction.message.id || !saved.ids.includes(id) || !(await safeFor(interaction.guild))(role)) return interaction.editReply("❌ Ce rôle n’est plus disponible");
    const has = interaction.member.roles.cache.has(id);
    if (has && await require("./messages").isOnce(interaction.guild.id, id)) return interaction.editReply(`🔒 Le rôle **${role.name}** ne peut pas être retiré`);
    await interaction.member.roles[has ? "remove" : "add"](role);
    logRole(interaction, role, has);
    return interaction.editReply(has ? `➖ Rôle **${role.name}** retiré` : `➕ Rôle **${role.name}** ajouté`);
  } catch (e) {
    console.log("[ROLES]", e);
    return interaction.editReply("❌ Impossible de changer ce rôle").catch(() => {});
  }
}

module.exports = { DANGER, reservedRoles, logRole, safeFor, state, publish, remove, handle };
