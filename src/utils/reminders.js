const { EmbedBuilder } = require("discord.js");
const { getJdr } = require("../database/jdrRepository");
const {
  REMINDER_KINDS,
  findDueSessions,
  claimReminder,
  getSettings
} = require("../database/sessionRepository");
const { resolveAnnounceChannel, fmtDuration } = require("./sessionUtils");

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
  if (desc.length > 500) desc = desc.slice(0, 500) + "…";

  const embed = new EmbedBuilder()
    .setTitle(`⏰ Rappel — session dans ${k.label}`)
    .setColor(k.color)
    .setDescription(`**${session.title}**\n${desc}`)
    .addFields(
      { name: "🎭 JDR", value: jdr.name, inline: true },
      { name: "⏱ Durée estimée", value: fmtDuration(session.durationMin), inline: true },
      { name: "📅 Début", value: `<t:${startUnix}:F>\n(<t:${startUnix}:R>)` }
    )
    .setFooter({ text: `Session #${session.id}` });

  await channel.send({
    content: `<@&${jdr.playersRoleId}>`,
    embeds: [embed],
    allowedMentions: { roles: [jdr.playersRoleId] }
  });
}

async function checkReminders(client) {
  const now = Date.now();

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

module.exports = { checkReminders, sendReminder };
