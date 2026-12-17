const db = require("./mysql");

// Supprime tout ce qui est lié à un JDR (sessions, rappels, réglages, profil)
async function purgeJdrData(jdrId) {
  const [rows] = await db.execute(`SELECT COUNT(*) AS n FROM jdr_sessions WHERE jdrId = ?`, [jdrId]);

  await db.execute(
    `DELETE FROM jdr_session_reminders
     WHERE sessionId IN (SELECT id FROM jdr_sessions WHERE jdrId = ?)`,
    [jdrId]
  );
  await db.execute(`DELETE FROM jdr_sessions WHERE jdrId = ?`, [jdrId]);
  await db.execute(`DELETE FROM jdr_settings WHERE jdrId = ?`, [jdrId]);
  await db.execute(`DELETE FROM jdr_profile WHERE jdrId = ?`, [jdrId]);

  return Number(rows[0].n);
}

async function setJdrOwner(guildId, jdrId, ownerId) {
  await db.execute(`UPDATE jdr SET ownerId = ? WHERE guildId = ? AND id = ?`, [ownerId, guildId, jdrId]);
}

// Sessions d'un JDR dont le début est dans [fromTs, toTs[
async function getSessionsBetween(guildId, jdrId, fromTs, toTs) {
  const [rows] = await db.execute(
    `SELECT * FROM jdr_sessions
     WHERE guildId = ? AND jdrId = ? AND startTs >= ? AND startTs < ?
     ORDER BY startTs ASC`,
    [guildId, jdrId, fromTs, toTs]
  );
  return rows.map(r => ({ ...r, id: Number(r.id), startTs: Number(r.startTs), durationMin: Number(r.durationMin) }));
}

module.exports = { purgeJdrData, setJdrOwner, getSessionsBetween };
