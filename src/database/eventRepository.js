const db = require("./mysql");
const { getSpecRoles } = require("./specRepository");

// Événements du staff (salons, conventions…) : à part des sessions, donc sans joueurs, présences, rappels ni journal.
let ready = null;
const ensure = () => ready || (ready = create().catch(e => { ready = null; throw e; }));
// ajoutées après coup : créées toutes seules au premier accès
const COLUMNS = { discord: "TINYINT(1) NOT NULL DEFAULT 0", discordId: "VARCHAR(32) NULL", voiceId: "VARCHAR(32) NULL", voiceName: "VARCHAR(100) NULL", remind: "TINYINT(1) NOT NULL DEFAULT 0", sent24h: "TINYINT(1) NOT NULL DEFAULT 0", sent1h: "TINYINT(1) NOT NULL DEFAULT 0", announce: "TINYINT(1) NOT NULL DEFAULT 0",
  mention: "VARCHAR(32) NOT NULL DEFAULT 'spec'", private: "TINYINT(1) NOT NULL DEFAULT 0", channelId: "VARCHAR(32) NULL" }; // rôle mentionné : identifiant, « spec » (rôles spectateurs) ou vide
// channelId : salon des messages (vide : celui des notifications)
async function create() {
  await db.query(`CREATE TABLE IF NOT EXISTS jdr_events (
  id INT AUTO_INCREMENT PRIMARY KEY, guildId VARCHAR(32) NOT NULL, title VARCHAR(100) NOT NULL, place VARCHAR(150) NOT NULL DEFAULT '', description TEXT NOT NULL,
  startTs BIGINT NOT NULL, durationMin INT NOT NULL, createdBy VARCHAR(32) NOT NULL, KEY (guildId, startTs)
) DEFAULT CHARSET=utf8mb4`);
  const [cols] = await db.query("SHOW COLUMNS FROM jdr_events");
  for (const [name, type] of Object.entries(COLUMNS)) if (!cols.some(c => c.Field === name)) await db.query(`ALTER TABLE jdr_events ADD COLUMN \`${name}\` ${type}`);
}
async function sql(q, p) { await ensure(); const [r] = await db.query(q, p); return r; }

// même forme qu'une session, avec event: true, pour les affichages communs
// place : ce qui s'affiche (à défaut de lieu, le salon vocal) ; placeText : ce qui a été saisi
const shape = (r) => ({ id: r.id, guildId: r.guildId, event: true, title: r.title, place: r.place || (r.voiceName ? `Vocal « ${r.voiceName} »` : ""), placeText: r.place, description: r.description, startTs: Number(r.startTs), durationMin: r.durationMin, createdBy: r.createdBy, discord: !!r.discord, discordId: r.discordId, voiceId: r.voiceId, voiceName: r.voiceName, remind: !!r.remind, announce: !!r.announce, mention: r.mention, private: !!r.private, channelId: r.channelId, jdrId: null, groupId: null, groupName: null });

// Un événement privé n'est visible que des membres qui ont le rôle mentionné.
// Partout, « who » dit pour qui on lit : rien = public (les privés sont retirés), un membre = les siens en plus, ALL = tout (gestion).
const ALL = "all";
async function viewer(guildId, who) {
  if (who === ALL) return () => true;
  if (!who) return (e) => !e.private;
  const spec = await getSpecRoles(guildId);
  return (e) => !e.private || (e.mention === "spec" ? spec : [e.mention]).some(id => who.roles.cache.has(id));
}
const seen = async (guildId, who, rows) => rows.map(shape).filter(await viewer(guildId, who));

// commencent entre deux instants
const eventsBetween = async (guildId, from, to, who) => seen(guildId, who, await sql("SELECT * FROM jdr_events WHERE guildId = ? AND startTs >= ? AND startTs < ? ORDER BY startTs, id", [guildId, from, to]));
// pas encore terminés à cet instant
const eventsAfter = async (guildId, ts, who) => seen(guildId, who, await sql("SELECT * FROM jdr_events WHERE guildId = ? AND startTs + durationMin * 60000 > ? ORDER BY startTs, id", [guildId, ts]));
const getEvent = async (guildId, id) => { const r = await sql("SELECT * FROM jdr_events WHERE guildId = ? AND id = ?", [guildId, id]); return r[0] ? shape(r[0]) : null; };
const FIELDS = ["title", "place", "description", "startTs", "durationMin", "discord", "discordId", "voiceId", "voiceName", "remind", "sent24h", "sent1h", "announce", "mention", "private", "channelId"];
const values = (e) => FIELDS.map(k => k === "place" ? e.placeText : typeof e[k] === "boolean" ? Number(e[k]) : e[k] ?? null);
const addEvent = async (guildId, userId, e) => (await sql(`INSERT INTO jdr_events (guildId, createdBy, ${FIELDS.map(k => `\`${k}\``).join(", ")}) VALUES (?, ?, ${FIELDS.map(() => "?").join(", ")})`, [guildId, userId, ...values(e)])).insertId;
const saveEvent = async (guildId, id, e) => (await sql(`UPDATE jdr_events SET ${FIELDS.map(k => `\`${k}\` = ?`).join(", ")} WHERE guildId = ? AND id = ?`, [...values(e), guildId, id])).affectedRows > 0;
const deleteEvent = async (guildId, id) => (await sql("DELETE FROM jdr_events WHERE guildId = ? AND id = ?", [guildId, id])).affectedRows > 0;

// rappels : kind = 24h ou 1h (REMINDER_KINDS)
const sent = (kind) => ({ "24h": "sent24h", "1h": "sent1h" })[kind];
const dueReminders = async (kind, from, to) => (await sql(`SELECT * FROM jdr_events WHERE remind = 1 AND ${sent(kind)} = 0 AND startTs > ? AND startTs <= ?`, [from, to])).map(shape);
const claimReminder = async (id, kind) => (await sql(`UPDATE jdr_events SET ${sent(kind)} = 1 WHERE id = ? AND ${sent(kind)} = 0`, [id])).affectedRows === 1;

module.exports = { ALL, viewer, dueReminders, claimReminder, eventsBetween, eventsAfter, getEvent, addEvent, saveEvent, deleteEvent };
