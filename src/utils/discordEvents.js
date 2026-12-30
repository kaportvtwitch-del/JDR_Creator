// Événement Discord (onglet « Événements » du serveur) lié à un événement du staff, et messages : annonce, rappels 24 h et 1 h avant, annulation.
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
// qui voit ce salon au-delà du rôle choisi : tout le monde, ou les spectateurs
const audience = (guild, channel, spec) => {
  const sees = (id) => { const role = guild.roles.cache.get(id); return !!role && !!channel.permissionsFor(role)?.has(P.ViewChannel); };
  return { everyone: sees(guild.id), spec: spec.some(sees) };
};
const isOpen = (guild, channelId, mention, spec) => { const c = guild.channels.cache.get(channelId), a = c && audience(guild, c, spec); return !!a && (a.everyone || (a.spec && mention !== "spec" && !spec.includes(mention))); };
const channelsOf = (guild, types, spec) => [...guild.channels.cache.values()].filter(c => types.includes(c.type)).sort((a, b) => (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) || a.rawPosition - b.rawPosition)
  .map(c => ({ id: c.id, name: c.name, parent: c.parent?.name || null, ...audience(guild, c, spec) }));
const voices = (guild, spec) => channelsOf(guild, VOICE, spec);
const texts = (guild, spec) => channelsOf(guild, [0, 5], spec);

// salon des messages, et rôles à mentionner (mention : identifiant d'un rôle, « spec » pour les rôles spectateurs, vide pour personne)
async function target(guild, mention = "", chosen = null) {
  const channelId = chosen || (await getGuildSettings(guild.id)).generalChannelId;
  const ids = mention === "spec" ? await getSpecRoles(guild.id) : mention ? [mention] : [];
  const roles = ids.map(id => guild.roles.cache.get(id)).filter(r => r && r.id !== guild.id);
  return { channelId, problem: channelId ? channelProblem(guild, channelId) : "Choisis un salon, ou définis celui des notifications dans Admin › Communauté › Notifications", roles, silent: roles.filter(r => !canPing(guild, r)) };
}
const canPing = (guild, role) => role.mentionable || !!guild.members.me?.permissions.has(P.MentionEveryone);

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

// message dans le salon choisi, sinon celui des notifications ; intro : { title, color }
async function notify(guild, e, { title, color }) {
  const t = await target(guild, e.mention, e.channelId);
  if (t.problem) throw new Error(t.problem);
  const start = Math.floor(e.startTs / 1000), end = Math.floor(e.startTs / 1000 + e.durationMin * 60);
  const embed = new EmbedBuilder().setTitle(e.private ? `🔒 ${title}` : title).setColor(color)
    .setDescription(`**${e.title}**${e.description ? `\n${cut(e.description, 1000)}` : ""}`)
    .addFields({ name: "📅 Début", value: `<t:${start}:F>\n(<t:${start}:R>)` }, { name: "🏁 Fin", value: `<t:${end}:${e.durationMin > 1440 ? "F" : "t"}>`, inline: true });
  if (e.voiceId) embed.addFields({ name: "🔊 Salon vocal", value: `<#${e.voiceId}>`, inline: true });
  if (e.placeText) embed.addFields({ name: "📍 Lieu", value: e.placeText, inline: true });
  await guild.channels.cache.get(t.channelId).send({
    content: [t.roles.map(r => `<@&${r.id}>`).join(" "), e.discordId && link(guild.id, e.discordId)].filter(Boolean).join("\n") || undefined, // le lien affiche la carte « Intéressé·e »
    embeds: [embed], allowedMentions: { roles: t.roles.map(r => r.id) }
  });
}
const announce = (guild, e) => notify(guild, e, { title: "🎪 Nouvel événement", color: 0x57f287 });
const announceCancel = (guild, e) => notify(guild, { ...e, discordId: null }, { title: "❌ Événement annulé", color: 0xed4245 });

// chaque minute
async function checkEventReminders(client) {
  const now = Date.now();
  for (const k of REMINDER_KINDS) {
    for (const e of await repo.dueReminders(k.kind, now + k.offset - GRACE_MS, now + k.offset)) {
      const guild = client.guilds.cache.get(e.guildId);
      if (!guild || !(await repo.claimReminder(e.id, k.kind))) continue; // réservé avant l'envoi : jamais de doublon
      try { await notify(guild, e, { title: `⏰ Rappel : événement dans ${k.label}`, color: k.color }); }
      catch (err) { console.log(`[EVENEMENT] rappel impossible (#${e.id}) :`, err.message); }
    }
  }
}

module.exports = { canManage, voiceProblem, voices, texts, isOpen, target, canPing, sync, announce, announceCancel, checkEventReminders };
