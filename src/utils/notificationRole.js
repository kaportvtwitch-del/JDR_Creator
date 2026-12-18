const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { isAllowed } = require("./permissions");
const { getGuildSettings } = require("../database/guildSettingsRepository");

// ==================================================
// Fabrique des commandes /jdr_notification_* :
// choisit le rôle mentionné dans un message d'annonce (admins et gestionnaires uniquement)
//   - role:@rôle     → définit le rôle
//   - retirer:true   → supprime la mention
//   - sans option    → affiche le rôle actuel
// ==================================================
function buildNotificationCommand({ name, description, field, setter, what }) {
  return {
    data: new SlashCommandBuilder()
      .setName(name)
      .setDescription(description)
      .addRoleOption(o =>
        o.setName("role").setDescription("Rôle à mentionner (sans option : affiche le rôle actuel)")
      )
      .addBooleanOption(o =>
        o.setName("retirer").setDescription("Supprimer la mention de rôle")
      ),

    async execute(interaction) {
      if (!interaction.guild) {
        return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
      }
      if (!(await isAllowed(interaction))) {
        return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
      }

      try {
        const gid = interaction.guild.id;
        const role = interaction.options.getRole("role");
        const remove = interaction.options.getBoolean("retirer");

        // ---------- affichage ----------
        if (!role && !remove) {
          const s = await getGuildSettings(gid);
          const current = s[field] && interaction.guild.roles.cache.get(s[field]);

          return interaction.reply({
            content: current
              ? `🔔 Rôle notifié pour ${what} : <@&${current.id}>`
              : `🔕 Aucun rôle notifié pour ${what}. Utilise \`/${name} role:@rôle\``,
            ephemeral: true,
            allowedMentions: { parse: [] }
          });
        }

        // ---------- suppression ----------
        if (remove) {
          await setter(gid, null);
          return interaction.reply({
            content: `🔕 Plus aucun rôle n’est mentionné pour ${what}`,
            ephemeral: true
          });
        }

        // ---------- définition ----------
        if (role.id === gid) {
          return interaction.reply({
            content: "❌ Choisis un rôle précis (pas @everyone)",
            ephemeral: true
          });
        }

        await setter(gid, role.id);

        // le bot ne peut mentionner un rôle que s'il est « mentionnable » ou s'il a la permission « Mentionner @everyone, @here et tous les rôles »
        const me = interaction.guild.members.me;
        const canPing = role.mentionable || me?.permissions.has(PermissionsBitField.Flags.MentionEveryone);

        return interaction.reply({
          content:
            `✅ Le rôle <@&${role.id}> sera mentionné pour ${what}` +
            (canPing
              ? ""
              : "\n⚠️ Ce rôle n’est pas mentionnable et le bot n’a pas la permission « Mentionner @everyone, @here et tous les rôles » : " +
                "active « Autoriser tout le monde à mentionner ce rôle » ou donne cette permission au bot."),
          ephemeral: true,
          allowedMentions: { parse: [] }
        });
      } catch (err) {
        console.log(err);
        return interaction.reply({ content: "❌ Erreur lors de la configuration du rôle", ephemeral: true });
      }
    }
  };
}

module.exports = { buildNotificationCommand };
