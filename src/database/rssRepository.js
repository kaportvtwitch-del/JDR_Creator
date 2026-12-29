const db = require("./mysql");

// Flux RSS suivis (jdr_rss_feeds) et articles déjà vus (jdr_rss_seen).
// network : vide pour un flux RSS, sinon le réseau social suivi (voir utils/social.js) ; roleId : rôle mentionné, réseaux sociaux seulement.
// primed = 0 : au prochain passage, les articles présents sont notés comme vus sans être annoncés (ajout, reprise après une pause).
let ready = null;
const ensure = () => ready || (ready = (async () => {
  await db.query(`CREATE TABLE IF NOT EXISTS jdr_rss_feeds (
    id INT AUTO_INCREMENT PRIMARY KEY, guildId VARCHAR(32) NOT NULL, url VARCHAR(500) NOT NULL, urlHash CHAR(40) NOT NULL, title VARCHAR(120) NOT NULL,
    channelId VARCHAR(32) NOT NULL, text VARCHAR(300) NOT NULL DEFAULT '', mention TINYINT(1) NOT NULL DEFAULT 0, enabled TINYINT(1) NOT NULL DEFAULT 1,
    primed TINYINT(1) NOT NULL DEFAULT 0, since BIGINT NOT NULL, checkedAt BIGINT NULL, error VARCHAR(200) NULL, UNIQUE KEY (guildId, urlHash)
  ) DEFAULT CHARSET=utf8mb4`);
  // ajoutées après coup : créées toutes seules au premier accès
  const [cols] = await db.query("SHOW COLUMNS FROM jdr_rss_feeds");
  for (const [name, type] of [["network", "VARCHAR(20) NOT NULL DEFAULT ''"], ["roleId", "VARCHAR(32) NULL"]]) if (!cols.some(c => c.Field === name)) await db.query(`ALTER TABLE jdr_rss_feeds ADD COLUMN ${name} ${type}`);
  await db.query("CREATE TABLE IF NOT EXISTS jdr_rss_seen (feedId INT NOT NULL, item CHAR(40) NOT NULL, seenAt BIGINT NOT NULL, PRIMARY KEY (feedId, item))");
})().catch(e => { ready = null; throw e; }));
async function sql(q, p = []) { await ensure(); const [r] = await db.query(q, p); return r; }

const listFeeds = (guildId, social = false) => sql(`SELECT * FROM jdr_rss_feeds WHERE guildId = ? AND network ${social ? "<>" : "="} '' ORDER BY id`, [guildId]);
const listActive = () => sql("SELECT * FROM jdr_rss_feeds WHERE enabled = 1 ORDER BY id");
const getFeed = async (guildId, id) => (await sql("SELECT * FROM jdr_rss_feeds WHERE guildId = ? AND id = ?", [guildId, id]))[0] || null;
const addFeed = async (f) => (await sql("INSERT IGNORE INTO jdr_rss_feeds (guildId, url, urlHash, title, channelId, text, mention, since, network, roleId) VALUES (?, ?, SHA1(?), ?, ?, ?, ?, ?, ?, ?)",
  [f.guildId, f.url, f.url, f.title, f.channelId, f.text, f.mention ? 1 : 0, Date.now(), f.network || "", f.roleId || null])).insertId || null; // null : déjà suivi
const saveFeed = (id, { channelId, text, mention, roleId }) => sql("UPDATE jdr_rss_feeds SET channelId = ?, text = ?, mention = ?, roleId = ? WHERE id = ?", [channelId, text, mention ? 1 : 0, roleId || null, id]);
const setEnabled = (id, on) => sql("UPDATE jdr_rss_feeds SET enabled = ?, primed = 0, since = ?, error = NULL WHERE id = ?", [on ? 1 : 0, Date.now(), id]);
const setPrimed = (id) => sql("UPDATE jdr_rss_feeds SET primed = 1 WHERE id = ?", [id]);
const setResult = (id, error) => sql("UPDATE jdr_rss_feeds SET checkedAt = ?, error = ? WHERE id = ?", [Date.now(), error ? String(error).slice(0, 200) : null, id]);
async function deleteFeed(id) {
  await sql("DELETE FROM jdr_rss_feeds WHERE id = ?", [id]);
  await sql("DELETE FROM jdr_rss_seen WHERE feedId = ?", [id]);
}

const seenItems = async (id) => new Set((await sql("SELECT item FROM jdr_rss_seen WHERE feedId = ?", [id])).map(r => r.item));
// true si l'article n'avait pas encore été pris (une seule annonce, même après un redémarrage)
const claim = async (id, item) => (await sql("INSERT IGNORE INTO jdr_rss_seen VALUES (?, ?, ?)", [id, item, Date.now()])).affectedRows === 1;
const markSeen = async (id, items) => { if (items.length) await sql("INSERT IGNORE INTO jdr_rss_seen VALUES ?", [items.map(i => [id, i, Date.now()])]); };
const release = (id, item) => sql("DELETE FROM jdr_rss_seen WHERE feedId = ? AND item = ?", [id, item]);
// oublie les vieux articles sortis du flux
const prune = (id, current) => sql("DELETE FROM jdr_rss_seen WHERE feedId = ? AND seenAt < ? AND item NOT IN (?)", [id, Date.now() - 90 * 864e5, current.length ? current : [""]]);

module.exports = { listFeeds, listActive, getFeed, addFeed, saveFeed, setEnabled, setPrimed, setResult, deleteFeed, seenItems, claim, markSeen, release, prune };
