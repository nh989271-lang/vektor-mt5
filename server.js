"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");
const {
  PARTNER_CODE,
  PARTNER_LINK,
  MANAGER_LINK,
  BOT_LINK,
  BOT_START_LINK,
  BOT_NAME,
} = require("./lib/defaults");
const {
  readStore,
  updateStore,
  getStaffKey,
  screenshotPath,
} = require("./lib/store");
const {
  publicConfig,
  ensureUser,
  statusPayload,
  checkEligibility,
  retryEligibility,
} = require("./lib/eligibility");
const {
  findOpenTicket,
  publicTicket,
  createOrReuseTicket,
  acceptTicket,
  replyTicket,
  closeTicket,
  listNotifications,
  markNotificationsRead,
  requireTicket,
} = require("./lib/tickets");
const { startTelegramAdapter, telegramConfigured } = require("./lib/telegram");

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 8787);
const STAFF_KEY = getStaffKey();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function send(res, status, body, headers) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body == null ? "" : String(body));
  res.writeHead(status, {
    "Content-Length": payload.length,
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(payload);
}

function sendJson(res, status, data) {
  send(res, status, JSON.stringify(data), { "Content-Type": "application/json; charset=utf-8" });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const err = new Error("Слишком большой запрос.");
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req, 2.2 * 1024 * 1024);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch {
    const err = new Error("Некорректный JSON.");
    err.status = 400;
    throw err;
  }
}

function requireUserId(value) {
  const userId = String(value || "").trim();
  if (!/^[A-Za-z0-9_.:-]{3,80}$/.test(userId)) {
    const err = new Error("Нужен корректный идентификатор пользователя.");
    err.status = 400;
    throw err;
  }
  return userId;
}

function staffAuthorized(req) {
  const header = req.headers["x-staff-key"] || "";
  const url = new URL(req.url, "http://localhost");
  const queryKey = url.searchParams.get("staffKey") || "";
  return header === STAFF_KEY || queryKey === STAFF_KEY;
}

function requireStaff(req) {
  if (!staffAuthorized(req)) {
    const err = new Error("Только авторизованная поддержка может открыть этот раздел.");
    err.status = 401;
    throw err;
  }
}

function serveFile(res, filePath) {
  if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    send(res, 404, "Not found", { "Content-Type": "text/plain; charset=utf-8" });
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  send(res, 200, fs.readFileSync(filePath), { "Content-Type": MIME[ext] || "application/octet-stream" });
}

function publicPages(urlPath) {
  if (urlPath === "/" || urlPath === "/index.html") return path.join(ROOT, "index.html");
  if (urlPath === "/support" || urlPath === "/support.html") return path.join(ROOT, "support.html");
  if (urlPath === "/admin" || urlPath === "/admin.html") return path.join(ROOT, "admin.html");
  if (urlPath === "/telegram" || urlPath === "/telegram.html") return path.join(ROOT, "telegram.html");
  if (urlPath === "/landing" || urlPath === "/landing.html") return path.join(ROOT, "landing.html");
  const safe = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, "");
  return path.join(ROOT, safe);
}

