// Fabrique les commandes /jdr_mjrole_add, _del et _list (rôle MJ automatique, un seul par serveur)
const { SlashCommandBuilder } = require("discord.js");
const { isAdmin } = require("./permissions");
const { getKindRoles, addKindRole, delKindRole } = require("../database/accessRepository");
const { KIND, syncMjRole, revokeMjRole, syncNote } = require("./mjRole");

const NO_PING = { parse: [] };

function mjRoleCommand(action) {
  const data = new SlashCommandBuilder().setName(`jdr_mjrole_${action}`);

  if (action === "list") data.setDescription("Rôle MJ donné automatiquement aux MJ principaux et secondaires (admin)");
  else if (action === "add") {
    data.setDescription("Définir le rôle MJ donné automatiquement aux MJ principaux et secondaires (admin)");
    data.addRoleOption(o => o.setName("role").setDescription("Rôle MJ (remplace l'éventuel rôle précédent)").setRequired(true));
  } else data.setDescription("Ne plus donner de rôle MJ automatiquement (admin)");

  return {
    data,
    async execute(interaction) {
      if (!interaction.guild) return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
      if (!isAdmin(interaction)) return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });

      await interaction.deferReply({ ephemeral: true });

      try {
        const guild = interaction.guild;
        const current = await getKindRoles(guild.id, KIND);

        if (action === "list") {
          return interaction.editReply({
            content: current.length
              ? `🎲 Rôle MJ automatique : <@&${current[0]}>\nIl est donné aux MJ principaux et secondaires, et retiré quand ils ne sont plus MJ d'aucun JDR.`
              : "❌ Aucun rôle MJ automatique défini",
            allowedMentions: NO_PING
          });
        }

        if (action === "del") {
          if (!current.length) return interaction.editReply("ℹ️ Aucun rôle MJ automatique n'est défini");
          await guild.channels.fetch();
          const r = await revokeMjRole(guild, current[0]);
          for (const id of current) await delKindRole(guild.id, id, KIND);
          return interaction.editReply({
            content: `✅ Le rôle <@&${current[0]}> n'est plus donné automatiquement (retiré à ${r.removed} MJ)` +
              (r.failed ? `\n⚠️ ${r.failed} retrait(s) en échec : vérifie la position du rôle du bot` : ""),
            allowedMentions: NO_PING
          });
        }

        const role = interaction.options.getRole("role");
        if (role.id === guild.id) return interaction.editReply("❌ @everyone ne peut pas être choisi");
        if (role.managed) return interaction.editReply("❌ Ce rôle est géré par une intégration : choisis un rôle ordinaire");
        if (!role.editable) return interaction.editReply("❌ Le rôle du bot doit être placé **au-dessus** de ce rôle dans la liste des rôles");
        if (current[0] === role.id) {
          const same = await syncMjRole(guild);
          return interaction.editReply({ content: `ℹ️ <@&${role.id}> est déjà le rôle MJ${syncNote(same)}`, allowedMentions: NO_PING });
        }

        // un seul rôle par serveur : l'ancien est retiré aux MJ, puis remplacé
        let oldNote = "";
        if (current.length && guild.roles.cache.has(current[0])) {
          const r = await revokeMjRole(guild, current[0]);
          oldNote = `\n♻️ Ancien rôle <@&${current[0]}> retiré à ${r.removed} MJ`;
        }
        for (const id of current) await delKindRole(guild.id, id, KIND);
        await addKindRole(guild.id, role.id, KIND);

        const r = await syncMjRole(guild);
        return interaction.editReply({
          content: `✅ **${role.name}** est donné automatiquement aux MJ principaux et secondaires${oldNote}${syncNote(r)}`,
          allowedMentions: NO_PING
        });
      } catch (err) {
        console.log(err);
        return interaction.editReply("❌ Erreur sur le rôle MJ automatique");
      }
    }
  };
}

module.exports = { mjRoleCommand };
