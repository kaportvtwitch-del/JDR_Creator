const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require("discord.js");

const { getAllJdr } = require("../../database/jdrRepository");
const { isAllowed } = require("../../utils/permissions");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_list")
    .setDescription("Liste des JDR du serveur"),

  async execute(interaction) {

    if (!(await isAllowed(interaction))) {
      return interaction.reply({
        content: "⛔ Tu n’as pas la permission",
        ephemeral: true
      });
    }

    const jdrs = await getAllJdr(interaction.guild.id);

    if (!jdrs.length) {
      return interaction.reply({
        content: "❌ Aucun JDR trouvé",
        ephemeral: true
      });
    }

    const embed = new EmbedBuilder()
      .setTitle("📜 **__Liste des JDR__**")
      .setColor(0x00AEFF)
      .setDescription("🗑️ vous pouvez supprimer un JDR en cliquant dessus !");

    // Discord accepte 5 lignes de 5 boutons : un JDR par ligne tant que ça tient, puis 5 par ligne
    const MAX = 25;
    const perRow = jdrs.length > 5 ? 5 : 1;
    const shown = jdrs.slice(0, MAX);
    const rows = [];

    for (let i = 0; i < shown.length; i += perRow) {
      rows.push(new ActionRowBuilder().addComponents(shown.slice(i, i + perRow).map(jdr => {
        const safeName = jdr.name.length > 50
          ? jdr.name.slice(0, 47) + "..."
          : jdr.name;

        return new ButtonBuilder()
          .setCustomId(`delete_jdr_${jdr.id}`)
          .setLabel(`🗑 ${safeName}`)
          .setStyle(ButtonStyle.Danger);
      })));
    }

    if (jdrs.length > MAX) {
      embed.setFooter({ text: `${jdrs.length - MAX} autre(s) JDR non affiché(s) : utilise le panel, Gestion → Supprimer un JDR` });
    }

    return interaction.reply({
      embeds: [embed],
      components: rows,
      ephemeral: true
    });
  }
};