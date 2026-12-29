// Sondages de date des événements (admins et gestionnaires) : les votes se font avec les boutons du message Discord.
// Valider une date crée l'événement avec les options choisies au départ ; le sondage et ses votes sont ensuite effacés.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require("discord.js");
const db = require("../database/mysql");
const repo = require("../database/eventRepository");
const events = require("./events");
const discord = require("./discordEvents");
const { record } = require("./logs");
const { refresh } = require("./refresh");
const { parisParts, parseDateInput, parseDuration, fmtDuration, fmtDateTime } = require("./sessionUtils");
const { cut } = require("./richText");
const { Refus } = events;

const MAX = 10, COLOR = 0x9b59b6;
let ready = null;
const ensure = () => ready || (ready = (async () => {
  await db.query("CREATE TABLE IF NOT EXISTS jdr_event_polls (id INT AUTO_INCREMENT PRIMARY KEY, guildId VARCHAR(32) NOT NULL, data TEXT NOT NULL, dates TEXT NOT NULL, channelId VARCHAR(32) NULL, messageId VARCHAR(32) NULL, createdBy VARCHAR(32) NOT NULL, closed TINYINT(1) NOT NULL DEFAULT 0, KEY (guildId)) DEFAULT CHARSET=utf8mb4");
  await db.query("CREATE TABLE IF NOT EXISTS jdr_event_poll_votes (pollId INT NOT NULL, userId VARCHAR(32) NOT NULL, idx INT NOT NULL, PRIMARY KEY (pollId, userId, idx)) DEFAULT CHARSET=utf8mb4");
})().catch(e => { ready = null; throw e; }));
async function sql(q, p) { await ensure(); const [r] = await db.query(q, p); return r; }

// data : titre, lieu, description, durée et options du futur événement
const shape = (r) => ({ ...JSON.parse(r.data), id: r.id, guildId: r.guildId, dates: JSON.parse(r.dates), messageChannel: r.channelId, messageId: r.messageId });
const get = async (guildId, id) => { const [r] = await sql("SELECT * FROM jdr_event_polls WHERE guildId = ? AND id = ? AND closed = 0", [guildId, Number(id) || 0]); return r ? shape(r) : null; };
const votesOf = async (id) => (await sql("SELECT userId, idx FROM jdr_event_poll_votes WHERE pollId = ?", [id]));
const remove = async (id) => { await sql("DELETE FROM jdr_event_poll_votes WHERE pollId = ?", [id]); await sql("DELETE FROM jdr_event_polls WHERE id = ?", [id]); };
async function listOpen(guildId) {
  const rows = (await sql("SELECT * FROM jdr_event_polls WHERE guildId = ? AND closed = 0 ORDER BY id", [guildId])).map(shape);
  return Promise.all(rows.map(async p => { const v = await votesOf(p.id); return { ...p, votes: p.dates.map((ts, i) => ({ ts, users: v.filter(x => x.idx === i).map(x => x.userId) })) }; }));
}

const input = (ts) => { const p = parisParts(ts), z = (n) => String(n).padStart(2, "0"); return `${z(p.d)}/${z(p.m)}/${p.y} ${z(p.h)}:${z(p.mi)}`; };

