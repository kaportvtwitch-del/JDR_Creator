// export .ics du calendrier public : ?s=jdrId,jdrId.groupeId (vide = tout)
const { sessionName } = require("../utils/sessionNumber");
const { getAllJdr } = require("../database/jdrRepository");
const { getUpcomingSessions } = require("../database/sessionRepository");
const { getGroupsByJdr } = require("../database/groupRepository");
const { attachGroups } = require("../utils/groups");
const { humanize } = require("./gateway");
const { plain } = require("../utils/richText");

const stamp = ts => new Date(ts).toISOString().replace(/[-:]|\.\d{3}/g, "");
const esc = t => String(t || "").replace(/\\/g, "\\\\").replace(/[;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
function fold(line) {
  let out = "", size = 0;
  for (const c of line) {
    const n = Buffer.byteLength(c);
    if (size + n > 74) { out += "\r\n "; size = 1; }
    out += c; size += n;
  }
  return out;
}

async function filters(guild) {
  const [jdrs, groups] = await Promise.all([getAllJdr(guild.id), getGroupsByJdr(guild.id)]);
  return jdrs.map(j => ({
    id: String(j.id), name: j.name,
    groups: (groups.get(j.id) || []).map(g => ({ id: g.id, name: g.name }))
  }));
}

async function calendar(guild, selection, showDescriptions, ownIds = null) {
  const names = new Map((await getAllJdr(guild.id)).map(j => [String(j.id), j.name]));
  const wanted = selection ? selection.split(",").map(v => v.split(".")) : null;
  const rows = (await getUpcomingSessions(guild.id, Date.now() - 30 * 86400000)).filter(s =>
    names.has(String(s.jdrId)) && (!wanted || wanted.some(([jdr, group]) =>
      jdr === String(s.jdrId) && (!group || s.groupId === null || s.groupId === Number(group)))));
  await attachGroups(rows);

  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//JDRchitecte//FR", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${esc("JDR · " + guild.name)}`];
  for (const s of rows) {
    const name = names.get(String(s.jdrId)) + (s.groupName ? ` (${s.groupName})` : "");
    lines.push("BEGIN:VEVENT", `UID:session-${s.id}@jdrchitecte`, `DTSTAMP:${stamp(Date.now())}`,
      `DTSTART:${stamp(s.startTs)}`, `DTEND:${stamp(s.startTs + s.durationMin * 60000)}`,
      `SUMMARY:${esc(`${name} : ${await humanize(guild, sessionName(s))}`)}`);
    if (showDescriptions && (!ownIds || ownIds.has(s.jdrId))) lines.push(`DESCRIPTION:${esc(await humanize(guild, plain(s.description)))}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

module.exports = { filters, calendar };
