const { SlashCommandBuilder } = require("discord.js");
const { isAllowed } = require("../../utils/permissions");
const { getGuildSettings } = require("../../database/guildSettingsRepository");
const { addStreamer, listStreamers } = require("../../database/twitchRepository");
const twitch = require("../../utils/twitch");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_twitch_add")
    .setDescription("Ajoute un streamer Twitch à surveiller (pseudo ou lien de la chaîne)")
    .addStringOption(o =>
      o.setName("streamer").setDescription("Pseudo Twitch ou lien de la chaîne").setRequired(true).setMaxLength(100)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }
    if (!(await isAllowed(interaction))) {
      return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      if (!twitch.isConfigured()) {
        return interaction.editReply(
          "⚠️ Twitch n’est pas configuré sur le bot : ajoute les variables `TWITCH_CLIENT_ID` et " +
          "`TWITCH_CLIENT_SECRET` (voir SESSIONS.md), puis redémarre le bot."
        );
      }

      const login = twitch.parseStreamer(interaction.options.getString("streamer"));
      if (!login) return interaction.editReply("❌ Pseudo ou lien Twitch invalide (ex : `pseudo` ou `https://twitch.tv/pseudo`)");

      const gid = interaction.guild.id;
      if ((await listStreamers(gid)).some(s => s.login === login)) {
        return interaction.editReply(`ℹ️ **${login}** est déjà surveillé`);
      }

      let user;
      try {
        user = await twitch.lookupUser(login);
      } catch (err) {
        console.log(err);
        return interaction.editReply("❌ Impossible de joindre Twitch pour le moment, réessaie dans un instant");
      }
      if (!user) return interaction.editReply(`❌ Aucune chaîne Twitch nommée **${login}**`);

      await addStreamer(gid, {
        login: user.login,
        displayName: user.display_name || user.login,
        twitchId: user.id,
        addedBy: interaction.user.id
      });

      const s = await getGuildSettings(gid);
      const warnings = [];
      if (!s.twitchTerm) warnings.push("⚠️ Aucun terme défini : utilise `/jdr_twitch_terme`");
      if (!s.generalChannelId) warnings.push("⚠️ Aucun salon d’annonces général : utilise `/jdr_annonce`");

      return interaction.editReply(
        `✅ **${user.display_name || user.login}** est maintenant surveillé (https://twitch.tv/${user.login})` +
        (warnings.length ? `\n${warnings.join("\n")}` : "")
      );
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de l’ajout du streamer");
    }
  }
};