async function view(poll) {
  const votes = await votesOf(poll.id);
  const embed = new EmbedBuilder().setTitle("🗳️ Sondage : quelle date pour cet événement ?").setColor(COLOR)
    .setDescription(`**${poll.title}**${poll.placeText ? `\n📍 ${poll.placeText}` : ""}${poll.description ? `\n${cut(poll.description, 1500)}` : ""}\n\n⏱ ${fmtDuration(poll.durationMin)} · Clique sur chaque date qui te convient (reclique pour retirer).`)
    .setFooter({ text: `${poll.private ? "🔒 Événement privé · " : ""}Sondage #${poll.id}` })
    .addFields(poll.dates.map((ts, i) => {
      const ids = votes.filter(v => v.idx === i).map(v => `<@${v.userId}>`);
      return { name: `Choix ${i + 1} : ${ids.length} dispo`, value: `<t:${Math.floor(ts / 1000)}:F>\n${ids.slice(0, 15).join(" ") + (ids.length > 15 ? ` +${ids.length - 15}` : "") || "—"}` };
    }));
  const components = [];
  for (let i = 0; i < poll.dates.length; i += 5) components.push(new ActionRowBuilder().addComponents(poll.dates.slice(i, i + 5).map((_, k) =>
    new ButtonBuilder().setCustomId(`evsondage:${poll.id}:${i + k}`).setLabel(`Choix ${i + k + 1}`).setStyle(ButtonStyle.Primary))));
  return { embeds: [embed], components };
}

async function messageOf(guild, poll) {
  const channel = guild.channels.cache.get(poll.messageChannel);
  return channel ? channel.messages.fetch(poll.messageId).catch(() => null) : null;
}
const refreshMessage = (guild, id) => refresh(`evsondage:${id}`, async () => {
  const poll = await get(guild.id, id); // fermé entre-temps : ses boutons ne doivent pas revenir
  const message = poll && await messageOf(guild, poll);
  if (message) await message.edit(await view(poll));
});

async function handle(interaction) {
  try {
    await interaction.deferReply({ ephemeral: true });
    const { guild, member } = interaction, [, id, idx] = interaction.customId.split(":").map(Number);
    const poll = await get(guild.id, id);
    if (!poll) return interaction.editReply("❌ Sondage terminé");
    if (!Number.isInteger(idx) || idx < 0 || idx >= poll.dates.length) return interaction.editReply("❌ Date inconnue");
    if (poll.private && !(await repo.viewer(guild.id, member))(poll)) return interaction.editReply("⛔ Réservé aux personnes concernées par cet événement");
    const removed = (await sql("DELETE FROM jdr_event_poll_votes WHERE pollId = ? AND userId = ? AND idx = ?", [id, member.id, idx])).affectedRows;
    if (!removed) await sql("INSERT IGNORE INTO jdr_event_poll_votes (pollId, userId, idx) VALUES (?, ?, ?)", [id, member.id, idx]);
    await refreshMessage(guild, id);
    return interaction.editReply(removed ? "✔ Vote retiré" : "✔ Vote enregistré");
  } catch (err) {
    console.log("[SONDAGE EVENEMENT]", err);
    return interaction.editReply("❌ Vote non enregistré, réessaie").catch(() => {});
  }
}

// dates : « JJ/MM/AAAA HH:mm » séparées par ; ou par un retour à la ligne
function readPoll(b) {
  const durationMin = parseDuration(typeof b.duration === "string" ? b.duration : "");
  if (durationMin === null) throw new Refus("Durée invalide : de 15 min à 24 h (ex : `3h`, `2h30`)");
  const dates = [...new Set(String(typeof b.dates === "string" ? b.dates : "").split(/[;\n]/).map(d => d.trim()).filter(Boolean).map(parseDateInput))];
  if (dates.length < 2 || dates.length > 10 || dates.some(ts => ts === null || ts < Date.now())) throw new Refus("Donne 2 à 10 dates futures au format `JJ/MM/AAAA HH:mm`, séparées par `;`");
  dates.sort((x, y) => x - y);
  // mêmes contrôles que l'événement
  const { title, placeText, description } = events.check({ ...b, start: input(dates[0]), end: input(dates[0] + durationMin * 60000) });
  return { dates, data: { title, placeText, description, durationMin } };
}

const log = (guild, userId, web, title, p, more = "") => record(guild, "sessions", { title, text: `🗳️ ${p.private ? "🔒 " : ""}${p.title}${more}`, userId, web });

