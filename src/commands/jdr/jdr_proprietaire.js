const { SlashCommandBuilder } = require("discord.js");
const { syncJdrPost } = require("../../utils/forum");
const { refreshMjRole } = require("../../utils/mjRole");
const { syncMjThreads } = require("../../utils/groupRoles");
const { getJdr } = require("../../database/jdrRepository");
const { setJdrOwner } = require("../../database/jdrExtraRepository");
const { isAllowed } = require("../../utils/permissions");
const { updateJdrList } = require("../../utils/jdrList");
const { delCoMj, isCoMj } = require("../../database/accessRepository");
const { setCoMjAccess } = require("../../utils/coMj");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_proprietaire")
    .setDescription("Change le MJ propriétaire d'un JDR (rôle MJ transféré)")
    .addStringOption(o =>
      o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true)
    )
    .addUserOption(o =>
      o.setName("nouveau").setDescription("Nouveau MJ propriétaire").setRequired(true)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    if (!(await isAllowed(interaction))) {
      return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const jdr = await getJdr(guild.id, interaction.options.getString("jdr"));
      if (!jdr) return interaction.editReply("❌ JDR introuvable");

      const newUser = interaction.options.getUser("nouveau");

      if (newUser.bot) return interaction.editReply("❌ Un bot ne peut pas être propriétaire");
      if (jdr.ownerId === newUser.id) return interaction.editReply(`ℹ️ <@${newUser.id}> est déjà propriétaire de **${jdr.name}**`);

      const newMember = await guild.members.fetch(newUser.id).catch(() => null);
      if (!newMember) return interaction.editReply("❌ Ce membre n’est pas sur le serveur");

      // 1) le nouveau reçoit le rôle MJ (sinon on ne change rien)
      try {
        await newMember.roles.add(jdr.mjRoleId);
      } catch (err) {
        console.log(err);
        return interaction.editReply(
          "❌ Impossible d’ajouter le rôle MJ au nouveau propriétaire. " +
          "Vérifie que le rôle du bot est au-dessus du rôle MJ de ce JDR."
        );
      }

      // 2) base de données
      const oldOwnerId = jdr.ownerId;
      await setJdrOwner(guild.id, jdr.id, newUser.id);

      // il n'est plus « secondaire » : le rôle MJ couvre désormais tous ses droits
      if (await isCoMj(jdr.id, newUser.id)) {
        await delCoMj(jdr.id, newUser.id);
        await setCoMjAccess(guild, jdr, newUser.id, false);
      }

      // 3) l'ancien perd le rôle MJ
      const warnings = [];
      if (oldOwnerId) {
        const oldMember = await guild.members.fetch(oldOwnerId).catch(() => null);
        if (oldMember) {
          try {
            await oldMember.roles.remove(jdr.mjRoleId);
          } catch (err) {
            console.log(err);
            warnings.push("⚠️ Le rôle MJ n’a pas pu être retiré à l’ancien propriétaire");
          }
        } else {
          warnings.push("ℹ️ L’ancien propriétaire n’est plus sur le serveur (rien à retirer)");
        }
      }

      // rôle MJ automatique : le nouveau propriétaire le reçoit, l'ancien le perd s'il n'est plus MJ ailleurs
      await refreshMjRole(guild, newUser.id);
      if (oldOwnerId) await refreshMjRole(guild, oldOwnerId);
      for (const id of [newUser.id, oldOwnerId].filter(Boolean)) await syncMjThreads(guild, { ...jdr, ownerId: newUser.id }, id);

      await syncJdrPost(guild, { ...jdr, ownerId: newUser.id }); // le sujet du forum indique le MJ
      await updateJdrList(interaction.client, guild.id);

      return interaction.editReply(
        `✅ **${jdr.name}** : <@${newUser.id}> est maintenant propriétaire` +
        (oldOwnerId ? ` (ancien : <@${oldOwnerId}>)` : "") +
        (warnings.length ? `\n${warnings.join("\n")}` : "")
      );

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors du changement de propriétaire");
    }
  }
};
