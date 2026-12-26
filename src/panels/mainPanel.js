const { getAllJdr } = require("../database/jdrRepository");
const { getCoMjJdrIds } = require("../database/accessRepository");
const { isAdmin, isAllowed } = require("../utils/permissions");
const { canViewWeek } = require("../utils/sessionUtils");
const { cid, button, row, embed, render, runCommand, ButtonStyle } = require("./panelCore");

// Sections visibles selon les droits de la personne
async function buildMain(interaction) {
  const member = interaction.member;
  const staff = await isAllowed(interaction);
  const admin = isAdmin(interaction);
  const cm = await canViewWeek(interaction);

  const jdrs = await getAllJdr(interaction.guild.id);
  const co = await getCoMjJdrIds(interaction.guild.id, interaction.user.id);
  const mj = staff || jdrs.some(j =>
    co.has(j.id) || j.ownerId === interaction.user.id || member.roles.cache.has(j.mjRoleId)
  );

  const lines = ["🎭 **Mes sessions** : tes prochaines parties"];
  const sections = [button(cid("me"), "🎭 Mes sessions", ButtonStyle.Success)];

  if (mj) {
    lines.push("🎲 **MJ** : joueurs, sessions, profil, rappels, annonces");
    sections.push(button(cid("mj"), "🎲 MJ", ButtonStyle.Primary));
  }
  if (cm) {
    lines.push("📣 **Semaine** : sessions d’une semaine avec descriptifs");
    sections.push(button(cid("sem"), "📣 Semaine", ButtonStyle.Primary));
  }
  if (staff) {
    lines.push("🛠️ **Gestion** : JDR, calendrier, liste");
    sections.push(button(cid("ges"), "🛠 Gestion", ButtonStyle.Primary));
  }
  if (admin) {
    lines.push("👑 **Admin** : rôles (gestionnaires, staff, modos, CM, spectateurs, MJ), forum des JDR, messages du bot");
    sections.push(button(cid("adm"), "👑 Admin", ButtonStyle.Danger));
  }

  const help = [button(cid("help"), "📖 Aide")];
  if (cm) help.push(button(cid("help_staff"), "🛡 Aide staff"));

  return {
    embeds: [embed("🎲 Panel JDR", `Choisis une section 👇\n\n${lines.join("\n")}\n\n🌐 Pour gérer le bot : https://jdrcreate.heritagedesmj.fr`)],
    components: [row(...sections), row(...help)]
  };
}

const actions = {
  // ouverture depuis la commande / le bouton public : nouveau message éphémère
  async open(interaction) {
    return interaction.reply({ ...(await buildMain(interaction)), ephemeral: true });
  },

  async home(interaction) {
    return render(interaction, await buildMain(interaction));
  },

  async help(interaction) {
    return runCommand(interaction, "jdr_help");
  },

  async help_staff(interaction) {
    return runCommand(interaction, "jdr_help_staff");
  }
};

module.exports = { actions, buildMain };
