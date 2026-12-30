// Sélecteur d'émojis des éditeurs de texte. Sur téléphone, le clavier a déjà les classiques : seuls ceux du serveur sont proposés
// une entrée = l'émoji puis ses mots de recherche ; émojis assez anciens pour s'afficher partout
const EMOJIS = [
  ["🎲", "Jeu de rôle", "🎲 de dice jeu|⚔️ epees combat bataille|🗡️ dague poignard|🛡️ bouclier defense|🏹 arc fleche archer|🪓 hache|🔨 marteau|🪄 baguette magie|🔮 boule cristal magie voyance|🧙 mage sorcier magicien|🧝 elfe|🧛 vampire|🧟 zombie mort vivant|🧞 genie|🧚 fee|🧜 sirene|🧌 troll|🦸 heros|🦹 vilain mechant|🥷 ninja voleur|🐉 dragon|🐲 dragon tete|👹 ogre demon|👺 gobelin masque|👻 fantome|💀 crane mort|☠️ crane os danger|👽 alien extraterrestre|🤖 robot|👾 monstre jeu video|🏰 chateau|🏯 forteresse japon|⛺ tente camp|🗺️ carte|🧭 boussole|📜 parchemin quete|📖 livre ouvert|📚 livres regles|🕯️ bougie|🔥 feu|⚗️ alchimie potion|🧪 potion fiole|💎 gemme diamant tresor|👑 couronne roi reine|🪙 piece or|💰 sac argent or|🗝️ cle ancienne|🔑 cle|🚪 porte|⛓️ chaines prison|🏴‍☠️ pirate drapeau|🎭 theatre masque roleplay|🧩 puzzle enigme|♟️ echecs pion strategie|🃏 joker carte|🎴 carte|🎯 cible objectif|🍺 biere taverne|🍻 bieres sante taverne|🍷 vin"],
  ["😀", "Visages", "😀 sourire content|😃 sourire joie|😄 rire content|😁 sourire dents|😆 rire|😅 rire gene sueur|😂 rire larmes mdr|🤣 mort de rire mdr|🙂 sourire leger|🙃 envers|😉 clin oeil|😊 sourire timide|😇 ange|🥰 amour coeurs|😍 amoureux yeux coeur|🤩 etoiles wow|😘 bisou|😋 miam delicieux|😛 langue|😜 langue clin oeil|🤪 fou|🤑 argent|🤗 calin|🤭 oups rire|🤫 chut secret|🤔 reflexion pense|🤨 doute sourcil|😐 neutre|😏 malin|😒 agace|🙄 yeux ciel|😬 grimace|😌 soulage|😴 dodo sommeil|🤤 bave|😷 masque malade|🤒 fievre malade|🤯 explose cerveau|🤠 cowboy|🥳 fete anniversaire|😎 cool lunettes|🤓 geek intello|🧐 monocle|😕 confus|😟 inquiet|😮 surprise|😲 choque|😳 gene rouge|🥺 supplie|😢 triste larme|😭 pleure|😱 peur cri|😖 frustre|😞 decu|😩 fatigue|😤 fier souffle|😡 colere rouge|😠 fache|🤬 insulte colere|😈 diable sourire|👿 diable colere|💩 caca|🤡 clown|🥶 froid|🥵 chaud|🤢 nausee"],
  ["👋", "Gestes et personnes", "👋 salut bonjour bienvenue au revoir|👍 pouce oui bien|👎 pouce bas non|👌 ok parfait|✌️ victoire paix|🤞 doigts croises chance|🤘 rock|🤙 appelle|👈 gauche doigt|👉 droite doigt|👆 haut doigt|👇 bas doigt|☝️ index attention|✋ main stop|🖖 vulcain|👏 bravo applaudir|🙌 mains hourra|👐 mains ouvertes|🤝 poignee accord partenariat|🙏 merci priere svp|💪 force muscle|✍️ ecrire|👀 yeux regarde|🧠 cerveau|👤 personne membre|👥 groupe joueurs membres|🗣️ parle voix|🙋 main levee question|🤷 sais pas|🤦 facepalm|🙅 non interdit|🙆 oui ok|🏃 court vite|🧑‍🤝‍🧑 amis"],
  ["🎉", "Fête et sorties", "🎉 fete confettis bravo|🎊 confettis fete|🎈 ballon anniversaire|🎂 gateau anniversaire|🎁 cadeau|🎄 sapin noel|🎅 pere noel|🎃 citrouille halloween|🎆 feu artifice nouvel an|🎇 etincelles|✨ etincelles brillant nouveau|🎪 chapiteau evenement|🎟️ ticket entree|🎫 ticket billet|🏆 trophee victoire|🥇 or premier medaille|🥈 argent deuxieme|🥉 bronze troisieme|🎖️ medaille|🎮 manette jeu video|🕹️ joystick|🎬 cinema clap|🎤 micro|🎧 casque audio|🎵 musique note|🎶 musique|🎸 guitare|🎨 peinture art dessin|📸 photo appareil|🍕 pizza|🍔 burger|🍟 frites|🍿 popcorn|🍪 cookie gateau|☕ cafe|🥤 boisson|🥂 champagne sante|🚗 voiture|🚆 train|✈️ avion voyage|🏠 maison|📍 lieu adresse|🎙️ micro podcast"],
  ["📢", "Annonces et objets", "📢 annonce megaphone|📣 megaphone annonce|🔔 cloche notification|🔕 cloche coupee silence|📌 epingle|📎 trombone fichier|🔗 lien|📅 calendrier date|📆 calendrier|🗓️ agenda planning|⏰ reveil heure rappel|⏳ sablier attente|⌛ sablier fini|🕐 horloge heure|📝 note ecrire|📋 liste presse papier|📊 sondage graphique|📈 hausse|📉 baisse|🗳️ vote urne|📬 courrier boite|📩 message recu|✉️ lettre message|📰 journal actualite|💬 bulle discussion|💭 pensee|🗨️ bulle|💻 ordinateur|🖥️ ecran pc|📱 telephone|📷 photo|🎥 camera video|📺 tele stream|💡 idee ampoule|🔍 recherche loupe|🔒 cadenas ferme prive|🔓 cadenas ouvert|⚙️ reglages|🔧 outil cle|🛠️ outils|📦 colis|🗑️ poubelle|🚀 fusee lancement|🚧 travaux|🚨 alerte urgence|🧾 recu|🏷️ etiquette"],
  ["❤️", "Symboles", "❤️ coeur rouge amour|🧡 coeur orange|💛 coeur jaune|💚 coeur vert|💙 coeur bleu|💜 coeur violet|🖤 coeur noir|🤍 coeur blanc|💔 coeur brise|💖 coeur brillant|⭐ etoile|🌟 etoile brillante|💫 etourdi etoile|⚡ eclair|💥 explosion|✅ valide oui|☑️ case cochee|✔️ coche|❌ croix non|❎ croix verte|⚠️ attention danger|⛔ interdit|🚫 interdit|❗ exclamation important|❓ question|‼️ important double|💯 cent parfait|🔴 rouge rond|🟠 orange rond|🟡 jaune rond|🟢 vert rond|🔵 bleu rond|🟣 violet rond|⚪ blanc rond|⚫ noir rond|🔶 losange orange|🔷 losange bleu|▶️ lecture play|⏸️ pause|⏹️ stop|🔁 repeter|🔄 actualiser|➡️ fleche droite|⬅️ fleche gauche|⬆️ fleche haut|⬇️ fleche bas|➕ plus ajouter|➖ moins|🆕 nouveau|🆓 gratuit|🔞 dix huit adulte|♾️ infini|1️⃣ un chiffre|2️⃣ deux chiffre|3️⃣ trois chiffre|4️⃣ quatre chiffre|5️⃣ cinq chiffre"],
  ["🌲", "Nature et animaux", "🌲 sapin foret|🌳 arbre|🍀 trefle chance|🌹 rose fleur|🌸 cerisier fleur|🍂 feuilles automne|🍄 champignon|🌙 lune nuit|🌕 pleine lune|☀️ soleil|⛅ nuage soleil|☁️ nuage|🌧️ pluie|⛈️ orage|❄️ neige flocon froid|⛄ bonhomme neige|🌈 arc en ciel|🌊 vague mer|🌋 volcan|🏔️ montagne|🏝️ ile|🌍 terre monde|🌌 galaxie espace|🐺 loup|🦊 renard|🐻 ours|🐱 chat|🐶 chien|🐭 souris|🐀 rat|🐰 lapin|🦁 lion|🐯 tigre|🐴 cheval|🦄 licorne|🦇 chauve souris|🦉 hibou chouette|🦅 aigle|🐦 oiseau|🐍 serpent|🦎 lezard|🐢 tortue|🐙 poulpe kraken|🦑 calamar kraken|🦈 requin|🐳 baleine|🕷️ araignee|🕸️ toile araignee|🦂 scorpion|🐝 abeille|🦋 papillon"]
].map(([icon, label, list]) => ({ icon, label, list: list.split("|").map(x => { const k = x.indexOf(" "); return [x.slice(0, k), x.slice(k + 1)]; }) }));

