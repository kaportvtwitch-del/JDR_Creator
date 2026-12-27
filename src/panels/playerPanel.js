const { sessionName } = require("../utils/sessionNumber");
const { getAllJdr } = require("../database/jdrRepository");
const { getCoMjJdrIds } = require("../database/accessRepository");
const { getUpcomingSessions } = require("../database/sessionRepository");
const { fmtDateShort, fmtTime, fmtDuration } = require("../utils/sessionUtils");
const { cut } = require("../utils/richText");
const { cid, button, row, embed, render } = require("./panelCore");

const actions = {
  // Tes prochaines sessions (JDR où tu as le rôle joueur ou MJ)
  async me(interaction) {
    const member = interaction.member;
    const jdrs = await getAllJdr(interaction.guild.id);

    const co = await getCoMjJdrIds(interaction.guild.id, interaction.user.id);
    const mine = new Map(
      jdrs
        .filter(j =>
          member.roles.cache.has(j.playersRoleId) ||
          member.roles.cache.has(j.mjRoleId) ||
          j.ownerId === interaction.user.id ||
          co.has(j.id)
        )
        .map(j => [j.id, j])
    );

    const sessions = (await getUpcomingSessions(interaction.guild.id, Date.now()))
      .filter(s => mine.has(s.jdrId))
      .slice(0, 15);

    let text = "";
    for (const s of sessions) {
      let desc = (s.description || "").replace(/\s+/g, " ").trim();
      desc = cut(desc, 120);

      const block =
        `**${fmtDateShort(s.startTs)}** · ${fmtTime(s.startTs)} · ${fmtDuration(s.durationMin)}\n` +
        `↳ **${sessionName(s)}** — *${mine.get(s.jdrId).name}*${desc ? `\n${desc}` : ""}\n\n`;

      if (text.length + block.length > 3800) break;
      text += block;
    }

    return render(interaction, {
      embeds: [embed("🎭 Mes prochaines sessions", text.trim() || "Aucune session à venir pour tes JDR.", 0x57f287)],
      components: [row(button(cid("home"), "⬅ Retour"))]
    });
  }
};

module.exports = { actions };