async function finish(guild, poll, title, ts) {
  await remove(poll.id);
  const message = await messageOf(guild, poll);
  if (!message) return;
  const text = `**${poll.title}**${ts ? `\n📅 <t:${Math.floor(ts / 1000)}:F>` : ""}`;
  await message.edit({ embeds: [new EmbedBuilder().setTitle(title).setColor(ts ? 0x57f287 : 0xed4245).setDescription(text)], components: [] }).catch(() => {});
}

// b.action : poll (créer), poll_ok (id, et choix ou date), poll_del (id)
async function act(client, guild, userId, b, web) {
  if (b.action === "poll") {
    const { dates, data } = readPoll(b);
    if ((await listOpen(guild.id)).length >= MAX) throw new Refus(`${MAX} sondages en cours au maximum`);
    // sans salon choisi, le sondage part dans celui des notifications ; privé : le salon est obligatoire
    const o = await events.options(guild, { ...b, poll: true }, null, { startTs: dates[0] });
    const poll = { ...data, private: o.private, channelId: o.channelId, mention: o.mention, discord: o.discord, voiceId: o.voiceId, remind: o.remind, announce: o.announce };
    const t = await discord.target(guild, poll.mention, poll.channelId);
    const id = (await sql("INSERT INTO jdr_event_polls (guildId, data, dates, channelId, createdBy) VALUES (?, ?, ?, ?, ?)", [guild.id, JSON.stringify(poll), JSON.stringify(dates), t.channelId, userId])).insertId;
    try {
      const message = await guild.channels.cache.get(t.channelId).send({ ...await view({ ...poll, id, dates }), content: t.roles.map(r => `<@&${r.id}>`).join(" ") || undefined, allowedMentions: { roles: t.roles.map(r => r.id) } });
      await sql("UPDATE jdr_event_polls SET messageId = ? WHERE id = ?", [message.id, id]);
    } catch (err) {
      console.log("[SONDAGE EVENEMENT]", err.message);
      await remove(id);
      throw new Refus("Sondage non publié : vérifie les droits du bot dans le salon choisi");
    }
    log(guild, userId, web, "Sondage d’événement créé", poll, `\n${dates.map(fmtDateTime).join("\n")}`);
    return { message: "✅ Sondage publié", id };
  }

  const poll = await get(guild.id, b.id);
  if (!poll) throw new Refus("Sondage introuvable ou terminé");
  if (b.action === "poll_del") {
    await finish(guild, poll, "🗳️ Sondage annulé");
    log(guild, userId, web, "Sondage d’événement annulé", poll);
    return { message: "✅ Sondage annulé" };
  }
  if (b.action !== "poll_ok") throw new Refus("Action inconnue");
  const ts = b.date ? parseDateInput(String(b.date).trim()) : poll.dates[Number(b.choice)];
  if (!ts) throw new Refus(b.date ? "Date invalide, format attendu : `JJ/MM/AAAA HH:mm`" : "Ce choix n’existe pas");
  // réservé avant la création : jamais deux événements pour un même sondage
  if (!(await sql("UPDATE jdr_event_polls SET closed = 1 WHERE id = ? AND closed = 0", [poll.id])).affectedRows) throw new Refus("Sondage introuvable ou terminé");
  let made;
  try {
    made = await events.act(client, guild, userId, { action: "add", title: poll.title, place: poll.placeText, description: poll.description, start: input(ts), end: input(ts + poll.durationMin * 60000),
      private: poll.private, channelId: poll.channelId || "", mention: poll.mention, discord: poll.discord, voiceId: poll.voiceId || "", remind: poll.remind, announce: poll.announce }, web);
  } catch (err) { await sql("UPDATE jdr_event_polls SET closed = 0 WHERE id = ?", [poll.id]); throw err; }
  await finish(guild, poll, "✅ Date retenue", ts).catch(err => console.log("[SONDAGE EVENEMENT]", err.message));
  return made;
}

module.exports = { act, listOpen, get, view, handle, readPoll, input };
