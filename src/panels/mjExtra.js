// Panel Discord MJ : sondages de date et recrutement
const { cid, button, row, embed, stringSelect, modal, render, say, runCommand, ButtonStyle } = require("./panelCore");
const { listGroups } = require("../database/groupRepository");
const { canManageJdr } = require("../utils/sessionUtils");
const { sessionName, nextNumber } = require("../utils/sessionNumber");
const sondage = require("../utils/sondage");
const recrut = require("../utils/recrutement");

module.exports = (withJdr) => {
  const back = jdr => row(button(cid("j_menu", jdr.id), "⬅ Retour"));
  const screen = (i, title, text, components) => render(i, { embeds: [embed(title, text.slice(0, 4000), 0x57f287)], components });

  const pollModal = async (i, jdr, group) => i.showModal(modal(cid("j_poll_m", `${jdr.id}:${group}`), "Nouveau sondage de date", [
    { id: "titre", label: "Titre de la session", max: 100 },
    { id: "duree", label: "Durée (3h, 2h30…)", max: 10 },
    { id: "numero", label: "N° de session (vide : numéro suivant)", required: false, max: 4, value: String(await nextNumber(jdr.id, group === "all" ? null : Number(group))) },
    { id: "dates", label: "Dates JJ/MM/AAAA HH:mm (une par ligne)", paragraph: true, max: 300 },
    { id: "description", label: "Description", paragraph: true, max: 1500 }
  ]));

  async function recruitScreen(i, jdr) {
    const slots = await recrut.state(jdr);
    const list = await recrut.pending(jdr.id);
    const full = await canManageJdr(i, jdr);
    const lines = slots.map(s => `${s.open ? "🟢" : "🔴"} ${s.name || "Recrutement"} : ${s.open ? `ouvert par <@${s.openedBy}>` : "fermé"} · places ${s.places ?? "non définies"} (${s.used} inscrit(s))`).join("\n");
    const toggles = slots.filter(s => s.id !== 0 || full).slice(0, 25);
    const components = [];
    if (toggles.length) components.push(stringSelect(cid("j_rec_t", jdr.id), "Ouvrir / fermer",
      toggles.map(s => ({ label: `${s.open ? "Fermer" : "Ouvrir"} ${s.name || "le recrutement"}`.slice(0, 100), value: String(s.id) }))));
    components.push(stringSelect(cid("j_rec_slot", jdr.id), "Modifier les places", slots.slice(0, 25).map(s => ({ label: s.name || "Places du JDR", value: String(s.id) }))));
    if (list.length) components.push(stringSelect(cid("j_rec_c", jdr.id), "Traiter une candidature",
      list.slice(0, 25).map(c => ({ label: `Candidature #${c.id}${c.groupId ? ` · ${slots.find(s => s.id === c.groupId)?.name || "?"}` : ""}`.slice(0, 100), value: String(c.id), description: (c.message || "Pas de message").slice(0, 100) }))));
    components.push(row(button(cid("j_menu", jdr.id), "⬅ Retour")));
    return screen(i, "✋ Recrutement", `**${jdr.name}**\n${lines}\n${list.length} candidature(s) en attente`, components);
  }

  return {
    j_poll: withJdr(async (i, jdr) => {
      const polls = await sondage.openPolls(i.guild.id, jdr.id);
      return screen(i, "🗳️ Sondages de date", `**${jdr.name}** : ${polls.length} sondage(s) en cours`, [
        ...(polls.length ? [stringSelect(cid("j_poll_sel", jdr.id), "Voir les votes / valider", polls.slice(0, 25).map(p => ({ label: `#${p.id} ${sessionName(p)}`.slice(0, 100), value: String(p.id) })))] : []),
        row(button(cid("j_poll_new", jdr.id), "➕ Sondage", ButtonStyle.Success), button(cid("j_menu", jdr.id), "⬅ Retour"))
      ]);
    }),
    j_poll_new: withJdr(async (i, jdr) => {
      const groups = await listGroups(jdr.id);
      if (!groups.length) return pollModal(i, jdr, "all");
      return screen(i, "🗳️ Nouveau sondage", "Pour quel groupe ?", [stringSelect(cid("j_poll_g", jdr.id), "Groupe",
        [{ label: "Tous les joueurs", value: "all" }, ...groups.slice(0, 24).map(g => ({ label: g.name.slice(0, 100), value: String(g.id) }))]), back(jdr)]);
    }),
    j_poll_g: withJdr((i, jdr) => pollModal(i, jdr, i.values[0])),
    j_poll_m: withJdr((i, jdr, [group]) => {
      const f = id => i.fields.getTextInputValue(id);
      return runCommand(i, "jdr_sondage_add", { jdr: jdr.id, groupe: group, titre: f("titre"), duree: f("duree"), numero: f("numero").trim() ? Number(f("numero").trim()) : null, dates: f("dates").replace(/\n+/g, ";"), description: f("description") });
    }),
    j_poll_sel: withJdr(async (i, jdr) => {
      const poll = await sondage.get(i.guild.id, Number(i.values[0]));
      if (!poll || poll.closed || String(poll.jdrId) !== String(jdr.id)) return say(i, "❌ Sondage introuvable ou terminé");
      const key = `${jdr.id}:${poll.id}`;
      return render(i, { embeds: (await sondage.view(poll)).embeds, components: [
        stringSelect(cid("j_poll_ok", key), "Valider une date (crée la session)", poll.dates.map((ts, k) => ({ label: `Choix ${k + 1}`, value: String(k + 1), description: new Date(ts).toLocaleString("fr-FR", { timeZone: "Europe/Paris" }) }))),
        row(button(cid("j_poll_other", key), "📅 Autre date"), button(cid("j_poll_del", key), "🗑 Annuler le sondage", ButtonStyle.Danger), button(cid("j_poll", jdr.id), "⬅ Retour"))
      ] });
    }),
    j_poll_ok: withJdr((i, jdr, [id]) => runCommand(i, "jdr_sondage_valider", { jdr: jdr.id, sondage: Number(id), choix: Number(i.values[0]) }, { forcable: true })),
    j_poll_other: withJdr((i, jdr, [id]) => i.showModal(modal(cid("j_poll_om", `${jdr.id}:${id}`), "Autre date", [{ id: "date", label: "JJ/MM/AAAA HH:mm (Paris)", max: 16 }]))),
    j_poll_om: withJdr((i, jdr, [id]) => runCommand(i, "jdr_sondage_valider", { jdr: jdr.id, sondage: Number(id), autre_date: i.fields.getTextInputValue("date") }, { forcable: true })),
    j_poll_del: withJdr((i, jdr, [id]) => runCommand(i, "jdr_sondage_valider", { jdr: jdr.id, sondage: Number(id), annuler: true })),

    j_rec: withJdr(recruitScreen),
    j_rec_t: withJdr(async (i, jdr) => {
      const slot = (await recrut.state(jdr)).find(s => String(s.id) === i.values[0]);
      if (!slot || (!slot.id && !(await canManageJdr(i, jdr)))) return say(i, "⛔ Action impossible");
      await i.deferReply({ ephemeral: true });
      await recrut.setOpen(i.guild, jdr, slot.id, !slot.open, i.user.id);
      return i.editReply(`✅ Recrutement ${slot.open ? "fermé" : "ouvert"}${slot.name ? ` pour ${slot.name}` : ""}`);
    }),
    j_rec_slot: withJdr((i, jdr) => i.showModal(modal(cid("j_rec_pm", `${jdr.id}:${i.values[0]}`), "Nombre de places", [{ id: "n", label: "Places (0 à 99)", max: 2 }]))),
    j_rec_pm: withJdr(async (i, jdr, [groupId]) => {
      const n = Number(i.fields.getTextInputValue("n").trim() || NaN);
      const slot = (await recrut.slots(jdr)).find(s => s.id === Number(groupId));
      if (!slot || !Number.isInteger(n) || n < 0 || n > 99) return say(i, "❌ Nombre invalide (0 à 99)");
      await recrut.setPlaces(jdr.id, slot.id, n);
      recrut.logPlaces(i.guild, jdr, slot, n, i.user.id);
      await require("../utils/forum").syncJdrPost(i.guild, jdr);
      return say(i, "✅ Places enregistrées");
    }),
    j_rec_c: withJdr(async (i, jdr) => {
      const c = (await recrut.pending(jdr.id)).find(x => String(x.id) === i.values[0]);
      if (!c) return say(i, "ℹ️ Candidature déjà traitée");
      const accept = (await recrut.slots(jdr)).filter(s => !c.groupId || s.id === c.groupId).slice(0, 4).map(s => button(`recrut:ok:${c.id}:${s.id}`, `Accepter${s.name ? ` → ${s.name}` : ""}`.slice(0, 80), ButtonStyle.Success));
      return screen(i, "✋ Candidature", `De <@${c.userId}>\n\n${c.message || "*Pas de message*"}`,
        [row(...accept, button(`recrut:no:${c.id}`, "Refuser", ButtonStyle.Danger)), row(button(cid("j_rec", jdr.id), "⬅ Retour"))]);
    })
  };
};
