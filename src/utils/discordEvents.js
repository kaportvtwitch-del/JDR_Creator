// Événement Discord (onglet « Événements » du serveur) lié à un événement du staff, et ses rappels 24 h et 1 h avant.
const { EmbedBuilder, PermissionFlagsBits: P, GuildScheduledEventEntityType: Type, GuildScheduledEventPrivacyLevel: Privacy } = require("discord.js");
const repo = require("../database/eventRepository");
const { REMINDER_KINDS } = require("../database/sessionRepository");
const { getGuildSettings } = require("../database/guildSettingsRepository");
const { getSpecRoles } = require("../database/specRepository");
const { channelProblem } = require("./rss");
const { cut } = require("./richText");

const GRACE_MS = 15 * 60 * 1000; // bot arrêté puis relancé : au-delà, un rappel n'est plus envoyé
const VOICE = [2, 13]; // vocal, conférence
const UNKNOWN = 10070, FINISHED = 180000;
const link = (guildId, id) => `https://discord.com/events/${guildId}/${id}`;

function canManage(guild) {
  const me = guild.members.me?.permissions;
  return !!me && (me.has(P.ManageEvents) || me.has(P.CreateEvents));
}
function voiceProblem(guild, id) {
  const channel = guild.channels.cache.get(id);
  if (!channel || !VOICE.includes(channel.type)) return "Salon vocal introuvable : choisis-en un autre";
  const perms = channel.permissionsFor(guild.members.me);
  return perms?.has(P.ViewChannel) && perms.has(P.Connect) ? null : `Le bot doit pouvoir voir le salon vocal « ${channel.name} » et s’y connecter`;
}
const voices = (guild) => [...guild.channels.cache.values()].filter(c => VOICE.includes(c.type)).sort((a, b) => (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) || a.rawPosition - b.rawPosition)
  .map(c => ({ id: c.id, name: c.name, parent: c.parent?.name || null }));

// où partent les rappels, et qui est mentionné
async function target(guild) {
  const [{ generalChannelId }, specs] = await Promise.all([getGuildSettings(guild.id), getSpecRoles(guild.id)]);
  const roles = specs.map(id => guild.roles.cache.get(id)).filter(Boolean);
  const all = !!guild.members.me?.permissions.has(P.MentionEveryone);
  return { channelId: generalChannelId, problem: generalChannelId ? channelProblem(guild, generalChannelId) : "Choisis d’abord le salon des notifications dans Admin, Notifications", roles, silent: roles.filter(r => !all && !r.mentionable) };
}

// crée, modifie ou retire l'événement Discord ; renvoie son identifiant (null : aucun)
async function sync(guild, old, e) {
  const events = guild.scheduledEvents;
  if (!e.discord) {
    if (old?.discordId) await events.delete(old.discordId).catch(err => { if (err.code !== UNKNOWN) throw err; });
    return null;
  }
  const channel = e.voiceId ? guild.channels.cache.get(e.voiceId) : null;
  const place = channel && e.placeText ? `📍 ${e.placeText}\n\n` : "";
  const data = {
    name: e.title, description: cut(place + e.description, 1000), scheduledEndTime: e.startTs + e.durationMin * 60000, privacyLevel: Privacy.GuildOnly,
    entityType: !channel ? Type.External : channel.type === 13 ? Type.StageInstance : Type.Voice, channel: channel ? channel.id : null
  };
  if (!channel) data.entityMetadata = { location: (e.placeText || "Discord").slice(0, 100) };
  if (old?.discordId) {
    try {
      // la date de début d'un événement déjà lancé ne peut plus être envoyée
      await events.edit(old.discordId, { ...data, ...(e.startTs !== old.startTs ? { scheduledStartTime: e.startTs } : {}) });
      return old.discordId;
    } catch (err) {
      if (err.code === FINISHED) return old.discordId;
      if (err.code !== UNKNOWN) throw err;
      if (e.startTs <= Date.now()) return null; // retiré à la main dans Discord, et déjà commencé
    }
  }
  return (await events.create({ ...data, scheduledStartTime: e.startTs })).id;
}

async function remind(guild, e, k) {
  const t = await target(guild);
  if (t.problem) return console.log(`[EVENEMENT] rappel impossible (#${e.id}) : ${t.problem}`);
  const start = Math.floor(e.startTs / 1000);
  const embed = new EmbedBuilder().setTitle(`⏰ Rappel : événement dans ${k.label}`).setColor(k.color)
    .setDescription(`**${e.title}**${e.description ? `\n${cut(e.description, 500)}` : ""}`)
    .addFields({ name: "📅 Début", value: `<t:${start}:F>\n(<t:${start}:R>)` });
  if (e.voiceId) embed.addFields({ name: "🔊 Salon vocal", value: `<#${e.voiceId}>`, inline: true });
  if (e.placeText) embed.addFields({ name: "📍 Lieu", value: e.placeText, inline: true });
  const mention = t.roles.map(r => `<@&${r.id}>`).join(" ");
  await guild.channels.cache.get(t.channelId).send({
    content: [mention, e.discordId && link(guild.id, e.discordId)].filter(Boolean).join("\n") || undefined, // le lien affiche la carte « Intéressé·e »
    embeds: [embed], allowedMentions: { roles: t.roles.map(r => r.id) }
  });
}

// chaque minute
async function checkEventReminders(client) {
  const now = Date.now();
  for (const k of REMINDER_KINDS) {
    for (const e of await repo.dueReminders(k.kind, now + k.offset - GRACE_MS, now + k.offset)) {
      const guild = client.guilds.cache.get(e.guildId);
      if (!guild || !(await repo.claimReminder(e.id, k.kind))) continue; // réservé avant l'envoi : jamais de doublon
      try { await remind(guild, e, k); }
      catch (err) { console.log(`[EVENEMENT] rappel impossible (#${e.id}) :`, err.message); }
    }
  }
}

module.exports = { canManage, voiceProblem, voices, target, sync, link, checkEventReminders };
