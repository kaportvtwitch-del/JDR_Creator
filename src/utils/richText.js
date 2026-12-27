// Morceaux de texte { t, b, i, u, s, p (spoiler), c (encadré) } -> markdown Discord
const MARKS = [["p", "||"], ["u", "__"], ["s", "~~"], ["b", "**"], ["i", "*"]];
// les caractères tapés restent du texte ; liens, mentions et émojis sont laissés tels quels
const escape = t => t.split(/(https?:\/\/\S+|<[^<>\s]+>|:\w+:)/).map((part, k) => k % 2 ? part : part.replace(/[\\*_~`|]/g, "\\$&")).join("");

function wrap(runs, level) {
  if (level === MARKS.length) return runs.map(r => r.c && r.t.trim() ? `\`${r.t.replace(/`/g, "ˋ")}\`` : escape(r.t)).join("");
  const [key, mark] = MARKS[level];
  let out = "";
  for (let i = 0, j; i < runs.length; i = j) {
    for (j = i + 1; j < runs.length && !!runs[j][key] === !!runs[i][key]; j++);
    const inner = wrap(runs.slice(i, j), level + 1);
    // Discord ignore une marque collée à une espace : on la place autour du texte seul
    // (trim plutôt qu'une regex, dont le temps de calcul explosait sur une longue suite d'espaces)
    const core = inner.trim();
    const at = core ? inner.indexOf(core) : 0;
    const before = inner.slice(0, at), after = inner.slice(at + core.length);
    out += runs[i][key] && core ? `${before}${mark}${core}${mark}${after}` : inner;
  }
  return out;
}

// la mise en forme est appliquée ligne par ligne
function toMarkdown(runs) {
  const lines = [[]];
  for (const r of runs) r.t.replace(/\r/g, "").split("\n").forEach((t, k) => {
    if (k) lines.push([]);
    if (t) lines[lines.length - 1].push({ ...r, t });
  });
  return lines.map(l => wrap(l, 0)).join("\n");
}

module.exports = { toMarkdown };
