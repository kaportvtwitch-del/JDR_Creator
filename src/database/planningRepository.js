const db = require("./mysql");

// Envoi automatique du planning de la semaine : un réglage par serveur.
// La table se crée toute seule au premier usage (voir aussi sql/jdr_sessions.sql).
let schemaReady = null;

function ensureSchema() {
  if (!schemaReady) {
    schemaReady = db.execute(
      `CREATE TABLE IF NOT EXISTS jdr_planning (
        guildId VARCHAR(32) NOT NULL PRIMARY KEY,
        channelId VARCHAR(32) NOT NULL,
        dayOfWeek TINYINT NOT NULL,
        sendTime CHAR(5) NOT NULL,
        weekOffset TINYINT NOT NULL DEFAULT 0,
        lastSent CHAR(10) NULL
      ) DEFAULT CHARSET=utf8mb4`
    ).catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

async function getPlanning(guildId) {
  await ensureSchema();
  const [rows] = await db.execute("SELECT * FROM jdr_planning WHERE guildId = ?", [guildId]);
  return rows[0] || null;
}

async function listPlannings() {
  await ensureSchema();
  const [rows] = await db.execute("SELECT * FROM jdr_planning");
  return rows;
}

async function setPlanning(guildId, { channelId, dayOfWeek, sendTime, weekOffset, lastSent }) {
  await ensureSchema();
  await db.execute(
    `INSERT INTO jdr_planning (guildId, channelId, dayOfWeek, sendTime, weekOffset, lastSent)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE channelId = VALUES(channelId), dayOfWeek = VALUES(dayOfWeek),
       sendTime = VALUES(sendTime), weekOffset = VALUES(weekOffset), lastSent = VALUES(lastSent)`,
    [guildId, channelId, dayOfWeek, sendTime, weekOffset, lastSent]
  );
}

async function deletePlanning(guildId) {
  await ensureSchema();
  await db.execute("DELETE FROM jdr_planning WHERE guildId = ?", [guildId]);
}

// réserve l'envoi du jour : false s'il a déjà été fait
async function claimPlanning(guildId, date) {
  const [res] = await db.execute(
    "UPDATE jdr_planning SET lastSent = ? WHERE guildId = ? AND (lastSent IS NULL OR lastSent <> ?)",
    [date, guildId, date]
  );
  return res.affectedRows > 0;
}

module.exports = { getPlanning, listPlannings, setPlanning, deletePlanning, claimPlanning };
