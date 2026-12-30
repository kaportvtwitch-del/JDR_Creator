// Salons proposés dans le panel : dans l'ordre affiché par Discord, avec leur catégorie
const byPlace = (a, b) => (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) || a.rawPosition - b.rawPosition;
const shape = (c) => ({ id: c.id, name: c.name, parent: c.parent?.name || null, parentId: c.parentId || null });
const channelsIn = (guild, keep) => [...guild.channels.cache.values()].filter(keep).sort(byPlace);
// salons textuels de la catégorie d'un JDR
const jdrChannels = (guild, jdr) => channelsIn(guild, c => c.type === 0 && c.parentId === jdr.categoryId).map(shape);

module.exports = { shape, channelsIn, jdrChannels };
