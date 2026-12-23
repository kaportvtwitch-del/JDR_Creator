const { refreshAllCalendars } = require("./calendar");
const { checkReminders, checkSessionStarts } = require("./reminders");
const { checkTwitch } = require("./twitch");
const TWITCH = require("../config/twitch");
const { refreshAllJdrLists } = require("./jdrList");
const { syncCategoryNames } = require("./categoryName");
const { checkPlanning } = require("./weekPlanning");

// Branché dans index.js : require("./src/utils/scheduler")(client);
module.exports = (client) => {
  client.once("ready", () => {
    // Calendrier : mise à jour forcée au démarrage puis chaque heure (message supprimé, changement de mois…)
    refreshAllCalendars(client);
    setInterval(() => refreshAllCalendars(client), 60 * 60 * 1000);

    // Chaque minute : rappels de sessions + liste des JDR (mise à jour seulement si le contenu a changé)
    let running = false;
    setInterval(async () => {
      if (running) return;
      running = true;
      try {
        await checkReminders(client);
        await checkSessionStarts(client);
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
  });
};
