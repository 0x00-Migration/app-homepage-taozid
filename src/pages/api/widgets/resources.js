import fs from "node:fs";
import os from "node:os";

import { withAuth } from "utils/auth";
import createLogger from "utils/logger";

const logger = createLogger("resources");

// Dopame OS: systeminformation polls hardware with child processes (ps, df, lsof, ...)
// that are not available inside the app sandbox. Everything below uses Node/Bun
// built-ins instead: os.cpus() deltas, /proc/meminfo, fs.statfsSync() and /proc/net/dev.

let lastCpuTimes = null;

function totalCpuTimes() {
  return os
    .cpus()
    .map((cpu) => cpu.times)
    .reduce(
      (acc, t) => ({
        user: acc.user + t.user,
        nice: acc.nice + t.nice,
        sys: acc.sys + t.sys,
        idle: acc.idle + t.idle,
        irq: acc.irq + t.irq,
      }),
      { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 },
    );
}

function cpuUsage() {
  const times = totalCpuTimes();
  const total = times.user + times.nice + times.sys + times.idle + times.irq;
  let usage = 0;
  if (lastCpuTimes) {
    const delta = {
      user: times.user - lastCpuTimes.user,
      nice: times.nice - lastCpuTimes.nice,
      sys: times.sys - lastCpuTimes.sys,
      idle: times.idle - lastCpuTimes.idle,
      irq: times.irq - lastCpuTimes.irq,
    };
    const deltaTotal = delta.user + delta.nice + delta.sys + delta.idle + delta.irq;
    if (deltaTotal > 0) {
      usage = (1 - delta.idle / deltaTotal) * 100;
      usage = Math.max(0, Math.min(100, usage));
    }
  }
  lastCpuTimes = times;
  return { usage, load: os.loadavg()[0] };
}

function memInfo() {
  let total = os.totalmem();
  let available = os.freemem();
  try {
    // MemAvailable accounts for reclaimable caches, unlike os.freemem()
    const meminfo = fs.readFileSync("/proc/meminfo", "utf8");
    const readKb = (name) => {
      const match = meminfo.match(new RegExp(`^${name}:\\s+(\\d+) kB`, "m"));
      return match ? Number(match[1]) * 1024 : null;
    };
    const procTotal = readKb("MemTotal");
    const procAvailable = readKb("MemAvailable");
    if (procTotal) total = procTotal;
    if (procAvailable) available = procAvailable;
  } catch {
    // not Linux (e.g. macOS dev): keep os.totalmem()/os.freemem()
  }
  const active = Math.max(0, total - available);
  return { total, free: available, used: active, available, active };
}

let diskCache = null;
let diskCacheAt = 0;

function driveInfo(mount) {
  if (diskCache && Date.now() - diskCacheAt < 5000) {
    return diskCache.mount === mount ? diskCache : null;
  }
  try {
    const stats = fs.statfsSync(mount);
    const bsize = stats.bsize;
    diskCache = {
      mount,
      type: "",
      filesystem: "",
      size: stats.blocks * bsize,
      used: (stats.blocks - stats.bfree) * bsize,
      available: stats.bavail * bsize,
      capacity: 0,
    };
    diskCache.capacity = Math.round((diskCache.used / diskCache.size) * 100) || 0;
    diskCacheAt = Date.now();
    return diskCache;
  } catch (e) {
    logger.warn(`statfs failed for ${mount}: ${e.message}`);
    return null;
  }
}

function networkStats(interfaceName) {
  try {
    const raw = fs.readFileSync("/proc/net/dev", "utf8");
    const lines = raw.split("\n");
    for (const line of lines.slice(2)) {
      const [iface, rest] = line.split(":");
      if (!rest) continue;
      const name = iface.trim();
      if (name !== interfaceName) continue;
      const cols = rest.trim().split(/\s+/).map(Number);
      return {
        iface: name,
        operstate: "up",
        rx_bytes: cols[0] || 0,
        rx_dropped: cols[3] || 0,
        rx_errors: cols[2] || 0,
        tx_bytes: cols[8] || 0,
        tx_dropped: cols[11] || 0,
        tx_errors: cols[10] || 0,
        rx_sec: null,
        tx_sec: null,
        ms: 0,
      };
    }
  } catch {
    // /proc/net/dev not available (e.g. macOS dev)
  }
  return null;
}

async function handler(req, res) {
  const { type, target, interfaceName = "default" } = req.query;

  if (type === "cpu") {
    return res.status(200).json({ cpu: cpuUsage() });
  }

  if (type === "disk") {
    const requested = typeof target === "string" && target ? target : "/";
    const drive = driveInfo(requested);
    if (!drive) {
      logger.warn(`Drive not found for target: ${requested}`);
      return res.status(404).json({ error: "Resource not available." });
    }
    return res.status(200).json({ drive });
  }

  if (type === "memory") {
    return res.status(200).json({ memory: memInfo() });
  }

  if (type === "cputemp") {
    // No temperature sensors are exposed inside the Dopame OS sandbox.
    return res.status(404).json({ error: "Resource not available." });
  }

  if (type === "uptime") {
    return res.status(200).json({ uptime: os.uptime() });
  }

  if (type === "network") {
    const requested = interfaceName && interfaceName !== "default" ? interfaceName : defaultInterface();
    const networkData = requested ? networkStats(requested) : null;
    if (!networkData) {
      return res.status(404).json({ error: "Interface not found" });
    }
    return res.status(200).json({
      network: networkData,
      interface: interfaceName !== "default" ? interfaceName : requested,
    });
  }

  return res.status(400).json({
    error: "invalid type",
  });
}

function defaultInterface() {
  try {
    // route to 1.1.1.1 determines the egress interface; no packets are sent
    const routes = fs.readFileSync("/proc/net/route", "utf8").split("\n");
    for (const line of routes.slice(1)) {
      const cols = line.trim().split(/\s+/);
      if (cols[1] === "00000000" && cols[7] === "00000000") {
        return cols[0];
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export default withAuth(handler);
