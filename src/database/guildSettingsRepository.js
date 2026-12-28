const db = require("./mysql");

// ==================================================
// Colonnes ajoutées après coup (rôles à notifier) :
// créées automatiquement au premier accès, aucune migration manuelle nécessaire
// (voir aussi sql/jdr_sessions.sql pour les nouvelles installations)
// ==================================================
let schemaReady = null;

function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      const [cols] = await db.execute(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'jdr_guild_settings'`
      );
      const have = new Set(cols.map((c) => c.COLUMN_NAME || c.column_name));

      for (const col of ["twitchRoleId", "sessionRoleId", "forumChannelId", "socialRoleId"]) {
        if (!have.has(col)) {
          await db.execute(`ALTER TABLE jdr_guild_settings ADD COLUMN ${col} VARCHAR(32) NULL`);
        }
      }
    })().catch((err) => {
      schemaReady = null; // on réessaiera au prochain appel
      throw err;
    });
  }
  return schemaReady;
}

async function getGuildSettings(guildId) {
  await ensureSchema();
  const [rows] = await db.execute(`SELECT * FROM jdr_guild_settings WHERE guildId = ?`, [guildId]);
  return rows[0] || {
    guildId,
    generalChannelId: null,
    twitchTerm: null,
    stylesSeeded: 0,
    twitchRoleId: null,
    sessionRoleId: null,
    forumChannelId: null,
    socialRoleId: null
  };
}

async function setGeneralChannel(guildId, channelId) {
  await db.execute(
    `INSERT INTO jdr_guild_settings (guildId, generalChannelId) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE generalChannelId = VALUES(generalChannelId)`,
    [guildId, channelId]
  );
}

async function setTwitchTerm(guildId, term) {
  await db.execute(
    `INSERT INTO jdr_guild_settings (guildId, twitchTerm) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE twitchTerm = VALUES(twitchTerm)`,
    [guildId, term]
  );
}

// Rôle mentionné dans l'annonce d'un live Twitch (null = aucune mention)
async function setTwitchRole(guildId, roleId) {
  await ensureSchema();
  await db.execute(
    `INSERT INTO jdr_guild_settings (guildId, twitchRoleId) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE twitchRoleId = VALUES(twitchRoleId)`,
    [guildId, roleId]
  );
}

// Rôle mentionné dans l'annonce « Session en cours ! » (null = aucune mention)
async function setSessionRole(guildId, roleId) {
  await ensureSchema();
  await db.execute(
    `INSERT INTO jdr_guild_settings (guildId, sessionRoleId) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE sessionRoleId = VALUES(sessionRoleId)`,
    [guildId, roleId]
  );
}

// Rôle mentionné pour les réseaux sociaux : flux RSS (null = aucune mention)
async function setSocialRole(guildId, roleId) {
  await ensureSchema();
  await db.execute(
    `INSERT INTO jdr_guild_settings (guildId, socialRoleId) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE socialRoleId = VALUES(socialRoleId)`,
    [guildId, roleId]
  );
}

async function markStylesSeeded(guildId) {
  await db.execute(
    `INSERT INTO jdr_guild_settings (guildId, stylesSeeded) VALUES (?, 1)
     ON DUPLICATE KEY UPDATE stylesSeeded = 1`,
    [guildId]
  );
}

// salon forum où chaque JDR a son sujet (null = aucun)
async function setForumChannel(guildId, channelId) {
  await ensureSchema();
  await db.execute(
    `INSERT INTO jdr_guild_settings (guildId, forumChannelId) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE forumChannelId = VALUES(forumChannelId)`,
    [guildId, channelId]
  );
}

module.exports = {
  getGuildSettings,
  setForumChannel,
  setGeneralChannel,
  setTwitchTerm,
  setTwitchRole,
  setSessionRole,
  setSocialRole,
  markStylesSeeded
};
