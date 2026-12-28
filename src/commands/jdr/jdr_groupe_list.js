const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { listGroups } = require("../../database/groupRepository");
const { canRunJdr } = require("../../utils/sessionUtils");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_groupe_list")
    .setDescription("Groupes d’un JDR et leurs joueurs")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true)),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const jdr = await getJdr(interaction.guild.id, interaction.options.getString("jdr"));
      if (!jdr) return interaction.editReply("❌ JDR introuvable");

      if (!(await canRunJdr(interaction, jdr))) return interaction.editReply("⛔ Tu n’es pas MJ de ce JDR");

      const groups = await listGroups(jdr.id);
      if (!groups.length) {
        return interaction.editReply(`ℹ️ **${jdr.name}** n’a pas de groupe : les sessions concernent tous les joueurs.`);
      }

      const lines = groups.map(g =>
        `👥 **${g.name}** (${g.members.length})${g.roleId ? ` · <@&${g.roleId}>` : ""}${g.textChannelId ? ` · <#${g.textChannelId}>` : ""}${g.voiceChannelId ? ` · <#${g.voiceChannelId}>` : ""}${g.threadId ? ` · <#${g.threadId}>` : ""}\n` + (g.members.length ? g.members.map(u => `<@${u}>`).join(" ") : "*aucun joueur*")
      );

      return interaction.editReply({
        content: `**${jdr.name}** — groupes :\n\n${lines.join("\n\n")}`.slice(0, 1900),
        allowedMentions: { parse: [] }
      });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la lecture des groupes");
    }
  }
};
