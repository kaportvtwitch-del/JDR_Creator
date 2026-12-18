const db = require("./mysql");

async function getGuildSettings(guildId) {
  const [rows] = await db.execute(`SELECT * FROM jdr_guild_settings WHERE guildId = ?`, [guildId]);
  return rows[0] || { guildId, generalChannelId: null, twitchTerm: null, stylesSeeded: 0 };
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

async function markStylesSeeded(guildId) {
  await db.execute(
    `INSERT INTO jdr_guild_settings (guildId, stylesSeeded) VALUES (?, 1)
     ON DUPLICATE KEY UPDATE stylesSeeded = 1`,
    [guildId]
  );
}

module.exports = { getGuildSettings, setGeneralChannel, setTwitchTerm, markStylesSeeded };
