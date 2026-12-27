// Met à jour un message Discord sans empiler les modifications : si une mise à jour du même message
// est déjà en cours, une seule autre suit (elle relit la base, donc l'état final est toujours le bon).
const running = new Map();

function refresh(key, fn) {
  const job = running.get(key);
  if (job) { job.again = true; return job.done; }
  const mine = { again: false };
  running.set(key, mine);
  mine.done = (async () => {
    try {
      do { mine.again = false; await fn(); } while (mine.again);
    } catch (err) {
      console.log("[REFRESH]", err.message);
    } finally {
      running.delete(key);
    }
  })();
  return mine.done;
}

module.exports = { refresh };
