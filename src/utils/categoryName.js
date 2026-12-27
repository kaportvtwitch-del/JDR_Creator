const { getStyles } = require("./styles");
const { NO_STYLE } = require("../config/styleDefaults");
const { getAllJdr } = require("../database/jdrRepository");
const { getProfile, getProfilesByGuild } = require("../database/profileRepository");

const MAX_LEN = 100;
const COOLDOWN_MS = 15 * 60 * 1000;
const lastTry = new Map();

function emojiFor(styles, styleKey) {
  return (styles.find(s => s.key === styleKey) || NO_STYLE).emoji;
}

// ╣🧙╠═╣NOM DU JDR ╠═══
function decorate(name, emoji) {
  const prefix = `╣${emoji}╠═╣`;
  const suffix = " ╠═══";
  const room = MAX_LEN - prefix.length - suffix.length;
  return prefix + name.toUpperCase().slice(0, room) + suffix;
}

// Discord limite le renommage d'un salon (2 par 10 min) : on n'attend jamais plus de 8 s
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("délai dépassé (limite Discord)")), ms))
  ]);
}

async function renameCategory(guild, jdr, styleKey, styles) {
  const category = guild.channels.cache.get(jdr.categoryId || jdr.id);
  if (!category) return { ok: false, reason: "introuvable" };

  styles = styles || await getStyles(guild.id);
  const wanted = decorate(jdr.name, emojiFor(styles, styleKey));
  if (category.name === wanted) return { ok: true, changed: false };

  try {
    await withTimeout(category.setName(wanted), 8000);
    return { ok: true, changed: true };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

// Applique le décor correspondant au style actuel du JDR
async function applyCategoryName(guild, jdr) {
  const profile = await getProfile(jdr.id);
  return renameCategory(guild, jdr, profile?.style);
}

// Décore les catégories encore « brutes » (JDR créés avant cette fonction ou tout juste créés).
// Une catégorie déjà renommée (par le bot ou à la main) n'est jamais touchée ici.
async function syncCategoryNames(client) {
  for (const guild of client.guilds.cache.values()) {
    try {
      // seulement les catégories encore brutes : la plupart du temps il n'y en a aucune, donc rien d'autre à lire
      const jdrs = (await getAllJdr(guild.id)).filter(j => guild.channels.cache.get(j.categoryId || j.id)?.name === j.name);
      if (!jdrs.length) continue;

      const profiles = await getProfilesByGuild(guild.id);
      const styles = await getStyles(guild.id);

      for (const j of jdrs) {
        if (Date.now() - (lastTry.get(j.id) || 0) < COOLDOWN_MS) continue;
        lastTry.set(j.id, Date.now());

        await renameCategory(guild, j, profiles.get(j.id)?.style, styles);
      }
    } catch (err) {
      console.log("[CATEGORIE] synchronisation impossible :", err.message);
    }
  }
}

module.exports = { decorate, emojiFor, renameCategory, applyCategoryName, syncCategoryNames };
