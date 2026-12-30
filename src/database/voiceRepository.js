const db = require("./mysql");

// Hub vocal : réglages, vocaux temporaires ouverts, et micros à rendre (un micro coupé par Discord le reste d'un vocal à l'autre)
let ready = null;
const ensure = () => ready || (ready = (async () => {
  await db.query("CREATE TABLE IF NOT EXISTS jdr_voice_cfg (guildId VARCHAR(32) PRIMARY KEY, data TEXT NOT NULL) DEFAULT CHARSET=utf8mb4");
  await db.query("CREATE TABLE IF NOT EXISTS jdr_voice_rooms (channelId VARCHAR(32) PRIMARY KEY, guildId VARCHAR(32) NOT NULL, data MEDIUMTEXT NOT NULL) DEFAULT CHARSET=utf8mb4");
  await db.query("CREATE TABLE IF NOT EXISTS jdr_voice_mutes (guildId VARCHAR(32) NOT NULL, userId VARCHAR(32) NOT NULL, channelId VARCHAR(32) NOT NULL, PRIMARY KEY (guildId, userId))");
})().catch(e => { ready = null; throw e; }));
async function sql(q, p) { await ensure(); const [r] = await db.query(q, p); return r; }

const configs = async () => (await sql("SELECT * FROM jdr_voice_cfg")).map(r => [r.guildId, JSON.parse(r.data)]);
const saveConfig = (guildId, data) => sql("REPLACE INTO jdr_voice_cfg (guildId, data) VALUES (?, ?)", [guildId, JSON.stringify(data)]);
const rooms = async () => (await sql("SELECT * FROM jdr_voice_rooms")).map(r => ({ ...JSON.parse(r.data), id: r.channelId, guildId: r.guildId }));
const saveRoom = ({ id, guildId, ...data }) => sql("REPLACE INTO jdr_voice_rooms (channelId, guildId, data) VALUES (?, ?, ?)", [id, guildId, JSON.stringify(data)]);
const removeRoom = (id) => sql("DELETE FROM jdr_voice_rooms WHERE channelId = ?", [id]);
const mutes = () => sql("SELECT * FROM jdr_voice_mutes");
const addMute = (guildId, userId, channelId) => sql("REPLACE INTO jdr_voice_mutes (guildId, userId, channelId) VALUES (?, ?, ?)", [guildId, userId, channelId]);
const removeMute = (guildId, userId) => sql("DELETE FROM jdr_voice_mutes WHERE guildId = ? AND userId = ?", [guildId, userId]);

module.exports = { configs, saveConfig, rooms, saveRoom, removeRoom, mutes, addMute, removeMute };
