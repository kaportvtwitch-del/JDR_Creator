const db = require("./mysql");

async function getProfile(jdrId) {
  const [rows] = await db.execute(`SELECT * FROM jdr_profile WHERE jdrId = ?`, [jdrId]);
  return rows[0] || null;
}

// Map jdrId -> { style, description }
async function getProfilesByGuild(guildId) {
  const [rows] = await db.execute(`SELECT * FROM jdr_profile WHERE guildId = ?`, [guildId]);
  return new Map(rows.map(r => [r.jdrId, r]));
}

// style / description : null = ne pas changer ; "" (description) = effacer
async function setProfile(guildId, jdrId, { style = null, description = null }) {
  await db.execute(
    `INSERT INTO jdr_profile (jdrId, guildId, style, description)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       style = COALESCE(VALUES(style), style),
       description = COALESCE(VALUES(description), description)`,
    [jdrId, guildId, style, description]
  );
}

// ---------- Messages de la liste ----------
async function getListMessage(guildId) {
  const [rows] = await db.execute(`SELECT * FROM jdr_list_message WHERE guildId = ?`, [guildId]);
  if (!rows[0]) return null;

  let ids = [];
  try { ids = JSON.parse(rows[0].messageIds || "[]"); } catch { ids = []; }
  return { guildId: rows[0].guildId, channelId: rows[0].channelId, messageIds: ids };
}

async function setListMessage(guildId, channelId, messageIds) {
  await db.execute(
    `INSERT INTO jdr_list_message (guildId, channelId, messageIds)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE channelId = VALUES(channelId), messageIds = VALUES(messageIds)`,
    [guildId, channelId, JSON.stringify(messageIds)]
  );
}

async function listListMessages() {
  const [rows] = await db.execute(`SELECT guildId FROM jdr_list_message`);
  return rows.map(r => r.guildId);
}

module.exports = {
  getProfile,
  getProfilesByGuild,
  setProfile,
  getListMessage,
  setListMessage,
  listListMessages
};
