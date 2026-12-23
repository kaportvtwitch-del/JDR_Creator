// Fabrique les commandes /jdr_staff_* et /jdr_modo_* (mêmes règles, seul le type change)
const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("./permissions");
const { getKindRoles, addKindRole, delKindRole } = require("../database/accessRepository");
const { syncAccessRoles, revokeAccessRole, syncNote } = require("./accessRoles");

const LABELS = { staff: "staff", modo: "modérateur" };

function guard(interaction) {
  if (!interaction.guild) return "❌ Commande utilisable sur un serveur uniquement";
  if (!isAdmin(interaction)) return "⛔ Admin uniquement";
  return null;
}

function accessCommand(kind, action) {
  const label = LABELS[kind];
  const data = new SlashCommandBuilder().setName(`jdr_${kind}_${action}`);

  if (action === "list") data.setDescription(`Liste des rôles ${label} (admin)`);
  else {
    data.setDescription(action === "add"
      ? `Ajouter un rôle ${label} : accès aux salons des JDR (admin)`
      : `Retirer un rôle ${label} (admin)`);
    data.addRoleOption(o => o.setName("role").setDescription(`Rôle ${label}`).setRequired(true));
  }

  return {
    data,
    async execute(interaction) {
      const denied = guard(interaction);
      if (denied) return interaction.reply({ content: denied, ephemeral: true });

      await interaction.deferReply({ ephemeral: true });

      try {
        const guild = interaction.guild;

        if (action === "list") {
          const roles = await getKindRoles(guild.id, kind);
          return interaction.editReply(roles.length
            ? `📜 Rôles ${label} :\n${roles.map(id => `<@&${id}>`).join("\n")}`
            : `❌ Aucun rôle ${label} défini`);
        }

        const role = interaction.options.getRole("role");
        if (role.id === guild.id) return interaction.editReply("❌ @everyone ne peut pas être choisi (les JDR deviendraient publics)");

        if (action === "add") {
          await addKindRole(guild.id, role.id, kind);
          const r = await syncAccessRoles(guild, [role.id]);
          return interaction.editReply(`✅ **${role.name}** ajouté aux rôles ${label}${syncNote(r)}`);
        }

        await delKindRole(guild.id, role.id, kind);
        const r = await revokeAccessRole(guild, role.id);
        return interaction.editReply(
          `✅ **${role.name}** retiré des rôles ${label}` +
          (r.kept ? "\nℹ️ Il garde l’accès aux salons : il est aussi dans une autre liste (gestionnaire, staff ou modo)" : syncNote(r))
        );
      } catch (err) {
        console.log(err);
        return interaction.editReply(`❌ Erreur sur les rôles ${label}`);
      }
    }
  };
}

module.exports = { accessCommand };
