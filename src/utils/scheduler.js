const { refreshAllCalendars } = require("./calendar");
const { checkReminders } = require("./reminders");
const { refreshAllJdrLists } = require("./jdrList");
const { syncCategoryNames } = require("./categoryName");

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
        await refreshAllJdrLists(client);
        await refreshAllCalendars(client, { onlyIfChanged: true });
        await syncCategoryNames(client);
      } catch (err) {
        console.log("[REMINDER] erreur :", err.message);
      } finally {
        running = false;
      }
    }, 60 * 1000);
  });
};
