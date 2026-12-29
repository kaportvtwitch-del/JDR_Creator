const db = require("./mysql");

// Tickets : réglages (jdr_ticket_cfg), tickets ouverts et fermés (jdr_tickets), conversations archivées (jdr_ticket_logs).
// statut : open, closing (archivage en cours) ou closed
let ready = null;
const ensure = () => ready || (ready = (async () => {
  await db.query("CREATE TABLE IF NOT EXISTS jdr_ticket_cfg (guildId VARCHAR(32) PRIMARY KEY, data MEDIUMTEXT NOT NULL, seq INT NOT NULL DEFAULT 0, channelId VARCHAR(32) NULL, messageId VARCHAR(32) NULL) DEFAULT CHARSET=utf8mb4");
  await db.query(`CREATE TABLE IF NOT EXISTS jdr_tickets (
    id INT AUTO_INCREMENT PRIMARY KEY, guildId VARCHAR(32) NOT NULL, num INT NOT NULL, userId VARCHAR(32) NOT NULL, userName VARCHAR(100) NOT NULL,
    subject VARCHAR(100) NOT NULL, title VARCHAR(100) NOT NULL, request TEXT NOT NULL, status VARCHAR(10) NOT NULL DEFAULT 'open', channelId VARCHAR(32) NULL, threadId VARCHAR(32) NULL,
    claimedBy VARCHAR(32) NULL, claimedName VARCHAR(100) NULL, createdAt BIGINT NOT NULL, closedAt BIGINT NULL, closedBy VARCHAR(32) NULL, closedName VARCHAR(100) NULL, reason VARCHAR(500) NOT NULL DEFAULT '',
    messages INT NULL, UNIQUE KEY (guildId, num), KEY (guildId, status, closedAt), KEY (channelId)
  ) DEFAULT CHARSET=utf8mb4`);
  await db.query("CREATE TABLE IF NOT EXISTS jdr_ticket_logs (ticketId INT PRIMARY KEY, data MEDIUMTEXT NOT NULL) DEFAULT CHARSET=utf8mb4");
  await db.query("UPDATE jdr_tickets SET status = 'open' WHERE status = 'closing'"); // archivage coupé par un redémarrage : à refermer
})().catch(e => { ready = null; throw e; }));
async function sql(q, p = []) { await ensure(); const [r] = await db.query(q, p); return r; }

// ---------- réglages ----------
async function getConfig(guildId) {
  const row = (await sql("SELECT * FROM jdr_ticket_cfg WHERE guildId = ?", [guildId]))[0];
  return { data: row ? JSON.parse(row.data) : null, channelId: row?.channelId || null, messageId: row?.messageId || null };
}
const saveConfig = (guildId, data) => sql("INSERT INTO jdr_ticket_cfg (guildId, data) VALUES (?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)", [guildId, JSON.stringify(data)]);
const setPublished = (guildId, channelId, messageId) => sql("UPDATE jdr_ticket_cfg SET channelId = ?, messageId = ? WHERE guildId = ?", [channelId, messageId, guildId]);
const allConfigs = async () => (await sql("SELECT guildId, data FROM jdr_ticket_cfg")).map(r => ({ guildId: r.guildId, data: JSON.parse(r.data) }));

