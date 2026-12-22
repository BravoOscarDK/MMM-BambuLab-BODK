"use strict";
const { Client } = require("basic-ftp");
const { fromBufferPromise } = require("yauzl");
const { Writable } = require("node:stream");
const { buffer } = require("node:stream/consumers");

const plateSuffix = /_plate_(\d+)(?:\.gcode)?(?:\.3mf)?$/i;

function candidates(p) {
  const paths = new Set();
  let local;
  if (typeof p.url === "string" && /^(?:file:\/\/|ftp:\/\/\/|\/)/i.test(p.url)) {
    try {
      local = decodeURIComponent(p.url.split(/[?#]/)[0].replace(/^(?:file|ftp):\/\//i, ""));
    } catch { /* Ignore malformed local URLs. */ }
  }
  const task = p.subtask_name;
  const cached = typeof task === "string" && task && !/[\x00-\x1f\\/]/.test(task) &&
    !/\.gcode$/i.test(task) ? "/cache/" + task + (/\.3mf$/i.test(task) ? "" : ".3mf") : null;
  const explicit = typeof p.gcode_file === "string" && /\/.*\.3mf$/i.test(p.gcode_file);
  for (const name of [local, explicit && p.gcode_file, cached, p.gcode_file, task]) {
    if (typeof name !== "string" || /[\x00-\x1f\\]/.test(name)) continue;
    const path = name.replace(/^file:\/\//i, "").replace(/^\/?(?:mnt\/)?sdcard\d*\//i, "/");
    if (path.split("/").includes("..")) continue;
    const base = path.split("/").pop();
    if (!base || /^plate_\d+\.gcode$/i.test(base)) continue;
    if (/\.3mf$/i.test(path) && path.includes("/")) paths.add("/" + path.replace(/^\/+/, ""));
    const stem = base.replace(/(?:\.gcode)?(?:\.3mf)?$/i, "");
    for (const file of [base, stem + ".gcode.3mf", stem + ".3mf"]) {
      if (/\.3mf$/i.test(file)) for (const dir of ["/", "/cache/"]) paths.add(dir + file);
    }
  }
  // Try the project name only after the full print job name.
  for (const name of [p.subtask_name, p.gcode_file]) {
    if (typeof name !== "string" || /[\x00-\x1f\\/]/.test(name) || !plateSuffix.test(name)) continue;
    const project = name.replace(plateSuffix, "");
    if (!project || project === "." || project === "..") continue;
    for (const dir of ["/", "/cache/"]) {
      paths.add(dir + project + ".gcode.3mf");
      paths.add(dir + project + ".3mf");
    }
  }
  return [...paths];
}

async function extract(data, plate, hint, trace) {
  const zip = await fromBufferPromise(data, { lazyEntries: true });
  try {
    if (zip.entryCount > 10000) return null;
    const images = new Map();
    for await (const entry of zip.eachEntry()) {
      if (trace && /\.(png|jpe?g)$/i.test(entry.fileName))
        trace("Image", JSON.stringify(entry.fileName), entry.uncompressedSize);
      const match = /^Metadata\/plate_(\d+)(?:_small)?\.png$/i.exec(entry.fileName);
      if (!match || entry.uncompressedSize > 512 * 1024 || entry.isEncrypted()) continue;
      const number = Number(match[1]);
      if (!images.has(number) || /_small/i.test(entry.fileName)) images.set(number, entry);
    }
    const entry = plate ? images.get(plate) : images.size === 1 ? images.values().next().value : images.get(hint);
    if (!entry) return null;
    const png = await buffer(await zip.openReadStreamPromise(entry));
    if (png.length < 24 || png.toString("hex", 0, 8) !== "89504e470d0a1a0a" ||
        png.readUInt32BE(16) > 2048 || png.readUInt32BE(20) > 2048) return null;
    return "data:image/png;base64," + png.toString("base64");
  } finally { zip.close(); }
}

async function download(config, paths, plate, signal, hint, trace) {
  const client = new Client(30000);
  const started = Date.now();
  let expired = false;
  const close = () => client.close();
  signal.addEventListener("abort", close);
  const timeout = setTimeout(() => { expired = true; close(); }, 300000);
  try {
    trace?.("Connecting to FTPS");
    await client.access({ host: config.host, port: 990, user: "bblp", password: String(config.accessCode),
      secure: "implicit", secureOptions: { rejectUnauthorized: config.rejectUnauthorized === true } });
    trace?.("FTPS login OK");
    for (const path of paths) {
      signal.throwIfAborted();
      const chunks = [];
      let size = 0, nextReport = 1;
      trace?.("Starting download");
      const sink = new Writable({ write(chunk, encoding, done) {
        size += chunk.length;
        if (trace && size >= nextReport) {
          trace("Received bytes", size, "elapsed seconds", Math.round((Date.now() - started) / 1000));
          nextReport = size + 5 * 1024 * 1024;
        }
        if (size > 64 * 1024 * 1024) return done(new Error("3MF too large"));
        chunks.push(chunk);
        done();
      } });
      try {
        await client.downloadTo(sink, path);
        trace?.("Downloaded bytes", size);
        const image = await extract(Buffer.concat(chunks), plate, hint, trace);
        if (!image) throw new Error("No usable PNG for the selected plate");
        return image;
      } catch (error) {
        trace?.("Received before failure", size, "bytes");
        if (error.code !== 550 || client.closed) throw error;
      }
    }
    throw new Error("No matching 3MF file found");
  } catch (error) {
    trace?.("Elapsed seconds", Math.round((Date.now() - started) / 1000));
    if (expired) throw Object.assign(new Error("Download exceeded 300 seconds"), { code: "ETIMEDOUT" });
    throw error;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", close);
    close();
  }
}

function thumbnails(config, publish, fetchImage = download) {
  let job;
  return (p, replay = false) => {
    const paths = p && ["RUNNING", "PAUSE", "PREPARE"].includes(String(p.gcode_state).toUpperCase()) ? candidates(p) : [];
    const plateFile = /plate_(\d+)\.gcode/i;
    const plate = Number(plateFile.exec(p?.param)?.[1] || plateFile.exec(p?.gcode_file)?.[1] || p?.plate_index) || null;
    const hint = Number(plateSuffix.exec(p?.subtask_name)?.[1] || plateSuffix.exec(p?.gcode_file)?.[1]) || null;
    const key = paths.length && JSON.stringify([paths, plate, hint, p.task_id, p.subtask_id]);
    if (job && key !== job.key) {
      job.controller.abort();
      job = null;
      publish(null);
    }
    if (!key) return;
    if (job && replay) publish(job.image);
    if (!job) job = { key, controller: new AbortController(), attempts: 0, next: 0, image: null };
    if (job.attempts >= 3 || Date.now() < job.next) return;
    const current = job;
    current.attempts++;
    current.next = Infinity;
    fetchImage(config, paths, plate, current.controller.signal, hint).catch(error => {
      if (current === job && !current.controller.signal.aborted && current.attempts === 3) {
        const reason = ["No matching 3MF file found", "No usable PNG for the selected plate", "3MF too large"]
          .includes(error.message) ? error.message : "FTPS or archive error " + (error.code || "");
        console.warn("[MMM-BambuLab-BODK] Thumbnail unavailable after 3 attempts:", reason);
      }
      return null;
    }).then(image => {
      if (current !== job) return;
      if (!image) current.next = Date.now() + 30000;
      else { current.image = image; publish(image); }
    });
  };
}
function diagnostic(error, config) {
  let message = [error.code, error.message || error.name].filter(Boolean).join(" ");
  for (const secret of [config.accessCode, config.host, config.serial]) {
    if (secret) message = message.replaceAll(String(secret), "[hidden]");
  }
  return message.replace(/[\x00-\x1f]/g, " ").slice(0, 300);
}
module.exports = { thumbnails, candidates, extract, diagnostic };

if (require.main === module) {
  const name = process.argv[2];
  const c = require("../../../config/config.js").modules.find(m => m.module === "MMM-BambuLab-BODK" && !m.disabled)?.config;
  if (!c?.host || !c.accessCode || !name || /[\x00-\x1f\\/]/.test(name) || !/\.3mf$/i.test(name)) {
    console.error("Check module configuration and provide a cached 3MF filename.");
    process.exitCode = 1;
  } else {
    console.log("Thumbnail enabled", c.showPrintThumbnail === true);
    download(c, ["/cache/" + name], null, new AbortController().signal,
      Number(plateSuffix.exec(name)?.[1]) || null, console.log)
      .then(image => console.log("Preview OK, data URL length", image.length))
      .catch(error => {
        console.error("Preview failed", diagnostic(error, c));
        process.exitCode = 1;
      });
  }
}
