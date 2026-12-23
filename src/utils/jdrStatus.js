// Statuts d'un JDR, définis par le MJ dans le profil (et repris en tags du forum)
const STATUS = {
  en_cours: { label: "En cours", emoji: "🟢" },
  a_venir: { label: "À venir", emoji: "🔜" }
};

const RECRUIT = {
  ouvert: { label: "Recrutement ouvert", emoji: "📣" },
  ferme: { label: "Recrutement fermé", emoji: "🚫" }
};

const choices = (obj, none) => [...Object.entries(obj).map(([value, d]) => ({ name: d.label, value })), { name: none, value: "none" }];
const STATUS_CHOICES = choices(STATUS, "Aucun statut");
const RECRUIT_CHOICES = choices(RECRUIT, "Aucun statut de recrutement");

// « none » / « aucun » => "" (effacer) ; absent => null (ne pas changer) ; sinon la clé si elle existe
function parseChoice(map, input) {
  if (input === null || input === undefined) return null;
  const v = String(input).trim().toLowerCase();
  if (["none", "aucun", ""].includes(v)) return "";
  return map[v] ? v : null;
}

const statusText = (p) => (p?.status && STATUS[p.status] ? `${STATUS[p.status].emoji} ${STATUS[p.status].label}` : null);
const recruitText = (p) => (p?.recruitment && RECRUIT[p.recruitment] ? `${RECRUIT[p.recruitment].emoji} ${RECRUIT[p.recruitment].label}` : null);
const badges = (p) => [statusText(p), recruitText(p)].filter(Boolean).join(" · ");

module.exports = { STATUS, RECRUIT, STATUS_CHOICES, RECRUIT_CHOICES, parseChoice, statusText, recruitText, badges };
