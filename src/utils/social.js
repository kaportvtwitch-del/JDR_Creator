// Réseaux sociaux suivis (Admin › Réseaux sociaux du panel web). La lecture et l'envoi sont ceux des flux RSS (rss.js).
// YouTube publie un flux pour chaque chaîne. Instagram et TikTok n'en publient pas : il faut le lien RSS créé par un service comme RSS.app.
const { safeFetch, FetchError } = require("./safeFetch");

const NETWORKS = {
  youtube: { label: "YouTube", icon: "▶️", color: 0xff0000, text: "▶️ Nouvelle vidéo sur YouTube !" },
  instagram: { label: "Instagram", icon: "📸", color: 0xe1306c, text: "📸 Nouvelle publication sur Instagram !" },
  tiktok: { label: "TikTok", icon: "🎵", color: 0x25f4ee, text: "🎵 Nouvelle vidéo sur TikTok !" }
};
const has = (key) => Object.hasOwn(NETWORKS, key);

const YT_FEED = "https://www.youtube.com/feeds/videos.xml?channel_id=";
const YT_ID = /^UC[\w-]{22}$/;
const YT_HELP = "Sur YouTube, ouvre la chaîne, clique sur « …plus » puis « Partager la chaîne » et « Copier l’ID de la chaîne », et colle cet identifiant ici";
const isYoutube = (url) => { try { return /(^|\.)youtube\.com$/i.test(new URL(url).hostname); } catch { return false; } };

// identifiant, @pseudo ou lien d'une chaîne → adresse de son flux
async function youtubeFeed(raw) {
  if (YT_ID.test(raw)) return YT_FEED + raw;
  if (/^@[^\s/]+$/.test(raw)) raw = `https://www.youtube.com/${raw}`;
  if (!/^[a-z]+:/i.test(raw)) raw = `https://${raw}`;
  let u;
  try { u = new URL(raw); } catch { throw new FetchError("Colle le lien d’une chaîne YouTube, son @pseudo ou son identifiant"); }
  if (!isYoutube(u.href)) throw new FetchError("Colle le lien d’une chaîne YouTube, son @pseudo ou son identifiant");
  const direct = u.pathname === "/feeds/videos.xml" ? u.searchParams.get("channel_id") : /^\/channel\/([^/]+)/.exec(u.pathname)?.[1];
  if (YT_ID.test(direct || "")) return YT_FEED + direct;
  if (!/^\/(@[^/]+|c\/[^/]+|user\/[^/]+)/.test(u.pathname)) throw new FetchError("Ce lien n’est pas celui d’une chaîne YouTube");
  let page;
  try { page = await safeFetch(`https://www.youtube.com${u.pathname}`, { accept: "text/html", max: 6e6 }); }
  catch (e) { throw new FetchError(/« 404 »/.test(e.message) ? "Chaîne YouTube introuvable : vérifie le lien" : `YouTube n’a pas donné la page de la chaîne. ${YT_HELP}`); }
  // d'abord les balises propres à la chaîne : la page cite aussi d'autres chaînes
  const id = /<link[^>]+rel="canonical"[^>]+\/channel\/(UC[\w-]{22})"/.exec(page.text)?.[1] || /<meta[^>]+itemprop="(?:identifier|channelId)"[^>]+content="(UC[\w-]{22})"/.exec(page.text)?.[1]
    || /"externalId":"(UC[\w-]{22})"/.exec(page.text)?.[1] || /feeds\/videos\.xml\?channel_id=(UC[\w-]{22})/.exec(page.text)?.[1];
  if (!id) throw new FetchError(`Impossible de trouver l’identifiant de cette chaîne. ${YT_HELP}`);
  return YT_FEED + id;
}

// adresse à lire pour ce réseau
async function feedUrl(network, raw) {
  raw = String(raw || "").trim();
  if (!raw || raw.length > 500) throw new FetchError("Colle l’adresse du compte à suivre");
  if (network === "youtube") return youtubeFeed(raw);
  if (!/^[a-z]+:/i.test(raw)) raw = `https://${raw}`;
  let host = "";
  try { host = new URL(raw).hostname; } catch { throw new FetchError("Adresse invalide"); }
  if (/(^|\.)(instagram|tiktok)\.com$/i.test(host)) throw new FetchError(`${NETWORKS[network].label} ne permet pas à un bot de lire un compte directement : colle le lien RSS créé pour ce compte par un service comme RSS.app`);
  return raw;
}

module.exports = { NETWORKS, has, isYoutube, feedUrl };
