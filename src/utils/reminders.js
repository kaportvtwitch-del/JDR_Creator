const { sessionName } = require("./sessionNumber");
const { cut } = require("./richText");
const { EmbedBuilder } = require("discord.js");
const { getJdr } = require("../database/jdrRepository");
const {
  REMINDER_KINDS,
  findDueSessions,
  claimReminder,
  getSettings
} = require("../database/sessionRepository");
const { resolveAnnounceChannel, fmtDuration } = require("./sessionUtils");
const { findStartedSessions, findEndedSessions } = require("../database/jdrExtraRepository");
const { getGuildSettings } = require("../database/guildSettingsRepository");
const { mentionFor, groupField } = require("./groups");
const { sessionMjId } = require("./jdrRights");

// Tolérance : un rappel n'est envoyé que s'il est en retard de moins de 15 min
// (bot arrêté puis relancé) — au-delà il n'aurait plus de sens.
const GRACE_MS = 15 * 60 * 1000;

async function sendReminder(client, session, k) {
  const guild = client.guilds.cache.get(session.guildId);
  if (!guild) return;

  const jdr = await getJdr(session.guildId, session.jdrId);
  if (!jdr) return;

  const settings = await getSettings(jdr.id);
  if (settings && Number(settings.reminderEnabled) === 0) return;

  const channel = await resolveAnnounceChannel(guild, jdr);
  if (!channel) {
    console.log(`[REMINDER] salon annonces introuvable pour ${jdr.name}`);
    return;
  }

  const startUnix = Math.floor(session.startTs / 1000);
  let desc = session.description || "";
  desc = cut(desc, 500);

  const embed = new EmbedBuilder()
    .setTitle(`⏰ Rappel — session dans ${k.label}`)
    .setColor(k.color)
    .setDescription(`**${sessionName(session)}**\n${desc}`)
    .addFields(
      { name: "🎭 JDR", value: jdr.name, inline: true },
      { name: "🎙️ MJ", value: `<@${await sessionMjId(jdr, session.createdBy)}>`, inline: true },
      { name: "⏱ Durée estimée", value: fmtDuration(session.durationMin), inline: true },
      { name: "📅 Début", value: `<t:${startUnix}:F>\n(<t:${startUnix}:R>)` }
    )
    .setFooter({ text: `Référence #${session.id}` });

  const gField = await groupField(session);
  if (gField) embed.spliceFields(1, 0, gField);

  if (k.offset === 24 * 3600000) await require("./journal").addRecap(embed, session).catch(e => console.log("[JOURNAL]", e.message));

  // groupe : mention directe des joueurs du groupe ; sinon le rôle de tout le JDR
  const mention = await mentionFor(session, jdr, guild);
  await channel.send({ ...mention, embeds: [embed] });
}

// session terminée : « sessions déjà jouées » mis à jour sur la fiche du JDR (une seule fois par session)
async function countEnded(client, now) {
  const jdrs = new Map();
  for (const s of await findEndedSessions(now, 24 * 3600000)) {
    if (client.guilds.cache.has(s.guildId) && await claimReminder(s.id, "end")) jdrs.set(s.jdrId, s.guildId);
  }
  for (const [jdrId, guildId] of jdrs) {
    const jdr = await getJdr(guildId, jdrId);
    if (jdr) await require("./forum").syncJdrPost(client.guilds.cache.get(guildId), jdr);
  }
}

async function checkReminders(client) {
  await require("./journal").checkEnded(client).catch(e => console.log("[JOURNAL]", e.message));

  const now = Date.now();
  await countEnded(client, now).catch(e => console.log("[SESSION] fiche non mise à jour :", e.message));

  for (const k of REMINDER_KINDS) {
    const due = await findDueSessions(k.kind, now + k.offset - GRACE_MS, now + k.offset);

    for (const session of due) {
      // on "réserve" l'envoi avant d'envoyer : jamais de doublon
      if (!(await claimReminder(session.id, k.kind))) continue;

      try {
        await sendReminder(client, session, k);
      } catch (err) {
        console.log(`[REMINDER] envoi impossible (session #${session.id}) :`, err.message);
      }
    }
  }
}

// ==================================================
// « Session en cours ! » dans le salon d'annonces général
// (indépendant des rappels par JDR, même si le MJ les a désactivés)
// ==================================================
async function sendStartAnnouncement(client, session, channelId, roleId = null) {
  const guild = client.guilds.cache.get(session.guildId);
  if (!guild) return;

  const jdr = await getJdr(session.guildId, session.jdrId);
  if (!jdr) return;

  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) return;

  let desc = session.description || "";
  desc = cut(desc, 1500);

  const embed = new EmbedBuilder()
    .setTitle("🎲 Session en cours !")
    .setColor(0x57f287)
    .setDescription(`**${jdr.name}** — ${sessionName(session)}\n\n${desc}`)
    .addFields(
      { name: "🎙️ MJ", value: `<@${await sessionMjId(jdr, session.createdBy)}>`, inline: true },
      { name: "⏱ Durée estimée", value: fmtDuration(session.durationMin), inline: true }
    )
    .setFooter({ text: `Référence #${session.id}` });

  const gField = await groupField(session);
  if (gField) embed.addFields(gField);

  // mention du rôle configuré (/jdr_notification_session) ; ignorée si le rôle n'existe plus
  const role = roleId ? guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null)) : null;

  await channel.send({
    content: role ? `<@&${role.id}>` : undefined,
    embeds: [embed],
    allowedMentions: role ? { roles: [role.id] } : { parse: [] }
  });
}

async function checkSessionStarts(client) {
  const started = await findStartedSessions(Date.now(), GRACE_MS);
  const cache = new Map();

  for (const session of started) {
    if (!cache.has(session.guildId)) cache.set(session.guildId, await getGuildSettings(session.guildId));
    const { generalChannelId: channelId, sessionRoleId } = cache.get(session.guildId);

    // pas de salon général défini : rien à annoncer, on ne « consomme » pas l'annonce
    if (!channelId) continue;
    if (!(await claimReminder(session.id, "start"))) continue;

    try {
      await sendStartAnnouncement(client, session, channelId, sessionRoleId);
    } catch (err) {
      console.log(`[SESSION] annonce de début impossible (#${session.id}) :`, err.message);
    }
  }
}

module.exports = { checkReminders, sendReminder, checkSessionStarts };
