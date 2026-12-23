/* global Module, config, BambuBodkTexts */
Module.register("MMM-BambuLab-BODK", {
  defaults: {
    host: "", port: 8883, serial: "", accessCode: "", printerName: "Bambu Lab",
    rejectUnauthorized: false, language: "en", layout: "default", width: "320px",
    animationSpeed: 0, staleAfter: 180000, hideWhenIdle: false,
    showPrinterName: true, showConnection: true, showStatus: true, showFile: true,
    showPrintThumbnail: false, thumbnailSize: 80,
    showProgress: true, showRemaining: true, showFinishTime: true, showLayers: true,
    showTemperatures: true, showChamber: false, showFans: false, showSpeed: false,
    showAMSHumidity: true, showAMSTemperature: true,
    showAMS: true, showErrors: true, showLastUpdate: false,
    notifications: false, notificationStates: ["RUNNING", "PAUSE", "FINISH", "FAILED"]
  },
  getStyles() { return ["MMM-BambuLab-BODK.css"]; },
  getScripts() { return [this.file("translations.js")]; },
  start() {
    this.reading = { connection: "connecting" };
    this.previousState = null;
    this.timer = setInterval(() => this.refresh(0), 30000);
  },
  notificationReceived(notification) {
    if (notification === "DOM_OBJECTS_CREATED") this.configure();
  },
  configure() {
    const { host, port, serial, accessCode, rejectUnauthorized } = this.config;
    this.sendSocketNotification("BAMBU_CONFIG", { id: this.identifier,
      config: { host, port, serial, accessCode, rejectUnauthorized, showPrintThumbnail: this.config.showPrintThumbnail } });
  },
  suspend() {
    clearInterval(this.timer);
    this.thumbnail = null;
    this.sendSocketNotification("BAMBU_SUSPEND", { id: this.identifier });
  },
  resume() {
    clearInterval(this.timer);
    this.timer = setInterval(() => this.refresh(0), 30000);
    this.configure(); this.refresh(0);
  },
  socketNotificationReceived(notification, payload) {
    if (notification === "BAMBU_THUMBNAIL" && payload.id === this.identifier) {
      this.thumbnail = payload.image;
      this.refresh(0);
      return;
    }
    if (notification !== "BAMBU_STATUS" || payload.id !== this.identifier) return;
    const state = payload.status?.state;
    if (this.config.notifications && payload.connection === "connected" && this.previousState &&
        state !== this.previousState && this.config.notificationStates.includes(state)) {
      this.sendNotification("SHOW_ALERT", { type: "notification", title: this.config.printerName,
        message: this.t(state), timer: 8000 });
    }
    if (payload.connection === "connected" && state && state !== "UNKNOWN") this.previousState = state;
    else if (payload.connection !== "connected") this.previousState = null;
    this.reading = payload; this.refresh(this.config.animationSpeed);
  },
  t(key) {
    const language = String(this.config.language || "en").toLowerCase().split("-")[0];
    const texts = globalThis.BambuBodkTexts;
    key ||= "UNKNOWN";
    return texts?.[language]?.[key] || texts?.en?.[key] || key;
  },
  refresh(speed) {
    const next = this.buildDom();
    if (next.isEqualNode(this.pendingDom || this.displayedDom || null)) return;
    this.pendingDom = next;
    this.updateDom(speed);
  },
  getDom() {
    this.displayedDom = this.pendingDom || this.buildDom();
    this.pendingDom = null;
    return this.displayedDom;
  },
  buildDom() {
    const c = this.config, r = this.reading, s = r.status || {};
    const root = document.createElement("div");
    root.className = `bambu-bodk ${c.layout === "compact" ? "bambu-compact" : ""}`;
    root.style.width = c.width;
    if (c.hideWhenIdle && r.connection === "connected" && ["IDLE", "FINISH"].includes(s.state)) return root;
    const add = (label, value, className = "", parent = root) => {
      const row = document.createElement("div"); row.className = `bambu-row ${className}`;
      const key = document.createElement("span"); key.className = "bambu-label"; key.textContent = label;
      const val = document.createElement("span"); val.className = "bambu-value"; val.textContent = value;
      row.append(key, val); parent.appendChild(row); return row;
    };
    const n = value => value === null || value === undefined ? "—" : String(value);
    if (c.showPrinterName) add(c.printerName, "", "bambu-title bright");
    const stale = r.updated && Date.now() - r.updated > c.staleAfter;
    const showState = c.showStatus && r.connection === "connected" && r.updated;
    if (c.showConnection || showState) {
      const status = add(c.showConnection ? this.t(r.connection) : "", showState ? this.t(s.state) : "",
        "bambu-pair bambu-status bambu-" + r.connection);
      if (showState && !stale) {
        const states = {
          IDLE: "ready", PREPARE: "preparing", SLICING: "slicing", RUNNING: "printing",
          PAUSE: "paused", FINISH: "finished", FAILED: "failed", UNKNOWN: "unknown"
        };
        const state = Object.hasOwn(states, s.state) ? states[s.state] : "unknown";
        status.lastChild.className += ` bambu-state bambu-${state}`;
      }
    }
    if (stale) add("", this.t("stale"), "bambu-warning bambu-stale");
    if (r.connection !== "connected") {
      if (!c.showConnection) add(this.t(r.connection), "", "bambu-pair bambu-status bambu-warning");
      return root;
    }
    if (!r.updated) { add("", this.t("waiting"), "bambu-waiting"); return root; }
    if (c.showFile && s.file) add(this.t("file"), s.file, "bambu-file");
    if (c.showPrintThumbnail === true && !stale && this.thumbnail && ["RUNNING", "PAUSE", "PREPARE"].includes(s.state)) {
      const image = document.createElement("img");
      image.className = "bambu-thumbnail";
      image.alt = s.file || "";
      image.width = image.height = Number.isInteger(c.thumbnailSize) ? Math.min(256, Math.max(32, c.thumbnailSize)) : 80;
      image.onerror = () => image.remove();
      image.src = this.thumbnail;
      root.appendChild(image);
    }
    if (c.showLayers) add(this.t("layers"), `${n(s.layer)} / ${n(s.layers)}`, "bambu-layers");
    if (c.showProgress || c.showRemaining) {
      const summary = document.createElement("div");
      summary.className = "bambu-row bambu-summary";
      root.appendChild(summary);
      if (c.showProgress) add(this.t("progress"), s.percent === null ? "—" : `${s.percent}%`, "bambu-percent", summary);
      if (c.showRemaining) add(this.t("remaining"), s.remaining === null ? "—" : `${Math.floor(s.remaining / 60)}h ${s.remaining % 60}m`, "bambu-remaining", summary);
    }
    if (c.showProgress) {
      const bar = document.createElement("div"); bar.className = "bambu-progress";
      bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-label", this.t("progress"));
      bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", "100");
      if (s.percent !== null) bar.setAttribute("aria-valuenow", String(s.percent));
      const fill = document.createElement("div"); fill.style.width = `${s.percent || 0}%`;
      bar.appendChild(fill); root.appendChild(bar);
    }
    if (c.showFinishTime) add(this.t("finishTime"), !stale && s.state === "RUNNING" && s.remaining !== null
      ? new Date(r.updated + s.remaining * 60000).toLocaleTimeString(c.language || config.language || "en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "—", "bambu-finish");
    const degrees = value => value == null ? n(value) : Math.round(value);
    if (c.showTemperatures) {
      add(`${this.t("nozzle")} ${degrees(s.nozzle)} / ${degrees(s.nozzleTarget)} °C`,
        `${this.t("bed")} ${degrees(s.bed)} / ${degrees(s.bedTarget)} °C`, "bambu-pair bambu-temperatures");
    }
    for (const reading of s.amsReadings || []) {
      const humidity = c.showAMSHumidity && reading.humidity;
      const temperature = c.showAMSTemperature ? reading.temperature : null;
      if (!humidity && temperature == null) continue;
      const label = `AMS ${reading.unit + 1}`;
      add(humidity ? `${label} · ${this.t("humidity")} ${humidity}` : label,
        temperature == null ? "" : `${degrees(temperature)} °C`, "bambu-pair bambu-temperatures bambu-ams-reading");
    }
    if (c.showChamber) add(this.t("chamber"), `${degrees(s.chamber)} °C`, "bambu-chamber");
    if (c.showFans) for (const key of ["fan", "auxiliaryFan", "chamberFan"]) {
      add(this.t(key), s[key] === null ? "—" : `${Math.round(Math.min(15, Math.max(0, s[key])) / 15 * 100)}%`, "bambu-" + key);
    }
    if (c.showSpeed) add(this.t("speed"), this.t(["UNKNOWN", "silent", "standard", "sport", "ludicrous"][s.speed] || "UNKNOWN"), "bambu-speed");
    if (c.showAMS) {
      const trays = [...(s.trays || [])].sort((a, b) => a.unit - b.unit || a.slot - b.slot);
      let pair, previous;
      for (const tray of trays) {
        const slot = Number(tray.slot);
        const id = tray.unit + ":" + Math.floor(slot / 2);
        if (id !== previous) {
          pair = document.createElement("div");
          pair.className = "bambu-ams-pair";
          root.appendChild(pair);
          previous = id;
        }
        const row = add(`AMS ${Number(tray.unit) + 1}.${slot + 1}`, tray.type, "bambu-tray", pair);
        row.style.gridColumn = String(slot % 2 + 1);
        if (tray.color) {
          const swatch = document.createElement("i");
          swatch.style.backgroundColor = tray.color;
          row.lastChild.prepend(swatch);
        }
        if (tray.active) {
          const marker = document.createElement("span");
          marker.className = "bambu-selected";
          marker.textContent = "▶";
          row.lastChild.prepend(marker);
        }
      }
    }
    if (c.showErrors && s.error) add(this.t("error"), s.error, "bambu-warning bambu-error");
    if (c.showLastUpdate) add(this.t("updated"), new Date(r.updated).toLocaleTimeString(c.language || config.language || "en"), "bambu-updated");
    return root;
  }
});
