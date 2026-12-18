const db = require("./mysql");

// true si ajouté, false s'il était déjà suivi
async function addStreamer(guildId, { login, displayName, twitchId, addedBy }) {
  const [res] = await db.execute(
    `INSERT IGNORE INTO jdr_twitch_streamers (guildId, login, displayName, twitchId, addedBy) VALUES (?, ?, ?, ?, ?)`,
    [guildId, login, displayName, twitchId || null, addedBy || null]
  );
  return res.affectedRows === 1;
}

async function deleteStreamer(guildId, login) {
  const [res] = await db.execute(`DELETE FROM jdr_twitch_streamers WHERE guildId = ? AND login = ?`, [guildId, login]);
  return res.affectedRows > 0;
}

async function listStreamers(guildId) {
  const [rows] = await db.execute(`SELECT * FROM jdr_twitch_streamers WHERE guildId = ? ORDER BY login ASC`, [guildId]);
  return rows;
}

async function listAllStreamers() {
  const [rows] = await db.execute(`SELECT * FROM jdr_twitch_streamers`);
  return rows;
}

// true si ce live n'avait pas encore été annoncé (un seul envoi par live, même après un redémarrage)
async function claimStream(guildId, login, streamId) {
  const [res] = await db.execute(
    `UPDATE jdr_twitch_streamers SET lastStreamId = ?
     WHERE guildId = ? AND login = ? AND (lastStreamId IS NULL OR lastStreamId <> ?)`,
    [String(streamId), guildId, login, String(streamId)]
  );
  return res.affectedRows === 1;
}

module.exports = { addStreamer, deleteStreamer, listStreamers, listAllStreamers, claimStream };
