"use strict";

const { execFileSync } = require("node:child_process");

function ridProgressHeartbeatEnabled() {
  return process.env.SIM_RID_PROGRESS_HEARTBEAT !== "0"
    && process.env.SIM_SUBPROCESS_CHILD === "1";
}

function emitRidProgressLine(snap) {
  process.stderr.write(`SIM_RID_PROGRESS:${JSON.stringify(snap)}\n`);
}

function parseRidProgressLines(chunk, onProgress) {
  const text = String(chunk);
  for (const line of text.split("\n")) {
    if (!line.startsWith("SIM_RID_PROGRESS:")) continue;
    try {
      const snap = JSON.parse(line.slice("SIM_RID_PROGRESS:".length));
      onProgress(snap);
    } catch (_) {
      /* ignore malformed */
    }
  }
}

function killProcessTree(pid) {
  if (!pid || pid <= 0) return;
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    } catch (_) {
      /* already dead */
    }
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch (_) {
    try {
      process.kill(pid, "SIGKILL");
    } catch (_2) {
      /* gone */
    }
  }
  try {
    execFileSync("pkill", ["-KILL", "-P", String(pid)], { stdio: "ignore" });
  } catch (_) {
    /* no children */
  }
}

function progressSignature(snap) {
  if (!snap || typeof snap !== "object") return "";
  return [
    snap.botSteps ?? snap.steps ?? "",
    snap.clockDrains ?? "",
    snap.clockAdvances ?? "",
    snap.settleIters ?? "",
  ].join("|");
}

module.exports = {
  ridProgressHeartbeatEnabled,
  emitRidProgressLine,
  parseRidProgressLines,
  killProcessTree,
  progressSignature,
};