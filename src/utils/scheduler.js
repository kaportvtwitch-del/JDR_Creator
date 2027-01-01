const { refreshAllCalendars } = require("./calendar");
const { checkReminders, checkSessionStarts } = require("./reminders");
const { checkEventReminders } = require("./discordEvents");
const { checkTwitch } = require("./twitch");
const TWITCH = require("../config/twitch");
const { refreshAllJdrLists } = require("./jdrList");
const { syncCategoryNames } = require("./categoryName");
const { checkPlanning } = require("./weekPlanning");
const { purgeArchives } = require("./tickets");
const { checkRss, POLL_MS: RSS_MS } = require("./rss");

// Branché dans index.js : require("./src/utils/scheduler")(client);
module.exports = (client) => {
  client.once("ready", () => {
    // Calendrier : mise à jour forcée au démarrage puis chaque heure (message supprimé, changement de mois…)
    refreshAllCalendars(client);
    setInterval(() => refreshAllCalendars(client), 60 * 60 * 1000);

    // Tickets : les archives trop anciennes sont effacées (au démarrage puis chaque heure)
    const purge = () => purgeArchives().catch(err => console.log("[TICKET]", err.message));
    purge();
    setInterval(purge, 60 * 60 * 1000);

    // Fiches des MJ : sujet du forum gardé ouvert et à jour (au démarrage puis chaque heure)
    const mjs = () => require("./mjCards").refreshAll(client).catch(err => console.log("[FICHE MJ]", err.message));
    mjs();
    setInterval(mjs, 60 * 60 * 1000);

    // Chaque minute : rappels de sessions + liste des JDR (mise à jour seulement si le contenu a changé)
    let running = false;
    setInterval(async () => {
      if (running) return;
      running = true;
      try {
        await checkReminders(client);
        await checkSessionStarts(client);
        await checkEventReminders(client).catch(err => console.log("[EVENEMENT]", err.message));
        await refreshAllJdrLists(client);
        await refreshAllCalendars(client, { onlyIfChanged: true });
        await syncCategoryNames(client);
        await checkPlanning(client);
      } catch (err) {
        console.log("[REMINDER] erreur :", err.message);
      } finally {
        running = false;
      }
    }, 60 * 1000);

    // Twitch : un live JDR (catégorie + terme) est annoncé une seule fois
    let twitchRunning = false;
    setInterval(async () => {
      if (twitchRunning) return;
      twitchRunning = true;
      try {
        await checkTwitch(client);
      } catch (err) {
        console.log("[TWITCH] erreur :", err.message);
      } finally {
        twitchRunning = false;
      }
    }, TWITCH.POLL_MS);

    // Flux RSS : chaque nouvel article est annoncé une seule fois
    let rssRunning = false;
    const rss = async () => {
      if (rssRunning) return;
      rssRunning = true;
      try {
        await checkRss(client);
      } catch (err) {
        console.log("[RSS] erreur :", err.message);
      } finally {
        rssRunning = false;
      }
    };
    setTimeout(rss, 60 * 1000);
    setInterval(rss, RSS_MS);
  });
};
