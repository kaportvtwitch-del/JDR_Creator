const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { syncAccessRoles } = require("../../utils/accessRoles");
const { addSpecRole } = require("../../database/specRepository");
const { applySpecRole } = require("../../utils/specRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_spec_add")
    .setDescription("Rôle spectateur : peut lire les salons des JDR et se connecter aux vocaux (admin)")
    .addRoleOption(o =>
      o.setName("role").setDescription("Rôle spectateur (ex : le rôle obtenu après validation du règlement)").setRequired(true)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    if (!isAdmin(interaction)) {
      return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });
    }

    const guild = interaction.guild;
    const role = interaction.options.getRole("role");

    // @everyone rendrait tous les JDR publics
    if (role.id === guild.id) {
      return interaction.reply({
        content: "❌ @everyone ne peut pas être spectateur (les JDR deviendraient visibles de tous). Choisis le rôle donné après validation du règlement.",
        ephemeral: true
      });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      await addSpecRole(guild.id, role.id);
      const r = await applySpecRole(guild, role.id);
      await syncAccessRoles(guild, [role.id]); // si ce rôle est aussi staff / modo / gestionnaire

      let text = `✅ **${role.name}** ajouté aux rôles spectateurs\n` +
        `👁️ Lecture des salons et connexion aux vocaux pour les nouveaux JDR`;

      text += r.jdrs
        ? `\n🔄 ${r.jdrs} JDR existant(s) mis à jour (${r.channels - r.failed}/${r.channels} salons et catégories)`
        : "\nℹ️ Aucun JDR existant à mettre à jour";

      if (r.failed) text += `\n⚠️ ${r.failed} salon(s) non modifié(s) : vérifie que le bot a la permission « Gérer les salons » / « Gérer les rôles »`;

      return interaction.editReply(text);
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de l’ajout du rôle spectateur");
    }
  }
};