async function handleApi(req, res, url) {
  const method = req.method;
  const pathname = url.pathname;

  if (method === "GET" && pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      bot: BOT_NAME,
      telegramConfigured: telegramConfigured(),
      partnerCode: PARTNER_CODE,
      partnerLink: PARTNER_LINK,
      managerLink: MANAGER_LINK,
      botLink: BOT_LINK,
      botStartLink: BOT_START_LINK,
    });
    return;
  }

  if (method === "GET" && pathname === "/api/config/public") {
    const store = readStore();
    sendJson(res, 200, {
      ...publicConfig(store.config),
      partnerLink: PARTNER_LINK,
      managerLink: MANAGER_LINK,
      botLink: BOT_LINK,
    });
    return;
  }

  if (method === "GET" && pathname === "/api/me") {
    const userId = requireUserId(url.searchParams.get("userId"));
    const payload = updateStore((store) => statusPayload(ensureUser(store, userId)));
    sendJson(res, 200, payload);
    return;
  }

  if (method === "POST" && pathname === "/api/progress") {
    const body = await readJson(req);
    const userId = requireUserId(body.userId);
    const lastStep = String(body.lastStep || "home").slice(0, 40);
    const payload = updateStore((store) => {
      const user = ensureUser(store, userId);
      user.lastStep = lastStep;
      return statusPayload(user);
    });
    sendJson(res, 200, payload);
    return;
  }

  if (method === "POST" && pathname === "/api/eligibility/check") {
    const body = await readJson(req);
    const userId = requireUserId(body.userId);
    const payload = updateStore((store) => checkEligibility(store, { userId, uid: body.uid }));
    sendJson(res, 200, payload);
    return;
  }

  if (method === "POST" && pathname === "/api/eligibility/retry") {
    const body = await readJson(req);
    const userId = requireUserId(body.userId);
    const payload = updateStore((store) => retryEligibility(store, { userId }));
    sendJson(res, 200, payload);
    return;
  }

  if (method === "GET" && pathname === "/api/help/open") {
    const userId = requireUserId(url.searchParams.get("userId"));
    const store = readStore();
    const ticket = findOpenTicket(store, userId);
    sendJson(res, 200, { ticket: ticket ? publicTicket(ticket) : null });
    return;
  }

  if (method === "POST" && pathname === "/api/help") {
    const body = await readJson(req);
    const userId = requireUserId(body.userId);
    const ticket = updateStore((store) =>
      createOrReuseTicket(store, {
        userId,
        message: body.message,
        screenshotDataUrl: body.screenshotDataUrl,
        lastStep: body.lastStep,
      })
    );
    sendJson(res, 200, { ticket, reused: ticket.reused === true });
    return;
  }

  if (method === "GET" && pathname === "/api/notifications") {
    const userId = requireUserId(url.searchParams.get("userId"));
    const store = readStore();
    sendJson(res, 200, { notifications: listNotifications(store, userId) });
    return;
  }

  if (method === "POST" && pathname === "/api/notifications/read") {
    const body = await readJson(req);
    const userId = requireUserId(body.userId);
    const notifications = updateStore((store) => markNotificationsRead(store, userId, body.ids));
    sendJson(res, 200, { notifications });
    return;
  }

  if (pathname.startsWith("/api/staff/")) {
    requireStaff(req);

    if (method === "GET" && pathname === "/api/staff/tickets") {
      const store = readStore();
      sendJson(res, 200, { tickets: store.tickets.map(publicTicket) });
      return;
    }

    const ticketMatch = pathname.match(/^\/api\/staff\/tickets\/([^/]+)(?:\/(accept|reply|close|screenshot))?$/);
    if (ticketMatch) {
      const ticketId = decodeURIComponent(ticketMatch[1]);
      const action = ticketMatch[2];

      if (method === "GET" && action === "screenshot") {
        const store = readStore();
        const ticket = requireTicket(store, ticketId);
        if (!ticket.screenshot) {
          sendJson(res, 404, { error: "Скриншот не приложен." });
          return;
        }
        const file = screenshotPath(ticket.screenshot.filename);
        if (!file || !fs.existsSync(file)) {
          sendJson(res, 404, { error: "Файл скриншота не найден." });
          return;
        }
        send(res, 200, fs.readFileSync(file), { "Content-Type": ticket.screenshot.mime });
        return;
      }

      if (method === "GET" && !action) {
        const store = readStore();
        sendJson(res, 200, { ticket: publicTicket(requireTicket(store, ticketId)) });
        return;
      }

      if (method === "POST" && action === "accept") {
        const ticket = updateStore((store) => acceptTicket(store, ticketId));
        sendJson(res, 200, { ticket });
        return;
      }

      if (method === "POST" && action === "reply") {
        const body = await readJson(req);
        const result = updateStore((store) => replyTicket(store, ticketId, body.text));
        sendJson(res, 200, result);
        return;
      }

      if (method === "POST" && action === "close") {
        const ticket = updateStore((store) => closeTicket(store, ticketId));
        sendJson(res, 200, { ticket });
        return;
      }
    }

    if (method === "GET" && pathname === "/api/staff/config") {
      const store = readStore();
      sendJson(res, 200, { config: store.config, fixtures: store.fixtures });
      return;
    }

    if (method === "PUT" && pathname === "/api/staff/config") {
      const body = await readJson(req);
      const config = updateStore((store) => {
        const next = { ...store.config };
        if (typeof body.requirePartnerCode === "boolean") next.requirePartnerCode = body.requirePartnerCode;
        if (typeof body.requireDeposit === "boolean") next.requireDeposit = body.requireDeposit;
        if (body.minDepositUsd === null || body.minDepositUsd === "") {
          next.minDepositUsd = null;
        } else if (body.minDepositUsd != null) {
          const amount = Number(body.minDepositUsd);
          if (!Number.isFinite(amount) || amount < 0) {
            const err = new Error("Сумма депозита должна быть числом.");
            err.status = 400;
            throw err;
          }
          next.minDepositUsd = amount;
        }
        if (typeof body.accessSummary === "string" && body.accessSummary.trim()) {
          next.accessSummary = body.accessSummary.trim().slice(0, 500);
        }
        next.partnerCode = PARTNER_CODE;
        store.config = next;
        return store.config;
      });
      sendJson(res, 200, { config });
      return;
    }
  }

  sendJson(res, 404, { error: "Не найдено." });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      send(res, 405, "Method not allowed", { "Content-Type": "text/plain; charset=utf-8" });
      return;
    }
    serveFile(res, publicPages(url.pathname));
  } catch (err) {
    const status = err.status || 500;
    sendJson(res, status, { error: err.message || "Ошибка сервера." });
  }
});

function start(port = PORT) {
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      resolve(address.port);
    });
  });
}

if (require.main === module) {
  start().then((port) => {
    console.log("Vektor MT5 local server: http://127.0.0.1:" + port);
    console.log("Landing:      http://127.0.0.1:" + port + "/landing");
    console.log("Mini app:     http://127.0.0.1:" + port + "/");
    console.log("Telegram sim: http://127.0.0.1:" + port + "/telegram");
    console.log("Support desk: http://127.0.0.1:" + port + "/support");
    console.log("Admin:        http://127.0.0.1:" + port + "/admin");
    console.log("Staff key:    " + STAFF_KEY);
    startTelegramAdapter({
      ensureTelegramUser(userId) {
        updateStore((store) => {
          ensureUser(store, userId);
        });
      },
      pendingOutbox() {
        return readStore().telegramOutbox.filter((item) => !item.delivered);
      },
      markOutbox(id, delivered) {
        updateStore((store) => {
          const item = store.telegramOutbox.find((row) => row.id === id);
          if (item) item.delivered = delivered;
        });
      },
    });
  });
}

module.exports = { server, start, STAFF_KEY, PORT };
