const { sessionName } = require("./sessionNumber");
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require("discord.js");
const db = require("../database/mysql");
const { refresh } = require("./refresh");
const { getJdr } = require("../database/jdrRepository");
const { listGroups } = require("../database/groupRepository");
const { fmtDuration } = require("./sessionUtils");

let ready = null; // tables créées au premier accès
function ensure() {
  if (!ready) ready = (async () => {
    await db.query("CREATE TABLE IF NOT EXISTS jdr_polls (id INT AUTO_INCREMENT PRIMARY KEY, guildId VARCHAR(32), jdrId VARCHAR(32), groupId INT NULL, title VARCHAR(100), description TEXT, durationMin INT, presence TINYINT, dates TEXT, channelId VARCHAR(32), messageId VARCHAR(32), closed TINYINT DEFAULT 0) DEFAULT CHARSET=utf8mb4");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_poll_votes (pollId INT, userId VARCHAR(32), idx INT, PRIMARY KEY (pollId, userId, idx))");
    await db.query("ALTER TABLE jdr_polls ADD COLUMN num INT NULL").catch(e => { if (e.code !== "ER_DUP_FIELDNAME") throw e; });
  })().catch(err => { ready = null; throw err; });
  return ready;
}
async function sql(q, p) { await ensure(); const [r] = await db.execute(q, p); return r; }

async function create(p) {
  const r = await sql("INSERT INTO jdr_polls (guildId, jdrId, groupId, title, description, durationMin, presence, dates, num) VALUES (?,?,?,?,?,?,?,?,?)",
    [p.guildId, p.jdrId, p.groupId, p.title, p.description, p.durationMin, p.presence ? 1 : 0, JSON.stringify(p.dates), p.num ?? null]);
  return r.insertId;
}
async function get(guildId, id) {
  const [p] = await sql("SELECT * FROM jdr_polls WHERE guildId = ? AND id = ?", [guildId, id]);
  return p ? { ...p, dates: JSON.parse(p.dates) } : null;
}
const openPolls = (guildId, jdrId) => sql("SELECT id, title, num FROM jdr_polls WHERE guildId = ? AND jdrId = ? AND closed = 0", [guildId, jdrId]);
// numéros déjà pris par les sondages en cours de ce groupe (ou du JDR)
const openNumbers = async (jdrId, groupId) => (await sql(
  "SELECT num FROM jdr_polls WHERE jdrId = ? AND groupId <=> ? AND closed = 0 AND num IS NOT NULL", [jdrId, groupId ?? null])).map(r => Number(r.num));
const setMessage = (id, c, m) => sql("UPDATE jdr_polls SET channelId = ?, messageId = ? WHERE id = ?", [c, m, id]);
const remove = id => sql("DELETE FROM jdr_polls WHERE id = ?", [id]);

async function listOpen(guildId, jdrId) {
  const polls = await sql("SELECT * FROM jdr_polls WHERE guildId = ? AND jdrId = ? AND closed = 0 ORDER BY id", [guildId, jdrId]);
  return Promise.all(polls.map(async p => {
    const votes = await sql("SELECT userId, idx FROM jdr_poll_votes WHERE pollId = ?", [p.id]);
    return { ...p, dates: JSON.parse(p.dates).map((ts, i) => ({ ts, users: votes.filter(v => v.idx === i).map(v => v.userId) })) };
  }));
}

async function view(poll) {
  const votes = await sql("SELECT userId, idx FROM jdr_poll_votes WHERE pollId = ?", [poll.id]);
  const embed = new EmbedBuilder().setTitle(`🗳️ Sondage — ${sessionName(poll)}`).setColor(0x9b59b6)
    .setDescription(`${poll.description}\n\n⏱ ${fmtDuration(poll.durationMin)} · Clique sur chaque date qui te convient (re-clique pour retirer).`)
    .setFooter({ text: `Sondage #${poll.id}` })
    .addFields(poll.dates.map((ts, i) => {
      const ids = votes.filter(v => v.idx === i).map(v => `<@${v.userId}>`);
      const more = ids.length > 15 ? ` +${ids.length - 15}` : "";
      return { name: `Choix ${i + 1} — ${ids.length} dispo`, value: `<t:${Math.floor(ts / 1000)}:F>\n${ids.slice(0, 15).join(" ") + more || "—"}` };
    }));
  const rows = [];
  for (let i = 0; i < poll.dates.length; i += 5) {
    rows.push(new ActionRowBuilder().addComponents(poll.dates.slice(i, i + 5).map((_, k) =>
      new ButtonBuilder().setCustomId(`sondage:${poll.id}:${i + k}`).setLabel(`Choix ${i + k + 1}`).setStyle(ButtonStyle.Primary))));
  }
  return { embeds: [embed], components: rows };
}

const refreshMessage = (guild, id) => refresh(`sondage:${id}`, async () => {
  const poll = await get(guild.id, id);
  if (!poll || poll.closed) return; // fermé entre-temps : ses boutons ne doivent pas revenir
  const channel = guild.channels.cache.get(poll.channelId) || await guild.client.channels.fetch(poll.channelId);
  await (await channel.messages.fetch(poll.messageId)).edit(await view(poll));
});

// on = true / false pour poser ou retirer un vote ; sans valeur, le vote est inversé (boutons Discord)
async function vote(guild, member, id, idx, on) {
  const poll = await get(guild.id, id);
  if (!poll || poll.closed) return { error: "❌ Sondage terminé" };
  if (!Number.isInteger(idx) || idx < 0 || idx >= poll.dates.length) return { error: "❌ Date inconnue" };
  const jdr = await getJdr(guild.id, poll.jdrId);
  if (!jdr) return { error: "❌ JDR introuvable" };
  if (!require("./presence").canAnswer(member, jdr, poll.groupId, poll.groupId ? await listGroups(jdr.id) : [])) return { error: "⛔ Réservé aux joueurs concernés" };

  const removed = on === true ? 0 : (await sql("DELETE FROM jdr_poll_votes WHERE pollId = ? AND userId = ? AND idx = ?", [id, member.id, idx])).affectedRows;
  const add = on === undefined ? !removed : on;
  if (add) await sql("INSERT IGNORE INTO jdr_poll_votes (pollId, userId, idx) VALUES (?,?,?)", [id, member.id, idx]);
  return { text: add ? "✔ Vote enregistré" : "✔ Vote retiré" };
}

async function handle(interaction) {
  try {
    await interaction.deferReply({ ephemeral: true });
    const [, id, idx] = interaction.customId.split(":").map(Number);
    const r = await vote(interaction.guild, interaction.member, id, idx);
    if (r.error) return interaction.editReply(r.error);
    await refreshMessage(interaction.guild, id);
    return interaction.editReply(r.text);
  } catch (err) {
    console.log("[SONDAGE]", err);
    return interaction.editReply("❌ Vote non enregistré, réessaie").catch(() => {});
  }
}

async function close(guild, poll) {
  await sql("UPDATE jdr_polls SET closed = 1 WHERE id = ?", [poll.id]);
  const channel = guild.channels.cache.get(poll.channelId);
  const message = channel && await channel.messages.fetch(poll.messageId).catch(() => null);
  if (message) await message.edit({ components: [] }).catch(() => {});
}

module.exports = { openNumbers, listOpen, create, get, openPolls, setMessage, remove, view, vote, refreshMessage, handle, close };
