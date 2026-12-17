const { SlashCommandBuilder } = require("discord.js");
const { isAllowed } = require("../../utils/permissions");
const { buildMain } = require("../../panels/mainPanel");
const { cid, button, row, embed, ButtonStyle } = require("../../panels/panelCore");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_panel")
    .setDescription("Ouvre le panel JDR (boutons et menus)")
    .addBooleanOption(o =>
      o.setName("publier").setDescription("Staff : publier un bouton d'ouverture dans ce salon")
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    try {
      if (interaction.options.getBoolean("publier") === true) {
        if (!(await isAllowed(interaction))) {
          return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
        }

        await interaction.channel.send({
          embeds: [embed("🎲 Panel JDR", "Clique sur le bouton pour ouvrir ton panel (visible par toi seul).")],
          components: [row(button(cid("open"), "🎲 Ouvrir le panel JDR", ButtonStyle.Primary))]
        });

        return interaction.reply({ content: "✅ Bouton publié dans ce salon", ephemeral: true });
      }

      return interaction.reply({ ...(await buildMain(interaction)), ephemeral: true });

    } catch (err) {
      console.log(err);
      if (!interaction.replied && !interaction.deferred) {
        return interaction.reply({ content: "❌ Erreur lors de l’ouverture du panel", ephemeral: true });
      }
    }
  }
};
