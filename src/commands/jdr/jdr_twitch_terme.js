const { SlashCommandBuilder } = require("discord.js");
const { isAllowed } = require("../../utils/permissions");
const { getGuildSettings, setTwitchTerm } = require("../../database/guildSettingsRepository");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_twitch_terme")
    .setDescription("Terme à trouver dans le titre ou les tags du live (sans option : affiche l'actuel)")
    .addStringOption(o =>
      o.setName("terme").setDescription("Nouveau terme (« - » pour désactiver les notifications)").setMaxLength(50)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }
    if (!(await isAllowed(interaction))) {
      return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
    }

    try {
      const gid = interaction.guild.id;
      const input = interaction.options.getString("terme");

      if (input === null) {
        const s = await getGuildSettings(gid);
        return interaction.reply({
          content: s.twitchTerm
            ? `🔎 Terme actuel : \`${s.twitchTerm}\` (cherché dans le titre ou les tags du live)`
            : "🔎 Aucun terme défini : aucune notification Twitch n’est envoyée. Utilise `/jdr_twitch_terme terme:...`",
          ephemeral: true
        });
      }

      const term = input.trim();

      if (term === "-") {
        await setTwitchTerm(gid, null);
        return interaction.reply({ content: "🔕 Terme supprimé : les notifications Twitch sont désactivées", ephemeral: true });
      }
      if (term.length < 2) return interaction.reply({ content: "❌ Le terme doit faire au moins 2 caractères", ephemeral: true });

      await setTwitchTerm(gid, term);
      return interaction.reply({
        content: `✅ Terme défini : \`${term}\`\nUn live est annoncé s’il est dans la catégorie **Tabletop RPGs** et que ce terme figure dans son titre ou ses tags.`,
        ephemeral: true
      });
    } catch (err) {
      console.log(err);
      return interaction.reply({ content: "❌ Erreur lors de la mise à jour du terme", ephemeral: true });
    }
  }
};
