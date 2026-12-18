const crypto = require("crypto");
const DEFAULTS = require("../config/styles");
const {
  getStyleRows, insertStyle, deleteStyleRow, jdrsUsingStyle, clearStyleFromJdrs
} = require("../database/styleRepository");
const { getGuildSettings, markStylesSeeded } = require("../database/guildSettingsRepository");

const MAX_STYLES = 24; // 25 options max dans une liste déroulante Discord, dont « Aucun style »

const strip = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const slug = (s) => strip(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
const norm = (s) => strip(String(s)).toLowerCase().trim();

function hslToInt(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  const to = (x) => Math.round(x * 255);
  return (to(f(0)) << 16) | (to(f(8)) << 8) | to(f(4));
}

const colorFor = (key) =>
  hslToInt(parseInt(crypto.createHash("md5").update(key).digest("hex").slice(0, 4), 16) % 360, 0.55, 0.55);

// Un seul émoji (ou drapeau / touche), pas de texte
function isSingleEmoji(input) {
  const s = String(input || "").trim();
  if (!s || s.length > 16) return false;

  const parts = [...new Intl.Segmenter("fr", { granularity: "grapheme" }).segment(s)];
  if (parts.length !== 1) return false;

  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s) || /^[0-9#*]\uFE0F?\u20E3$/u.test(s);
}

// Liste des styles du serveur (installe les styles par défaut la toute première fois)
async function getStyles(guildId) {
  const settings = await getGuildSettings(guildId);

  if (!Number(settings.stylesSeeded)) {
    for (const s of DEFAULTS) await insertStyle(guildId, s);
    await markStylesSeeded(guildId);
  }

  return getStyleRows(guildId);
}

// Retrouve un style par clé ou par nom (accents/majuscules ignorés)
function findStyle(styles, input) {
  if (!input) return null;
  const q = norm(input);
  return styles.find(s => s.key === q || norm(s.label) === q || slug(s.label) === slug(q)) || null;
}

async function addStyle(guildId, emojiRaw, nameRaw) {
  const emoji = String(emojiRaw || "").trim();
  const label = String(nameRaw || "").replace(/\s+/g, " ").trim();

  if (!isSingleEmoji(emoji)) {
    return { ok: false, error: "❌ L’émote doit être **un seul émoji** standard (les émojis personnalisés du serveur ne peuvent pas apparaître dans un nom de catégorie)." };
  }
  if (label.length < 2 || label.length > 30) return { ok: false, error: "❌ Le nom doit faire entre 2 et 30 caractères" };
  if (/[<>@#`*_~|]/.test(label)) return { ok: false, error: "❌ Le nom ne peut pas contenir de mention ni de mise en forme" };

  const styles = await getStyles(guildId);
  if (styles.length >= MAX_STYLES) return { ok: false, error: `❌ Limite de ${MAX_STYLES} styles atteinte : supprime-en un d’abord` };

  const key = slug(label) || `style-${crypto.randomBytes(3).toString("hex")}`;
  if (key === "none" || findStyle(styles, label)) return { ok: false, error: "❌ Un style portant ce nom existe déjà" };

  const style = { key, label, emoji, color: colorFor(key) };
  if (!(await insertStyle(guildId, style))) return { ok: false, error: "❌ Un style portant ce nom existe déjà" };

  return { ok: true, style };
}

// Supprime le style ; les JDR qui l'utilisaient repassent « sans style » (renvoyés pour renommer leurs catégories)
async function removeStyle(guildId, input) {
  const styles = await getStyles(guildId);
  const style = findStyle(styles, input);
  if (!style) return { ok: false, error: "❌ Style introuvable (voir `/jdr_style_liste`)" };

  const jdrIds = await jdrsUsingStyle(guildId, style.key);
  await clearStyleFromJdrs(guildId, style.key);
  await deleteStyleRow(guildId, style.key);

  return { ok: true, style, jdrIds };
}

module.exports = { MAX_STYLES, getStyles, findStyle, addStyle, removeStyle, isSingleEmoji, slug };
