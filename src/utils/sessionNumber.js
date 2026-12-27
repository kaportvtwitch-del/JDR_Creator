// Numéro de session (« Session 48 »), compté par JDR ou, s'il a des groupes, par groupe.
// À ne pas confondre avec la référence #id, unique sur tout le bot et utilisée par les commandes.
const db = require("../database/mysql");
const { listGroups, ensureGroupSchema } = require("../database/groupRepository");

const MAX = 9999;
const INVALID = `❌ N° de session invalide (nombre entier de 0 à ${MAX})`;
const isValid = (n) => Number.isInteger(n) && n >= 0 && n <= MAX;

// « Session 48 — Titre » ; le titre seul sans numéro, ou s'il le contient déjà (« Session 48 : le siège »)
function sessionName({ num, title }) {
  const t = String(title || "");
  if (num === null || num === undefined) return t;
  if (new RegExp(`\\bsession\\s*(?:n°|#)?\\s*${num}(?!\\d)`, "i").test(t)) return t;
  return `Session ${num}${t ? ` — ${t}` : ""}`;
}

// sessions d'un JDR, de la plus ancienne à la plus récente
async function rowsOf(jdrId) {
  await ensureGroupSchema(); // colonnes groupId et num
  const [rows] = await db.execute(
    "SELECT id, groupId, num, startTs, durationMin FROM jdr_sessions WHERE jdrId = ? ORDER BY startTs ASC, id ASC", [jdrId]);
  return rows.map(r => ({ ...r, groupId: Number(r.groupId) || 0, end: Number(r.startTs) + Number(r.durationMin) * 60000 }));
}

// numéro à proposer : celui qui suit la dernière session numérotée ou un sondage en cours
function nextFrom(rows, pollNums = []) {
  const last = rows.filter(r => r.num !== null && r.num !== undefined).at(-1);
  const known = [...(last ? [Number(last.num)] : []), ...pollNums];
  return Math.min(MAX, known.length ? Math.max(...known) + 1 : rows.length + 1);
}
async function nextNumber(jdrId, groupId = null) {
  const [rows, polls] = await Promise.all([rowsOf(jdrId), require("./sondage").openNumbers(jdrId, groupId)]);
  return nextFrom(rows.filter(r => r.groupId === (Number(groupId) || 0)), polls);
}

// sessions déjà jouées : n° de la dernière terminée ; à défaut celles d'avant la première prévue ; à défaut on compte
function playedFrom(rows, now) {
  const ended = rows.filter(r => r.end <= now);
  const has = (r) => r && r.num !== null && r.num !== undefined;
  if (has(ended.at(-1))) return Number(ended.at(-1).num);
  const first = rows.find(r => r.end > now && has(r));
  return first ? Math.max(0, Number(first.num) - 1) : ended.length;
}

// une ligne par groupe (id 0 = tous les joueurs), ou une seule si le JDR n'a pas de groupe
async function played(jdrId) {
  const [rows, groups] = await Promise.all([rowsOf(jdrId), listGroups(jdrId)]);
  const now = Date.now();
  const line = (id, name) => ({ id, name, n: playedFrom(rows.filter(r => r.groupId === id), now) });
  if (!groups.length) return [line(0, null)];
  const list = groups.map(g => line(Number(g.id), g.name));
  if (rows.some(r => !r.groupId)) list.push(line(0, "Tous les joueurs"));
  return list;
}
const playedText = (list) => list.map(l => l.name ? `${l.name} : **${l.n}**` : `**${l.n}**`).join("\n").slice(0, 1024);

// session déjà commencée qui porte ce numéro (pour lui rattacher un résumé)
async function findByNumber(jdrId, groupId, num) {
  const rows = await rowsOf(jdrId);
  return rows.filter(r => r.groupId === (Number(groupId) || 0) && r.num !== null && Number(r.num) === num && Number(r.startTs) <= Date.now()).at(-1) || null;
}

module.exports = { isValid, INVALID, sessionName, nextFrom, nextNumber, playedFrom, played, playedText, findByNumber };
