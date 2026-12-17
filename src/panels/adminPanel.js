const { cid, button, row, embed, roleSelect, render, runCommand, ButtonStyle } = require("./panelCore");

const back = (to = "adm") => row(button(cid(to), "⬅ Retour"));

const actions = {
  async adm(interaction) {
    return render(interaction, {
      embeds: [embed("👑 Panel Admin", "Gestion des rôles gestionnaires", 0xe74c3c)],
      components: [
        row(
          button(cid("adm_add"), "➕ Ajouter", ButtonStyle.Success),
          button(cid("adm_del"), "➖ Retirer", ButtonStyle.Danger),
          button(cid("adm_list"), "📋 Liste", ButtonStyle.Primary)
        ),
        back("home")
      ]
    });
  },

  async adm_add(interaction) {
    return render(interaction, {
      embeds: [embed("➕ Ajouter un gestionnaire", "Choisis le rôle à autoriser 👇", 0xe74c3c)],
      components: [roleSelect(cid("adm_add_ok"), "Rôle gestionnaire"), back()]
    });
  },

  async adm_add_ok(interaction) {
    return runCommand(interaction, "jdr_gestion_add", { role: interaction.roles.first() });
  },

  async adm_del(interaction) {
    return render(interaction, {
      embeds: [embed("➖ Retirer un gestionnaire", "Choisis le rôle à retirer 👇", 0xe74c3c)],
      components: [roleSelect(cid("adm_del_ok"), "Rôle à retirer"), back()]
    });
  },

  async adm_del_ok(interaction) {
    return runCommand(interaction, "jdr_gestion_del", { role: interaction.roles.first() });
  },

  async adm_list(interaction) {
    return runCommand(interaction, "jdr_gestion_list");
  }
};

module.exports = { actions };
