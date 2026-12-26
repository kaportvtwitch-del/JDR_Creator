const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require("discord.js");
const db = require("../database/mysql");
const { getJdr } = require("../database/jdrRepository");
const { getSession } = require("../database/sessionRepository");
const { listGroups } = require("../database/groupRepository");

const CHOICES = [["oui", "✅", "Présent", ButtonStyle.Success], ["non", "❌", "Absent", ButtonStyle.Danger], ["peutetre", "❔", "Peut-être", ButtonStyle.Secondary]];

let ready = null; // tables créées au premier accès
function ensure() {
  if (!ready) ready = (async () => {
    await db.query("CREATE TABLE IF NOT EXISTS jdr_presence (sessionId INT, userId VARCHAR(32), status VARCHAR(10), PRIMARY KEY (sessionId, userId))");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_presence_off (sessionId INT PRIMARY KEY)");
  })().catch(err => { ready = null; throw err; });
  return ready;
}
async function sql(q, p) { await ensure(); const [r] = await db.execute(q, p); return r; }

const disable = id => sql("INSERT IGNORE INTO jdr_presence_off (sessionId) VALUES (?)", [id]);
const isOff = async id => (await sql("SELECT 1 FROM jdr_presence_off WHERE sessionId = ?", [id])).length > 0;

async function fields(id) {
  const rows = await sql("SELECT userId, status FROM jdr_presence WHERE sessionId = ?", [id]);
  return CHOICES.map(([key, icon, label]) => {
    const ids = rows.filter(r => r.status === key).map(r => `<@${r.userId}>`);
    const more = ids.length > 35 ? `\n+${ids.length - 35}` : "";
    return { name: `${icon} ${label} (${ids.length})`, value: ids.slice(0, 35).join("\n") + more || "—", inline: true };
  });
}

const buttons = id => new ActionRowBuilder().addComponents(CHOICES.map(([key, icon, label, style]) =>
  new ButtonBuilder().setCustomId(`presence:${id}:${key}`).setEmoji(icon).setLabel(label).setStyle(style)));

// ajoute la liste et les boutons à une annonce (sauf si désactivé)
async function decorate(embed, sessionId) {
  try {
    if (await isOff(sessionId)) return [];
    embed.addFields(await fields(sessionId));
    return [buttons(sessionId)];
  } catch (err) {
    console.log("[PRESENCE]", err.message);
    return [];
  }
}

async function handle(interaction) {
  try {
    await interaction.deferReply({ ephemeral: true });
    const [, rawId, status] = interaction.customId.split(":");
    const session = await getSession(interaction.guild.id, Number(rawId));
    if (!session || session.startTs + session.durationMin * 60000 < Date.now()) return interaction.editReply("❌ Session annulée ou terminée");

    const jdr = await getJdr(interaction.guild.id, session.jdrId);
    if (!jdr) return interaction.editReply("❌ JDR introuvable");
    const allowed = session.groupId
      ? (await listGroups(jdr.id)).some(g => g.id === session.groupId && g.members.includes(interaction.user.id))
      : interaction.member.roles.cache.has(jdr.playersRoleId);
    if (!allowed) return interaction.editReply("⛔ Réservé aux joueurs de cette session");

    await sql("INSERT INTO jdr_presence (sessionId, userId, status) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE status = VALUES(status)", [session.id, interaction.user.id, status]);

    const embed = EmbedBuilder.from(interaction.message.embeds[0]);
    embed.setFields((embed.data.fields || []).filter(f => !CHOICES.some(c => f.name.startsWith(c[1]))));
    embed.addFields(await fields(session.id));
    await interaction.message.edit({ embeds: [embed] });
    return interaction.editReply("✔ Réponse enregistrée");
  } catch (err) {
    console.log("[PRESENCE]", err);
    return interaction.editReply("❌ Réponse non enregistrée, réessaie").catch(() => {});
  }
}

// nouvelle date : les anciennes réponses ne valent plus
const resetIfMoved = (guildId, id, startTs) => sql(
  "DELETE p FROM jdr_presence p JOIN jdr_sessions s ON s.id = p.sessionId WHERE s.guildId = ? AND s.id = ? AND s.startTs <> ?", [guildId, id, startTs]);

module.exports = { decorate, handle, disable, resetIfMoved };
