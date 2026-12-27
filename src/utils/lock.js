const fs = require("fs");

const LOCK_FILE = "bot.lock";
const YOUNG_MS = 15000; // un bot lancé à l'instant garde sa place (deux démarrages simultanés)

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function alive(pid) {
  try { process.kill(pid, 0); } catch (e) { return e.code === "EPERM"; }
  // processus terminé mais pas encore nettoyé par le système (« zombie ») : il ne tourne plus
  try { return !/\) Z /.test(fs.readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return true; }
}

// heure de démarrage du processus vue par le système : un numéro réutilisé par un autre programme n'a pas la même
function birth(pid) {
  try { return fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").pop().split(" ")[19]; } catch { return ""; }
}

// verrou : « pid naissance date » (les anciennes versions n'écrivaient que le pid)
function readLock() {
  try {
    const [pid, born = "", at = "0"] = fs.readFileSync(LOCK_FILE, "utf8").trim().split(" ");
    return { pid: parseInt(pid) || 0, born, at: Number(at) };
  } catch { return null; }
}

// est-ce bien notre bot ? On n'arrête jamais un programme dont on n'est pas sûr
function isOurBot({ pid, born }) {
  if (born) return born === birth(pid);
  try {
    return fs.readlinkSync(`/proc/${pid}/cwd`).replace(/ \(deleted\)$/, "") === process.cwd() &&
      /node/i.test(fs.readFileSync(`/proc/${pid}/cmdline`, "utf8"));
  } catch { return false; }
}

function stop(pid) {
  for (const [signal, max] of [["SIGTERM", 5000], ["SIGKILL", 2000]]) {
    try { process.kill(pid, signal); } catch {}
    for (let t = 0; t < max; t += 100) {
      if (!alive(pid)) return true;
      pause(100);
    }
  }
  return false;
}

function refuse(reason) {
  console.log(`[LOCK] démarrage annulé : ${reason}`);
  process.exit(1);
}

// Une seule instance à la fois, et c'est la dernière lancée qui gagne : après un déploiement, l'ancien bot
// est arrêté tout de suite au lieu d'empêcher le nouveau (et son panel web) de démarrer.
function createLock() {
  const old = readLock();

  if (old && old.pid > 0 && old.pid !== process.pid && alive(old.pid)) {
    if (isOurBot(old)) {
      if (Date.now() - old.at < YOUNG_MS) return refuse(`un bot vient déjà de démarrer (PID ${old.pid})`);
      console.log(`[LOCK] arrêt de l'ancien bot (PID ${old.pid})…`);
      if (!stop(old.pid)) return refuse(`l'ancien bot ne s'arrête pas (PID ${old.pid})`);
    } else if (!old.born) {
      return refuse(`le processus ${old.pid} du verrou est actif ; si ce n'est pas le bot, supprime ${LOCK_FILE}`);
    }
  }

  // retire l'ancien verrou, sauf si un autre démarrage vient de poser le sien
  if (old && readLock()?.pid === old.pid) fs.rmSync(LOCK_FILE, { force: true });
  try {
    fs.writeFileSync(LOCK_FILE, `${process.pid} ${birth(process.pid)} ${Date.now()}`, { flag: "wx" });
  } catch (err) {
    if (err.code === "EEXIST") return refuse("un autre démarrage est en cours");
    throw err;
  }
  console.log(`[LOCK] verrou actif PID=${process.pid}`);
}

function removeLock() {
  if (readLock()?.pid === process.pid) fs.rmSync(LOCK_FILE, { force: true });
}

module.exports = { createLock, removeLock };
