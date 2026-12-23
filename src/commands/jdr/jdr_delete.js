const { SlashCommandBuilder } = require("discord.js");
const { deleteJdrPost } = require("../../utils/forum");
const { refreshMjRole, jdrMjIds } = require("../../utils/mjRole");
const { getJdr, deleteJdr } = require("../../database/jdrRepository");
const { isAllowed } = require("../../utils/permissions");
const { deleteJdrGroupRoles } = require("../../utils/groupRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_delete")
    .setDescription("Supprimer un JDR (Discord + DB)")
    .addStringOption(o =>
      o.setName("id")
        .setDescription("ID du JDR (category ID)")
        .setRequired(true)
    ),

  async execute(interaction) {
    if (!(await isAllowed(interaction))) {
      return interaction.reply({
        content: "⛔ Tu n’as pas la permission",
        ephemeral: true
      });
    }

    const id = interaction.options.getString("id");
    const guild = interaction.guild;

    const jdr = await getJdr(guild.id, id);

    if (!jdr) {
      return interaction.reply({
        content: "❌ JDR introuvable",
        ephemeral: true
      });
    }

    // la suppression peut dépasser les 3 s accordées par Discord
    await interaction.deferReply({ ephemeral: true });

    try {
      // MJ concernés, relevés avant la suppression du rôle « mj_… »
      const concerned = await jdrMjIds(guild, jdr);

      // ======================
      // 1. DELETE CHANNELS
      // ======================
      const category = guild.channels.cache.get(jdr.categoryId);

      if (category) {
        for (const ch of category.children.cache.values()) {
          await ch.delete().catch(() => {});
        }
        await category.delete().catch(() => {});
      }

      // ======================
      // 2. DELETE ROLES
      // ======================
      const playersRole = guild.roles.cache.get(jdr.playersRoleId);
      const mjRole = guild.roles.cache.get(jdr.mjRoleId);

      if (playersRole) await playersRole.delete().catch(() => {});
      if (mjRole) await mjRole.delete().catch(() => {});

      // rôles des groupes du JDR (avant la purge des groupes en base)
      await deleteJdrGroupRoles(guild, jdr.id);

      // sujet du forum des JDR
      await deleteJdrPost(guild, jdr.id);

      // ======================
      // 3. DELETE DATABASE
      // ======================
      await deleteJdr(guild.id, id);
      // rôle MJ automatique : retiré seulement à ceux qui ne sont plus MJ d'aucun autre JDR
      let mjWarning = "";
      for (const uid of concerned) mjWarning = (await refreshMjRole(guild, uid)) || mjWarning;

      return interaction.editReply(`🗑️ JDR **${jdr.name}** supprimé (Discord + DB)${mjWarning}`);

    } catch (err) {
      console.log(err);

      return interaction.editReply("❌ Erreur lors de la suppression complète");
    }
  }
};