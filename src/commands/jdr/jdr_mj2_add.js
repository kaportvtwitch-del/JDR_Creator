const { SlashCommandBuilder } = require("discord.js");
const { syncMjThreads } = require("../../utils/groupRoles");
const { refreshMjRole } = require("../../utils/mjRole");
const { getJdr } = require("../../database/jdrRepository");
const { addCoMj, isCoMj } = require("../../database/accessRepository");
const { canOwnJdr } = require("../../utils/jdrRights");
const { setCoMjAccess } = require("../../utils/coMj");
const { syncJdrPost } = require("../../utils/forum");
const { updateJdrList } = require("../../utils/jdrList");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_mj2_add")
    .setDescription("Ajouter un MJ secondaire (MJ principal ou gestionnaire)")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addUserOption(o => o.setName("mj").setDescription("MJ secondaire").setRequired(true)),

  async execute(interaction) {
    if (!interaction.guild) return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const jdr = await getJdr(guild.id, interaction.options.getString("jdr"));
      if (!jdr) return interaction.editReply("❌ JDR introuvable");
      if (!(await canOwnJdr(interaction, jdr))) return interaction.editReply("⛔ Réservé au MJ principal et aux gestionnaires");

      const user = interaction.options.getUser("mj");
      if (user.bot) return interaction.editReply("❌ Un bot ne peut pas être MJ");
      if (user.id === jdr.ownerId) return interaction.editReply("ℹ️ Cette personne est déjà le MJ principal");
      if (!(await guild.members.fetch(user.id).catch(() => null))) return interaction.editReply("❌ Ce membre n’est pas sur le serveur");
      if (await isCoMj(jdr.id, user.id)) return interaction.editReply("ℹ️ Cette personne est déjà MJ secondaire de ce JDR");

      await addCoMj(guild.id, jdr.id, user.id);
      const failed = await setCoMjAccess(guild, jdr, user.id, true);
      await syncMjThreads(guild, jdr, user.id);
      const mjWarning = await refreshMjRole(guild, user.id); // rôle MJ automatique
      await syncJdrPost(guild, jdr);
      await updateJdrList(interaction.client, guild.id);

      return interaction.editReply({
        content: `✅ <@${user.id}> est maintenant MJ secondaire de **${jdr.name}** (joueurs, groupes, sessions)` +
          (failed ? `\n⚠️ Accès non donné sur ${failed} salon(s) : vérifie les permissions du bot` : "") + mjWarning,
        allowedMentions: { parse: [] }
      });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de l’ajout du MJ secondaire");
    }
  }
};
