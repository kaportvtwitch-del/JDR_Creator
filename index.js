process.on("uncaughtException", (err) => {
  console.log("❌ CRASH:", err);
});

process.on("unhandledRejection", (err) => {
  console.log("❌ PROMISE ERROR:", err);
});
const deployCommands = require("./src/utils/deployCommands");
const { Client, GatewayIntentBits, Partials, Collection } = require("discord.js");
const fs = require("fs");

const { wrap } = require("./src/utils/logs");
const { createLock, removeLock } = require("./src/utils/lock");

createLock();

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildExpressions,
    GatewayIntentBits.GuildModeration, GatewayIntentBits.GuildVoiceStates], // logs du serveur, vocaux temporaires
  partials: [Partials.GuildMember] // départ d'un membre que le bot n'avait pas en mémoire
});

client.commands = new Collection();

// Load commands
const commandFiles = fs.readdirSync("./src/commands/jdr");

for (const file of commandFiles) {
  const command = require(`./src/commands/jdr/${file}`);
  client.commands.set(command.data.name, wrap(command)); // wrap : actions notées dans le salon des logs
}

// Events
require("./src/events/ready")(client);
require("./src/events/interactionCreate")(client);
require("./src/utils/welcome").start(client);
require("./src/utils/serverLogs").start(client);
require("./src/utils/voiceHub").start(client);
require("./src/utils/scheduler")(client);
require("./src/web/server")(client); // panel web (actif si DISCORD_CLIENT_SECRET et WEB_SESSION_SECRET sont définis)

(async () => {
  // connexion d'abord : l'enregistrement des commandes peut être ralenti par Discord et n'a pas à retarder le bot
  await client.login(process.env.TOKEN);
  await deployCommands();
})();

// LOGS START
console.log("==================================");
console.log("🚀 BOT JDR STARTING");
console.log("PID:", process.pid);
console.log("TOKEN OK:", !!process.env.TOKEN);
console.log("CLIENT_ID:", process.env.CLIENT_ID);
console.log("==================================");

process.on("exit", removeLock);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    removeLock();
    process.exit();
  });
}