"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const source = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
test("helper isolates instances, requests status, handles deltas, reconnects and stops", () => {
  const clients = [], sent = [], module = {};
  vm.runInNewContext(source("node_helper.js"), { module, Buffer, require(name) {
    if (name === "node_helper") return { create: value => value };
    if (name === "mqtt") return { connect: () => {
      const client = new EventEmitter(); client.published = [];
      client.subscribe = (topic, options, callback) => callback(null, [{ qos: 0 }]);
      client.publish = (...args) => client.published.push(args);
      client.end = () => { client.ended = true; }; clients.push(client); return client;
    } };
    return require(name === "./lib/status" ? "../lib/status" : name);
  } });
  const helper = module.exports;
  helper.sendSocketNotification = (name, payload) => sent.push(payload); helper.start();
  const configure = id => helper.socketNotificationReceived("BAMBU_CONFIG", { id,
    config: { host: "192.168.1.2", port: 8883, serial: "TEST", accessCode: "secret" } });
  configure("one"); configure("two"); configure("one"); assert.equal(clients.length, 2);
  clients[0].emit("connect"); assert.match(clients[0].published[0][1], /pushall/);
  clients[0].emit("message", "device/TEST/report", Buffer.from('{"print":{"gcode_state":"RUNNING","mc_percent":10,"nozzle_temper":210}}'));
  clients[0].emit("message", "device/TEST/report", Buffer.from('{"print":{"mc_percent":11}}'));
  assert.equal(sent.at(-1).id, "one"); assert.equal(sent.at(-1).status.nozzle, 210);
  assert.equal(sent.at(-1).status.percent, 11);
  clients[0].emit("message", "device/TEST/report", Buffer.from("invalid"));
  clients[0].emit("close"); assert.equal(sent.at(-1).connection, "offline");
  clients[0].emit("connect"); assert.equal(sent.at(-1).updated, null);
  assert.ok(!JSON.stringify(sent).includes("secret"));
  helper.stop(); assert.ok(clients.every(c => c.ended));
});
test("frontend renders safe text and respects all display switches", () => {
  class Element {
    constructor() { this.children = []; this.style = {}; this.textContent = ""; }
    append(...items) { this.children.push(...items); }
    appendChild(item) { this.append(item); }
    prepend(item) { this.children.unshift(item); }
    get lastChild() { return this.children.at(-1); }
    setAttribute() {}
  }
  let definition;
  const context = {
    Module: { register: (name, value) => { definition = value; } },
    document: { createElement: () => new Element() }, config: { language: "en" },
    setInterval, clearInterval, Date
  };
  vm.createContext(context);
  vm.runInContext(source("MMM-BambuLab-BODK.js"), context);
  definition.config = { ...definition.defaults }; definition.translate = key => key;
  definition.reading = { connection: "connecting" };
  assert.equal(definition.getDom().lastChild.children[0].textContent, "connecting");
  const loaded = new Set(["translations.js"]);
  definition.file = name => "modules/MMM-BambuLab-BODK/" + name;
  for (const script of definition.getScripts()) {
    if (!loaded.has(script.toLowerCase())) vm.runInContext(source(path.basename(script)), context);
  }
  assert.equal(definition.getDom().lastChild.children[0].textContent, "Connecting…");
  definition.config.language = "da-DK";
  assert.equal(definition.t("remaining"), "Resterende");
  definition.config.language = "xx";
  assert.equal(definition.t("remaining"), "Remaining");
  definition.config.language = "en";
  assert.equal(definition.config.language, "en");
  context.config.language = "da";
  assert.equal(definition.t("status"), "Status");
  assert.equal(definition.t("remaining"), "Remaining");
  definition.config.language = "da";
  assert.equal(definition.t("remaining"), "Resterende");
  definition.config.language = "en";
  definition.reading = { connection: "connected", updated: Date.now(), status: {
    ...require("../lib/status").normalize({ gcode_state: "RUNNING", subtask_name: "<img src=x>", mc_percent: 20 })
  } };
  definition.reading.updated = new Date().setHours(21, 0, 0, 0);
  definition.config.staleAfter = Infinity;
  Object.assign(definition.reading.status, { remaining: 65, nozzle: 219.7, nozzleTarget: 225.2, bed: 60.4, bedTarget: 64.5 });
  const root = definition.getDom();
  assert.equal(definition.config.showPrintThumbnail, false);
  definition.thumbnail = "sample.png";
  definition.config.showPrintThumbnail = true;
  const preview = definition.getDom().children;
  const fileIndex = preview.findIndex(row => row.className.includes("bambu-file"));
  assert.equal(preview[fileIndex + 1].src, "sample.png");
  assert.equal(preview[fileIndex + 1].width, 80);
  definition.config.showPrintThumbnail = false;
  assert.ok(!definition.getDom().children.some(row => row.src));
  const rows = root.children.map(row => row.children.map(child => child.textContent));
  assert.deepEqual(rows[0], ["Bambu Lab", ""]);
  assert.deepEqual(rows[1], ["Connected", "Printing"]);
  assert.deepEqual(rows.slice(2, 4).map(row => row[0]), ["Print file", "Layers"]);
  assert.deepEqual(root.children[4].children.map(group => group.children.map(el => el.textContent)),
    [["Progress", "20%"], ["Remaining", "1h 5m"]]);
  assert.equal(root.children[5].className, "bambu-progress");
  definition.config.showProgress = false;
  const timeOnly = definition.getDom();
  assert.equal(timeOnly.children[4].children.length, 1);
  assert.equal(timeOnly.children[4].lastChild.children[0].textContent, "Remaining");
  assert.equal(timeOnly.children[5].children[0].textContent, "Estimated finish");
  definition.config.showProgress = true;
  assert.deepEqual(rows[6], ["Estimated finish", "22:05"]);
  assert.deepEqual(rows[7], ["Nozzle 220 / 225 °C", "Bed 60 / 65 °C"]);
  const readings = () => definition.getDom().children.slice(8)
    .filter(row => row.className.includes("bambu-ams-reading"))
    .map(row => row.children.map(child => child.textContent));
  assert.deepEqual(readings(), []);
  definition.reading.status.amsReadings = require("../lib/status").normalize({ ams: { ams: [
    { id: "1", humidity_raw: "32", humidity: "3", temp: "25.4" },
    { id: "0", humidity_raw: "0", humidity: "2", temp: "0.0" },
    { id: "2", humidity_raw: "255", humidity: "0", temp: "255" }
  ] } }).amsReadings;
  assert.equal(definition.getDom().children[8].children[0].textContent, "AMS 1 · Humidity 2/5");
  assert.deepEqual(readings(), [["AMS 1 · Humidity 2/5", ""], ["AMS 2 · Humidity 32%", "25 °C"]]);
  definition.config.language = "da-DK";
  definition.config.showAMSTemperature = false;
  assert.deepEqual(readings()[1], ["AMS 2 · Fugt 32%", ""]);
  definition.config.language = "fr";
  assert.equal(definition.t("humidity"), "Humidity");
  definition.config.showAMSHumidity = false;
  assert.deepEqual(readings(), []);
  definition.config.showAMSTemperature = true;
  assert.deepEqual(readings(), [["AMS 2", "25 °C"]]);
  definition.config.showAMSHumidity = true;
  definition.config.language = "en";
  definition.reading.status.amsReadings = [];
  assert.ok(root.children.some(row => row.children.some(child => child.textContent === "<img src=x>")));
  assert.match(root.children[1].lastChild.className, /bambu-printing/);
  for (const [code, label] of Object.entries({
    IDLE: "Ready", PREPARE: "Preparing", SLICING: "Slicing", RUNNING: "Printing",
    PAUSE: "Paused", FINISH: "Finished", FAILED: "Failed", UNKNOWN: "Unknown"
  })) {
    definition.reading.status.state = code;
    const value = definition.getDom().children[1].lastChild;
    assert.equal(value.textContent, label);
    assert.equal(value.className, `bambu-value bambu-state bambu-${label.toLowerCase()}`);
  }
  definition.reading.status.state = "RUNNING";
  definition.config.language = "da";
  const danish = definition.getDom().children[1].lastChild;
  assert.equal(danish.textContent, "Printer");
  assert.match(danish.className, /bambu-printing/);
  definition.config.language = "en";
  definition.config.staleAfter = 0;
  definition.reading.updated = Date.now() - 1000;
  assert.doesNotMatch(definition.getDom().children[1].lastChild.className, /bambu-state/);
  definition.config.staleAfter = Infinity;
  definition.reading.status.state = "PAUSE";
  definition.reading.status.trays = [true, false].map((active, slot) =>
    ({ active, unit: 0, slot, color: "#123456", type: "PLA" }));
  const paused = definition.getDom();
  assert.doesNotMatch(paused.children[1].lastChild.className, /bambu-printing/);
  const active = paused.lastChild.children[0].lastChild;
  assert.equal(active.children[0].textContent, "▶");
  assert.equal(active.children[1].style.backgroundColor, "#123456");
  assert.equal(active.textContent, "PLA");
  assert.equal(paused.lastChild.lastChild.lastChild.children.length, 1);
  definition.reading.status.trays = [[1, 1], [0, 3], [0, 1], [0, 0], [0, 2]].map(
    ([unit, slot]) => ({ unit: String(unit), slot: String(slot), type: "PLA" }));
  const pairs = definition.getDom().children.slice(-3);
  assert.deepEqual(pairs.map(pair => pair.children.map(cell => cell.children[0].textContent)),
    [["AMS 1.1", "AMS 1.2"], ["AMS 1.3", "AMS 1.4"], ["AMS 2.2"]]);
  assert.equal(pairs[2].lastChild.style.gridColumn, "2");
  for (const key of Object.keys(definition.config)) if (key.startsWith("show")) definition.config[key] = false;
  assert.equal(definition.getDom().children.length, 0);
  definition.reading.connection = "offline"; assert.equal(definition.getDom().children.length, 1);
});

