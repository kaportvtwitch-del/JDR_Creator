const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { getAllJdr } = require("../../database/jdrRepository");

// Donne à chaque rôle MJ le droit « Gérer les permissions » sur la catégorie (et les salons) de son JDR, et nulle part ailleurs.
// Les nouveaux JDR l'ont dès leur création (create.js) ; cette commande met à niveau les JDR déjà existants.
const P = PermissionFlagsBits;
const list = (names) => names.slice(0, 15).join(", ") + (names.length > 15 ? ` … (+${names.length - 15})` : "");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_mj_perms")
    .setDescription("Donner aux MJ la gestion des permissions dans la catégorie de leur JDR (admin)"),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }
    if (!isAdmin(interaction)) {
      return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;

      if (!guild.members.me?.permissions.has(P.ManageRoles)) {
        return interaction.editReply("❌ Le bot a besoin du droit **Gérer les rôles** pour accorder ce droit aux MJ.");
      }

      await guild.channels.fetch(); // tous les salons en cache
      const jdrs = await getAllJdr(guild.id);

      let done = 0, already = 0;
      const missing = [], failed = [];

      for (const jdr of jdrs) {
        const category = guild.channels.cache.get(jdr.categoryId || jdr.id);
        if (!category || !guild.roles.cache.has(jdr.mjRoleId)) { missing.push(jdr.name); continue; }

        try {
          const targets = [category, ...guild.channels.cache.filter(c => c.parentId === category.id).values()];
          let changed = false;

          for (const ch of targets) {
            const cur = ch.permissionOverwrites.cache.get(jdr.mjRoleId);
            if (cur?.allow.has(P.ManageRoles)) continue;
            await ch.permissionOverwrites.edit(jdr.mjRoleId, { ManageRoles: true }, { reason: `Gestion des permissions donnée aux MJ de « ${jdr.name} »` });
            changed = true;
          }
          if (changed) done++; else already++;
        } catch (err) {
          console.log("[MJ_PERMS]", jdr.name, err);
          failed.push(jdr.name);
        }
      }

      const lines = [`✅ **${done}** JDR mis à jour · ${already} déjà à jour`];
      if (missing.length) lines.push(`⚠️ Catégorie ou rôle MJ introuvable : ${list(missing)}`);
      if (failed.length) lines.push(`❌ Échec (droits du bot, position de son rôle ?) : ${list(failed)}`);
      return interaction.editReply(lines.join("\n"));
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la mise à jour des permissions");
    }
  }
};
