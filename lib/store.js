"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { defaultConfig, defaultFixtures } = require("./defaults");

const DATA_DIR = process.env.VEKTOR_DATA_DIR
  ? path.resolve(process.env.VEKTOR_DATA_DIR)
  : path.join(__dirname, "..", ".data");
const STORE_PATH = path.join(DATA_DIR, "store.json");
const STAFF_KEY_PATH = path.join(DATA_DIR, "staff-key.txt");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function emptyStore() {
  return {
    config: defaultConfig(),
    fixtures: defaultFixtures(),
    users: {},
    tickets: [],
    notifications: [],
    telegramOutbox: [],
  };
}

function readStore() {
  ensureDirs();
  if (!fs.existsSync(STORE_PATH)) {
    const store = emptyStore();
    writeStore(store);
    return store;
  }
  const parsed = JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
  return {
    ...emptyStore(),
    ...parsed,
    config: { ...defaultConfig(), ...(parsed.config || {}) },
    fixtures: { ...defaultFixtures(), ...(parsed.fixtures || {}) },
    users: parsed.users || {},
    tickets: parsed.tickets || [],
    notifications: parsed.notifications || [],
    telegramOutbox: parsed.telegramOutbox || [],
  };
}

function writeStore(store) {
  ensureDirs();
  const tmp = STORE_PATH + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, STORE_PATH);
}

function updateStore(mutator) {
  const store = readStore();
  const result = mutator(store);
  writeStore(store);
  return result;
}

function getStaffKey() {
  ensureDirs();
  if (process.env.SUPPORT_STAFF_KEY && process.env.SUPPORT_STAFF_KEY.trim()) {
    return process.env.SUPPORT_STAFF_KEY.trim();
  }
  if (fs.existsSync(STAFF_KEY_PATH)) {
    return fs.readFileSync(STAFF_KEY_PATH, "utf8").trim();
  }
  const key = "vektor-local-" + crypto.randomBytes(8).toString("hex");
  fs.writeFileSync(STAFF_KEY_PATH, key + "\n", { mode: 0o600 });
  return key;
}

function nowIso() {
  return new Date().toISOString();
}

function newId(prefix) {
  return prefix + "_" + crypto.randomBytes(6).toString("hex");
}

function saveScreenshot(ticketId, dataUrl) {
  if (!dataUrl || typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    const err = new Error("Поддерживаются только изображения PNG, JPEG или WebP.");
    err.status = 400;
    throw err;
  }
  const mime = match[1] === "image/jpg" ? "image/jpeg" : match[1];
  const buf = Buffer.from(match[2], "base64");
  if (buf.length > 1.5 * 1024 * 1024) {
    const err = new Error("Скриншот слишком большой. Максимум 1,5 МБ.");
    err.status = 400;
    throw err;
  }
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const filename = ticketId + "." + ext;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buf);
  return { filename, mime, bytes: buf.length };
}

function screenshotPath(filename) {
  if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
    return null;
  }
  const full = path.join(UPLOAD_DIR, filename);
  if (!full.startsWith(UPLOAD_DIR)) return null;
  return full;
}

module.exports = {
  DATA_DIR,
  UPLOAD_DIR,
  readStore,
  writeStore,
  updateStore,
  getStaffKey,
  nowIso,
  newId,
  saveScreenshot,
  screenshotPath,
};