// ---------- tickets ----------
async function create(t) {
  // compteur à part : un numéro n'est jamais réutilisé, même après la suppression d'archives
  const num = (await sql("UPDATE jdr_ticket_cfg SET seq = LAST_INSERT_ID(seq + 1) WHERE guildId = ?", [t.guildId])).insertId;
  const r = await sql("INSERT INTO jdr_tickets (guildId, num, userId, userName, subject, title, request, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [t.guildId, num, t.userId, t.userName.slice(0, 100), t.subject, t.title, t.request, Date.now()]);
  return get(t.guildId, r.insertId);
}
const get = async (guildId, id) => (await sql("SELECT * FROM jdr_tickets WHERE guildId = ? AND id = ?", [guildId, id]))[0] || null;
const byChannel = async (guildId, channelId) => (await sql("SELECT * FROM jdr_tickets WHERE guildId = ? AND channelId = ? AND status <> 'closed'", [guildId, channelId]))[0] || null;
const active = (guildId, userId = null) => sql(`SELECT * FROM jdr_tickets WHERE guildId = ? AND status <> 'closed'${userId ? " AND userId = ?" : ""} ORDER BY num`, userId ? [guildId, userId] : [guildId]);
const lastOpened = async (guildId, userId) => Number((await sql("SELECT MAX(createdAt) AS t FROM jdr_tickets WHERE guildId = ? AND userId = ?", [guildId, userId]))[0].t) || 0;
const setPlaces = (id, channelId, threadId) => sql("UPDATE jdr_tickets SET channelId = ?, threadId = ? WHERE id = ?", [channelId, threadId, id]);
const setClaim = (id, user) => sql("UPDATE jdr_tickets SET claimedBy = ?, claimedName = ? WHERE id = ?", [user?.id || null, user?.name.slice(0, 100) || null, id]);
// un seul archivage à la fois : false si un autre l'a déjà commencé
const startClosing = async (id) => (await sql("UPDATE jdr_tickets SET status = 'closing' WHERE id = ? AND status = 'open'", [id])).affectedRows === 1;
const reopen = (id) => sql("UPDATE jdr_tickets SET status = 'open' WHERE id = ? AND status = 'closing'", [id]);

// ferme le ticket et enregistre sa conversation, ensemble ou pas du tout ; log = null : conversation perdue (salon supprimé à la main)
async function close(id, { by, name, reason }, log) {
  await ensure();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    if (log) await conn.query("REPLACE INTO jdr_ticket_logs (ticketId, data) VALUES (?, ?)", [id, JSON.stringify(log)]);
    await conn.query("UPDATE jdr_tickets SET status = 'closed', closedAt = ?, closedBy = ?, closedName = ?, reason = ?, messages = ? WHERE id = ?",
      [Date.now(), by || null, name ? name.slice(0, 100) : null, reason || "", log ? log.main.length + log.staff.length : null, id]);
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
}

const PAGE = 20;
async function archives(guildId, q, page) {
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`, num = Number(q.replace(/^#/, "")) || 0;
  const where = `guildId = ? AND status = 'closed'${q ? " AND (num = ? OR userName LIKE ? OR userId = ? OR subject LIKE ? OR title LIKE ?)" : ""}`;
  const p = q ? [guildId, num, like, q, like, like] : [guildId];
  const [{ n }] = await sql(`SELECT COUNT(*) AS n FROM jdr_tickets WHERE ${where}`, p);
  return { total: n, pages: Math.max(1, Math.ceil(n / PAGE)), rows: await sql(`SELECT * FROM jdr_tickets WHERE ${where} ORDER BY closedAt DESC, id DESC LIMIT ? OFFSET ?`, [...p, PAGE, (page - 1) * PAGE]) };
}
async function getLog(id) {
  const row = (await sql("SELECT data FROM jdr_ticket_logs WHERE ticketId = ?", [id]))[0];
  return row ? JSON.parse(row.data) : null;
}
async function remove(id) {
  await sql("DELETE FROM jdr_ticket_logs WHERE ticketId = ?", [id]);
  await sql("DELETE FROM jdr_tickets WHERE id = ?", [id]);
}
async function purge(guildId, before) {
  for (const { id } of await sql("SELECT id FROM jdr_tickets WHERE guildId = ? AND status = 'closed' AND closedAt < ?", [guildId, before])) await remove(id);
}

module.exports = { getConfig, saveConfig, setPublished, allConfigs, create, get, byChannel, active, lastOpened, setPlaces, setClaim, startClosing, reopen, close, archives, getLog, remove, purge };