const emojiRecent = {
  get: () => { try { const l = JSON.parse(localStorage.getItem("emojis")); return Array.isArray(l) ? l.filter(x => typeof x === "string").slice(0, 16) : []; } catch { return []; } },
  add: (x) => { try { localStorage.setItem("emojis", JSON.stringify([x, ...emojiRecent.get().filter(y => y !== x)].slice(0, 16))); } catch {} }
};

// bouton 😀 et panneau qui s'ouvre sous lui ; insert(émoji) l'écrit. Le panneau reste ouvert pour en mettre plusieurs
// custom : avec les émojis du serveur (pas dans un titre : le champ n'afficherait que leur code)
function emojiPicker(insert, custom = false) {
  const touch = matchMedia("(hover: none), (pointer: coarse)").matches;
  const own = custom ? (state.ctx?.emojis || []).map(e => [`<${e.animated ? "a" : ""}:${e.name}:${e.id}>`, `${e.name} ${e.name.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2")}`, e.name]) : [];
  const known = new Map(own.map(x => [x[0], x]));
  const sets = [...(own.length ? [{ icon: "🏠", label: "Émojis du serveur", list: own }] : []), ...(touch ? [] : EMOJIS)];
  const panel = h("div", { class: "emoji-panel", hidden: true });
  const button = h("button", { type: "button", class: "btn small emoji-btn", title: "Émojis", "aria-label": "Émojis", "aria-expanded": "false", hidden: !sets.length, onmousedown: (e) => e.preventDefault(), onclick: () => toggle(panel.hidden) }, "😀");
  const toggle = (open) => {
    if (open) build();
    panel.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  };
  function build() { // construit à la première ouverture seulement : la page reste légère
    if (panel.firstChild) { search.value = ""; return paint(0); }
    panel.append(h("div", { class: "emoji-top" }, search, tabs), grid);
    paint(0);
  }
  const search = h("input", { type: "text", placeholder: "Chercher un émoji…", "aria-label": "Chercher un émoji", oninput: () => paint(0) });
  const tabs = h("div", { class: "emoji-tabs" }), grid = h("div", { class: "emoji-grid" });
  const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const cell = ([x, words, name]) => h("button", { type: "button", title: name || words, "aria-label": name || `${x} ${words}`, onmousedown: (e) => e.preventDefault(), onclick: () => { emojiRecent.add(x); insert(x); } }, name ? RichText.emoji(x) : x);
  function paint(tab) {
    const q = norm(search.value), recent = emojiRecent.get().filter(x => (x.startsWith("<") ? known.has(x) : !touch));
    const groups = [...(recent.length ? [{ icon: "🕘", label: "Récents", list: recent.map(x => known.get(x) || [x, "récent"]) }] : []), ...sets];
    const words = q.split(/\s+/);
    const list = q ? sets.flatMap(g => g.list).filter(([, w]) => words.every(p => norm(w).split(" ").some(z => z.startsWith(p)))) : groups[tab].list;
    tabs.hidden = !!q;
    tabs.replaceChildren(...groups.map((g, k) => h("button", { type: "button", class: k === tab ? "on" : "", title: g.label, "aria-label": g.label, "aria-pressed": String(k === tab), onmousedown: (e) => e.preventDefault(), onclick: () => paint(k) }, g.icon)));
    grid.replaceChildren(...(list.length ? list.map(cell) : [h("span", { class: "sub", text: "Aucun émoji trouvé." })]));
    grid.scrollTop = 0;
  }
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target === search) { e.preventDefault(); grid.querySelector("button")?.click(); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); toggle(false); button.focus(); }
  });
  return [button, panel];
}

// même bouton à côté d'un champ d'une ligne (titre)
function withEmoji(input) {
  const [button, panel] = emojiPicker((x) => {
    const from = input.selectionStart ?? input.value.length, to = input.selectionEnd ?? from;
    if (input.maxLength > 0 && input.value.length - (to - from) + x.length > input.maxLength) return toast("Texte trop long", "err");
    input.focus();
    input.setRangeText(x, from, to, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return h("div", { class: "emoji-field" }, h("div", { class: "tk-row" }, input, button), panel);
}
