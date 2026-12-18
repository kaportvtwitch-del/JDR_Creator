const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const { isAllowed } = require("../../utils/permissions");
const { getGuildSettings } = require("../../database/guildSettingsRepository");
const { listStreamers } = require("../../database/twitchRepository");
const twitch = require("../../utils/twitch");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_twitch_liste")
    .setDescription("Streamers Twitch surveillés et réglages des notifications"),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }
    if (!(await isAllowed(interaction))) {
      return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
    }

    try {
      const gid = interaction.guild.id;
      const [rows, s] = await Promise.all([listStreamers(gid), getGuildSettings(gid)]);

      let list = rows.map(r => `• [${r.displayName}](https://twitch.tv/${r.login})`).join("\n") || "*Aucun streamer surveillé*";
      if (list.length > 3000) list = list.slice(0, 3000) + "\n…";

      const reglages = [
        `**Terme recherché** (titre ou tags) : ${s.twitchTerm ? `\`${s.twitchTerm}\`` : "⚠️ *non défini*"}`,
        `**Salon d’annonces** : ${s.generalChannelId ? `<#${s.generalChannelId}>` : "⚠️ *non défini*"}`,
        `**Catégorie** : Tabletop RPGs (JDR sur table)`,
        `**API Twitch** : ${twitch.isConfigured() ? "✅ configurée" : "⚠️ non configurée"}`
      ].join("\n");

      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setTitle("🎥 Surveillance Twitch")
            .setColor(0x9146ff)
            .setDescription(`${list}\n\n${reglages}`)
            .setFooter({ text: `${rows.length} streamer(s)` })
        ],
        ephemeral: true
      });
    } catch (err) {
      console.log(err);
      return interaction.reply({ content: "❌ Erreur lors de la lecture de la liste", ephemeral: true });
    }
  }
};
