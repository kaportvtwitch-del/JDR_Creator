const { refreshAllCalendars } = require("./calendar");
const { checkReminders } = require("./reminders");
const { refreshAllJdrLists } = require("./jdrList");

// Branché dans index.js : require("./src/utils/scheduler")(client);
module.exports = (client) => {
  client.once("ready", () => {
    // Calendrier : au démarrage puis toutes les heures (changement de mois, sessions passées)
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
      } catch (err) {
        console.log("[REMINDER] erreur :", err.message);
      } finally {
        running = false;
      }
    }, 60 * 1000);
  });
};
