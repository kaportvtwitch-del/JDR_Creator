const db = require("./mysql");

// Colonnes ajoutées après coup (statut du JDR, recrutement, sujet du forum) :
// créées automatiquement au premier accès, aucune migration manuelle nécessaire
let schemaReady = null;

function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      const [cols] = await db.execute(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'jdr_profile'`
      );
      const have = new Set(cols.map((c) => c.COLUMN_NAME || c.column_name));
      const wanted = { status: "VARCHAR(16)", recruitment: "VARCHAR(16)", forumThreadId: "VARCHAR(32)" };

      for (const [col, type] of Object.entries(wanted)) {
        if (!have.has(col)) await db.execute(`ALTER TABLE jdr_profile ADD COLUMN ${col} ${type} NULL`);
      }
    })().catch((err) => {
      schemaReady = null; // on réessaiera au prochain appel
      throw err;
    });
  }
  return schemaReady;
}

async function getProfile(jdrId) {
  await ensureSchema();
  const [rows] = await db.execute(`SELECT * FROM jdr_profile WHERE jdrId = ?`, [jdrId]);
  return rows[0] || null;
}

// Map jdrId -> { style, description }
async function getProfilesByGuild(guildId) {
  await ensureSchema();
  const [rows] = await db.execute(`SELECT * FROM jdr_profile WHERE guildId = ?`, [guildId]);
  return new Map(rows.map(r => [r.jdrId, r]));
}

// style / description / status / recruitment : null = ne pas changer ; "" = effacer
async function setProfile(guildId, jdrId, { style = null, description = null, status = null, recruitment = null }) {
  await ensureSchema();
  await db.execute(
    `INSERT INTO jdr_profile (jdrId, guildId, style, description, status, recruitment)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       style = COALESCE(VALUES(style), style),
       description = COALESCE(VALUES(description), description),
       status = COALESCE(VALUES(status), status),
       recruitment = COALESCE(VALUES(recruitment), recruitment)`,
    [jdrId, guildId, style, description, status, recruitment]
  );
}

// sujet du forum lié au JDR (null = aucun)
async function setForumThread(guildId, jdrId, threadId) {
  await ensureSchema();
  await db.execute(
    `INSERT INTO jdr_profile (jdrId, guildId, forumThreadId) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE forumThreadId = VALUES(forumThreadId)`,
    [jdrId, guildId, threadId]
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
  setForumThread,
  getListMessage,
  setListMessage,
  listListMessages
};
