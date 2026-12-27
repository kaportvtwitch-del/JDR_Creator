const db = require("./mysql");
const { ensureGroupSchema } = require("./groupRepository");

function normalize(row) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    startTs: Number(row.startTs),
    durationMin: Number(row.durationMin),
    groupId: row.groupId === undefined || row.groupId === null ? null : Number(row.groupId)
  };
}

async function createSession({ guildId, jdrId, title, description, startTs, durationMin, createdBy, groupId = null, num = null }) {
  await ensureGroupSchema(); // colonnes groupId et num
  const [res] = await db.execute(
    `INSERT INTO jdr_sessions (guildId, jdrId, title, description, startTs, durationMin, createdBy, groupId, num)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [guildId, jdrId, title, description, startTs, durationMin, createdBy, groupId, num]
  );
  return res.insertId;
}

async function getSession(guildId, id) {
  const [rows] = await db.execute(
    `SELECT * FROM jdr_sessions WHERE guildId = ? AND id = ?`,
    [guildId, id]
  );
  return normalize(rows[0]);
}

async function updateSession(guildId, id, { title, description, startTs, durationMin, groupId, num }) {
  await require("../utils/presence").resetIfMoved(guildId, id, startTs);
  await db.execute(
    `UPDATE jdr_sessions
     SET title = ?, description = ?, startTs = ?, durationMin = ?
     WHERE guildId = ? AND id = ?`,
    [title, description, startTs, durationMin, guildId, id]
  );

  // groupe : seulement s'il est précisé (null = tous les joueurs)
  if (groupId !== undefined) {
    await ensureGroupSchema();
    await db.execute(`UPDATE jdr_sessions SET groupId = ? WHERE guildId = ? AND id = ?`, [groupId, guildId, id]);
  }
  if (num !== undefined) {
    await ensureGroupSchema();
    await db.execute(`UPDATE jdr_sessions SET num = ? WHERE guildId = ? AND id = ?`, [num, guildId, id]);
  }
}

async function deleteSession(guildId, id) {
  await db.execute(`DELETE FROM jdr_session_reminders WHERE sessionId = ?`, [id]);
  await db.execute(
    `DELETE FROM jdr_sessions WHERE guildId = ? AND id = ?`,
    [guildId, id]
  );
}

// Sessions à venir ou en cours (fin > nowTs)
async function getUpcomingSessions(guildId, nowTs) {
  const [rows] = await db.execute(
    `SELECT * FROM jdr_sessions
     WHERE guildId = ? AND (startTs + durationMin * 60000) > ?
     ORDER BY startTs ASC`,
    [guildId, nowTs]
  );
  return rows.map(normalize);
}

// Sessions qui chevauchent [startTs, endTs[
async function findOverlapping(guildId, startTs, endTs, excludeId) {
  const [rows] = await db.execute(
    `SELECT * FROM jdr_sessions
     WHERE guildId = ? AND id <> ?
       AND startTs < ? AND (startTs + durationMin * 60000) > ?`,
    [guildId, excludeId || 0, endTs, startTs]
  );
  return rows.map(normalize);
}

// Map jdrId -> [userId]
async function getPlayersByJdr(jdrIds) {
  const map = new Map();
  if (!jdrIds.length) return map;

  const [rows] = await db.query(
    `SELECT jdrId, userId FROM jdr_players WHERE jdrId IN (?)`,
    [jdrIds]
  );

  for (const r of rows) {
    if (!map.has(r.jdrId)) map.set(r.jdrId, []);
    map.get(r.jdrId).push(r.userId);
  }
  return map;
}

// ---------- Calendrier ----------
async function getCalendar(guildId) {
  const [rows] = await db.execute(
    `SELECT * FROM jdr_calendar WHERE guildId = ?`,
    [guildId]
  );
  return rows[0] || null;
}

async function setCalendar(guildId, channelId, messageId) {
  await db.execute(
    `INSERT INTO jdr_calendar (guildId, channelId, messageId)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE channelId = VALUES(channelId), messageId = VALUES(messageId)`,
    [guildId, channelId, messageId]
  );
}

async function listCalendars() {
  const [rows] = await db.execute(`SELECT * FROM jdr_calendar`);
  return rows;
}

// ---------- Rôles CM ----------
async function getCmRoles(guildId) {
  const [rows] = await db.execute(
    `SELECT roleId FROM jdr_cm_roles WHERE guildId = ?`,
    [guildId]
  );
  return rows.map(r => r.roleId);
}

async function addCmRole(guildId, roleId) {
  await db.execute(
    `INSERT IGNORE INTO jdr_cm_roles (guildId, roleId) VALUES (?, ?)`,
    [guildId, roleId]
  );
}

async function delCmRole(guildId, roleId) {
  await db.execute(
    `DELETE FROM jdr_cm_roles WHERE guildId = ? AND roleId = ?`,
    [guildId, roleId]
  );
}

// ---------- Réglages par JDR ----------
async function getSettings(jdrId) {
  const [rows] = await db.execute(`SELECT * FROM jdr_settings WHERE jdrId = ?`, [jdrId]);
  return rows[0] || null;
}

async function setReminderEnabled(guildId, jdrId, enabled) {
  await db.execute(
    `INSERT INTO jdr_settings (jdrId, guildId, reminderEnabled)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE reminderEnabled = VALUES(reminderEnabled)`,
    [jdrId, guildId, enabled ? 1 : 0]
  );
}

async function setAnnounceChannel(guildId, jdrId, channelId) {
  await db.execute(
    `INSERT INTO jdr_settings (jdrId, guildId, announceChannelId)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE announceChannelId = VALUES(announceChannelId)`,
    [jdrId, guildId, channelId]
  );
}

// ---------- Rappels ----------
const REMINDER_KINDS = [
  { kind: "24h", offset: 24 * 60 * 60 * 1000, label: "24 heures", color: 0x5865f2 },
  { kind: "1h", offset: 60 * 60 * 1000, label: "1 heure", color: 0xf1c40f }
];

// Sessions dont le début est dans ]fromTs, toTs] et dont ce rappel n'est pas encore parti
async function findDueSessions(kind, fromTs, toTs) {
  const [rows] = await db.execute(
    `SELECT s.* FROM jdr_sessions s
     WHERE s.startTs > ? AND s.startTs <= ?
       AND NOT EXISTS (
         SELECT 1 FROM jdr_session_reminders r WHERE r.sessionId = s.id AND r.kind = ?
       )`,
    [fromTs, toTs, kind]
  );
  return rows.map(normalize);
}

// true si on est le premier à "réserver" l'envoi
async function claimReminder(sessionId, kind) {
  const [res] = await db.execute(
    `INSERT IGNORE INTO jdr_session_reminders (sessionId, kind) VALUES (?, ?)`,
    [sessionId, kind]
  );
  return res.affectedRows === 1;
}

async function resetReminders(sessionId) {
  await db.execute(`DELETE FROM jdr_session_reminders WHERE sessionId = ?`, [sessionId]);
}

// Les rappels dont l'heure est déjà passée à la création/modification ne partiront pas
async function skipPastReminders(sessionId, startTs) {
  const now = Date.now();
  for (const k of REMINDER_KINDS) {
    if (startTs - k.offset <= now) await claimReminder(sessionId, k.kind);
  }
}

module.exports = {
  getSettings,
  setReminderEnabled,
  setAnnounceChannel,
  REMINDER_KINDS,
  findDueSessions,
  claimReminder,
  resetReminders,
  skipPastReminders,
  getCmRoles,
  addCmRole,
  delCmRole,
  createSession,
  getSession,
  updateSession,
  deleteSession,
  getUpcomingSessions,
  findOverlapping,
  getPlayersByJdr,
  getCalendar,
  setCalendar,
  listCalendars
};
