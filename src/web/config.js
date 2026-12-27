// ==================================================
// Configuration du panel web (variables d'environnement)
//   DISCORD_CLIENT_SECRET : « Client Secret » de l'application Discord (OAuth2)
//   WEB_SESSION_SECRET    : longue chaîne aléatoire (signe les cookies de connexion)
//   WEB_BASE_URL          : adresse publique du panel (défaut : https://jdrcreate.heritagedesmj.fr)
//   CLIENT_ID             : déjà utilisé par le bot
//   PORT                  : fourni par Hostinger
// Sans les deux premières variables le panel reste désactivé et le bot fonctionne comme avant.
// ==================================================
const BASE_URL = (process.env.WEB_BASE_URL || "https://jdrcreate.heritagedesmj.fr").replace(/\/+$/, "");

if (process.env.WEB_SESSION_SECRET && process.env.WEB_SESSION_SECRET.length < 32) {
  console.log("[WEB] ⚠️ WEB_SESSION_SECRET est trop court (32 caractères minimum conseillés) : les connexions pourraient être falsifiées");
}

module.exports = {
  BASE_URL,
  PORT: Number(process.env.PORT) || 3000,
  CLIENT_ID: process.env.CLIENT_ID,
  CLIENT_SECRET: process.env.DISCORD_CLIENT_SECRET,
  SESSION_SECRET: process.env.WEB_SESSION_SECRET,
  SECURE: BASE_URL.startsWith("https://"),
  SESSION_DAYS: 7,
  enabled: !!(process.env.DISCORD_CLIENT_SECRET && process.env.WEB_SESSION_SECRET && process.env.CLIENT_ID)
};