test("frequent reports refresh only visible changes and default to no fade", () => {
  let view;
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.style = {}; }
    append(...items) { this.children.push(...items); }
    appendChild(item) { this.append(item); }
    get lastChild() { return this.children.at(-1); }
    setAttribute(key, value) { this[key] = value; }
    isEqualNode(other) { return JSON.stringify(this) === JSON.stringify(other); }
  }
  vm.runInNewContext(source("MMM-BambuLab-BODK.js"), {
    Module: { register: (_, value) => { view = value; } },
    document: { createElement: tag => new Element(tag) }
  });
  view.config = { ...view.defaults };
  const speeds = [];
  view.updateDom = speed => { speeds.push(speed); view.getDom(); };
  const now = Date.now();
  const report = (updated, nozzle) => view.socketNotificationReceived("BAMBU_STATUS", {
    id: view.identifier, connection: "connected", updated, status: { state: "IDLE", nozzle }
  });
  report(now, 210);
  report(now + 1000, 210.2);
  assert.deepEqual(speeds, [0]);
  assert.equal(view.reading.updated, now + 1000);
  view.config.animationSpeed = 150;
  report(now + 2000, 211);
  assert.deepEqual(speeds, [0, 150]);
  view.reading.updated = now - view.config.staleAfter - 1;
  view.refresh(0);
  view.refresh(0);
  assert.deepEqual(speeds, [0, 150, 0]);
});
