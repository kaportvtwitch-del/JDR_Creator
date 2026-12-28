module.exports = (client) => {
  client.once("ready", () => {
    console.log(`[READY] Connecté en tant que ${client.user.tag}`);
    // transfert de serveur coupé par un redémarrage : il reprend là où il en était
    require("../utils/transfer").resumeAll(client).catch(err => console.log("[TRANSFERT]", err.message));
  });
};