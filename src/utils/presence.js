const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require("discord.js");
const db = require("../database/mysql");
const { refresh } = require("./refresh");
const { getJdr } = require("../database/jdrRepository");
const { getSession } = require("../database/sessionRepository");
const { listGroups } = require("../database/groupRepository");

const CHOICES = [["oui", "✅", "Présent", ButtonStyle.Success], ["non", "❌", "Absent", ButtonStyle.Danger], ["peutetre", "❔", "Peut-être", ButtonStyle.Secondary]];

let ready = null; // tables créées au premier accès
function ensure() {
  if (!ready) ready = (async () => {
    await db.query("CREATE TABLE IF NOT EXISTS jdr_presence (sessionId INT, userId VARCHAR(32), status VARCHAR(10), PRIMARY KEY (sessionId, userId))");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_presence_off (sessionId INT PRIMARY KEY)");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_presence_msg (sessionId INT, channelId VARCHAR(32), messageId VARCHAR(32), PRIMARY KEY (sessionId, messageId))");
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

// annonces à tenir à jour quand une réponse arrive (Discord ou panel web)
const track = (id, message) => sql("INSERT IGNORE INTO jdr_presence_msg (sessionId, channelId, messageId) VALUES (?, ?, ?)", [id, message.channelId, message.id]);

// annonces publiées avant ce suivi : cherchées une fois dans les derniers messages du salon d'annonces
const searched = new Set();
async function findOld(guild, id) {
  if (searched.has(id)) return;
  searched.add(id);
  const session = await getSession(guild.id, id);
  const jdr = session && await getJdr(guild.id, session.jdrId);
  const channel = jdr && await require("./sessionUtils").resolveAnnounceChannel(guild, jdr);
  const messages = channel && await channel.messages.fetch({ limit: 100 }).catch(() => null);
  for (const m of messages?.values() || []) {
    if (m.components?.some(r => r.components?.some(c => c.customId?.startsWith(`presence:${id}:`)))) await track(id, m);
  }
}

const refreshMessages = (guild, id) => refresh(`presence:${id}`, async () => {
  if (!(await sql("SELECT 1 FROM jdr_presence_msg WHERE sessionId = ? LIMIT 1", [id])).length) await findOld(guild, id);
  for (const m of await sql("SELECT channelId, messageId FROM jdr_presence_msg WHERE sessionId = ?", [id])) {
    try {
      const channel = guild.channels.cache.get(m.channelId) || await guild.client.channels.fetch(m.channelId);
      const message = await channel.messages.fetch(m.messageId);
      const embed = EmbedBuilder.from(message.embeds[0]);
      embed.setFields((embed.data.fields || []).filter(f => !CHOICES.some(c => f.name.startsWith(c[1]))));
      embed.addFields(await fields(id));
      await message.edit({ embeds: [embed] });
    } catch (err) {
      // annonce ou salon supprimé : on n'y revient plus
      if (err.code === 10008 || err.code === 10003) await sql("DELETE FROM jdr_presence_msg WHERE sessionId = ? AND messageId = ?", [id, m.messageId]);
      else console.log("[PRESENCE]", err.message);
    }
  }
});

// une réponse par personne et par session : répondre à nouveau remplace la précédente
async function answer(guild, member, id, status) {
  if (!CHOICES.some(c => c[0] === status)) return { error: "❌ Réponse inconnue" };
  const session = await getSession(guild.id, Number(id));
  if (!session || session.startTs + session.durationMin * 60000 < Date.now()) return { error: "❌ Session annulée ou terminée" };
  const jdr = await getJdr(guild.id, session.jdrId);
  if (!jdr) return { error: "❌ JDR introuvable" };
  if (!canAnswer(member, jdr, session.groupId, session.groupId ? await listGroups(jdr.id) : [])) return { error: "⛔ Réservé aux joueurs de cette session" };
  if (await isOff(session.id)) return { error: "❌ Les réponses ne sont pas demandées pour cette session" };
  await sql("INSERT INTO jdr_presence (sessionId, userId, status) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE status = VALUES(status)", [session.id, member.id, status]);
  return { text: "✔ Réponse enregistrée" };
}

// joueurs concernés : ceux du groupe, sinon tous ceux du JDR (même règle pour les sondages)
const canAnswer = (member, jdr, groupId, groups) => groupId
  ? groups.some(g => g.id === Number(groupId) && g.members.includes(member.id))
  : member.roles.cache.has(jdr.playersRoleId);

// réponses de plusieurs sessions : Map id -> [{ userId, status }], sans les sessions où elles sont désactivées
async function answers(ids) {
  if (!ids.length) return new Map();
  const marks = ids.map(() => "?").join(",");
  const [off, rows] = await Promise.all([
    sql(`SELECT sessionId FROM jdr_presence_off WHERE sessionId IN (${marks})`, ids),
    sql(`SELECT sessionId, userId, status FROM jdr_presence WHERE sessionId IN (${marks})`, ids)
  ]);
  const map = new Map(ids.map(id => [id, []]));
  for (const o of off) map.delete(o.sessionId);
  for (const r of rows) map.get(r.sessionId)?.push(r);
  return map;
}

async function handle(interaction) {
  try {
    await interaction.deferReply({ ephemeral: true });
    const [, id, status] = interaction.customId.split(":");
    const r = await answer(interaction.guild, interaction.member, id, status);
    if (r.error) return interaction.editReply(r.error);
    await track(Number(id), interaction.message); // annonces publiées avant ce suivi
    await refreshMessages(interaction.guild, Number(id));
    return interaction.editReply(r.text);
  } catch (err) {
    console.log("[PRESENCE]", err);
    return interaction.editReply("❌ Réponse non enregistrée, réessaie").catch(() => {});
  }
}

// nouvelle date : les anciennes réponses ne valent plus
const resetIfMoved = (guildId, id, startTs) => sql(
  "DELETE p FROM jdr_presence p JOIN jdr_sessions s ON s.id = p.sessionId WHERE s.guildId = ? AND s.id = ? AND s.startTs <> ?", [guildId, id, startTs]);

module.exports = { CHOICES, decorate, track, refreshMessages, answer, answers, canAnswer, handle, disable, resetIfMoved };
