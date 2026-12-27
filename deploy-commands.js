// npm run deploy : enregistre les commandes sur Discord sans lancer le bot (index.js le fait aussi à chaque démarrage)
require("./src/utils/deployCommands")().then(() => process.exit());
