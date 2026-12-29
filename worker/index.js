const PARTNER_CODE = "99230";
const PARTNER_LINK = "https://partner.bybit.com/b/99230";
const MANAGER_LINK = "https://t.me/yhQVQ";
const BOT_LINK = "https://t.me/vektormt5_bot";
const BOT_START_LINK = BOT_LINK + "?start=vektor_land1";
const BOT_NAME = "Vektor MT5 | Трейдинг & Золото";

const STATE_LABELS_RU = {
  unverified: "Не проверено",
  under_review: "На проверке",
  accessible: "Доступ открыт",
  conditions_not_met: "Условия не выполнены",
  unavailable: "Временно нельзя проверить",
};

const PAGE_MAP = {
  "/": "/index.html",
  "/landing": "/landing.html",
  "/support": "/support.html",
  "/admin": "/admin.html",
  "/telegram": "/telegram.html",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function error(message, status = 400) {
  return json({ error: message }, status);
}

function nowIso() {
  return new Date().toISOString();
}

function newId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return prefix + "_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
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

function staffKey(env) {
  return String(env.SUPPORT_STAFF_KEY || "").trim();
}

function requireStaff(request, env) {
  const expected = staffKey(env);
  if (!expected) {
    const err = new Error("Ключ поддержки не задан.");
    err.status = 503;
    throw err;
  }
  const header = request.headers.get("X-Staff-Key") || "";
  const url = new URL(request.url);
  if (header !== expected && url.searchParams.get("staffKey") !== expected) {
    const err = new Error("Только авторизованная поддержка может открыть этот раздел.");
    err.status = 401;
    throw err;
  }
}

async function readJson(request) {
  const text = await request.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const err = new Error("Некорректный JSON.");
    err.status = 400;
    throw err;
  }
}

async function getConfig(db) {
  const row = await db.prepare("SELECT json FROM config WHERE id = 1").first();
  return row ? JSON.parse(row.json) : {
    requirePartnerCode: true,
    partnerCode: PARTNER_CODE,
    requireDeposit: false,
    minDepositUsd: null,
    accessSummary: "Гайды, чек-листы и сопровождение для партнёров Bybit, зарегистрированных через Vektor MT5.",
  };
}

async function getFixtures(db) {
  const { results } = await db.prepare("SELECT uid, json FROM fixtures").all();
  const fixtures = {};
  for (const row of results || []) fixtures[row.uid] = JSON.parse(row.json);
  return fixtures;
}

function publicConfig(config) {
  return {
    requirePartnerCode: Boolean(config.requirePartnerCode),
    partnerCode: config.partnerCode,
    requireDeposit: Boolean(config.requireDeposit),
    minDepositUsd: config.requireDeposit ? config.minDepositUsd : null,
    accessSummary: config.accessSummary,
    uidNotice: "Укажите UID аккаунта Bybit. Это только идентификатор. Пароль и другие секреты не нужны.",
  };
}

function evaluateFixture(fixture, config) {
  if (!fixture) {
    return {
      state: "under_review",
      reason: "Заявка принята. Менеджер проверит доступ. UID используется только как идентификатор аккаунта.",
    };
  }
  if (fixture.forceState === "unavailable") {
    return { state: "unavailable", reason: "Сейчас не получается завершить проверку. Попробуйте ещё раз или напишите менеджеру." };
  }
  if (fixture.forceState === "under_review") {
    return { state: "under_review", reason: "Заявка принята. Менеджер проверит доступ. UID используется только как идентификатор аккаунта." };
  }
  const reasons = [];
  if (config.requirePartnerCode && !fixture.partnerRegistered) {
    reasons.push("По текущим условиям доступ пока не открыт. Если нужна помощь, напишите менеджеру.");
  }
  if (config.requireDeposit) {
    const min = Number(config.minDepositUsd);
    const have = Number(fixture.depositUsd || 0);
    if (!Number.isFinite(min) || min <= 0 || have < min) {
      reasons.push("По текущим условиям доступ пока не открыт. Если нужна помощь, напишите менеджеру.");
    }
  }
  if (fixture.forceState === "conditions_not_met" || reasons.length) {
    return { state: "conditions_not_met", reason: reasons[0] || "По текущим условиям доступ пока не открыт. Если нужна помощь, напишите менеджеру." };
  }
  return { state: "accessible", reason: "Доступ открыт. Можно перейти к материалам Vektor MT5." };
}

function statusPayload(user) {
  return {
    userId: user.user_id,
    uid: user.uid,
    state: user.state,
    stateLabel: STATE_LABELS_RU[user.state] || user.state,
    reason: user.reason,
    lastStep: user.last_step,
    checkedAt: user.checked_at,
    updatedAt: user.updated_at,
  };
}

async function ensureUser(db, userId) {
  let user = await db.prepare("SELECT * FROM users WHERE user_id = ?").bind(userId).first();
  if (!user) {
    const now = nowIso();
    await db.prepare(
      "INSERT INTO users (user_id, uid, state, reason, last_step, checked_at, updated_at) VALUES (?, NULL, 'unverified', ?, 'home', NULL, ?)"
    ).bind(userId, "Введите UID, чтобы отправить заявку на доступ.", now).run();
    user = await db.prepare("SELECT * FROM users WHERE user_id = ?").bind(userId).first();
  }
  return user;
}

function parseTicket(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    status: row.status,
    message: row.message,
    lastStep: row.last_step,
    hasScreenshot: Boolean(row.screenshot_mime),
    createdAt: row.created_at,
    acceptedAt: row.accepted_at,
    repliedAt: row.replied_at,
    closedAt: row.closed_at,
    replies: JSON.parse(row.replies_json || "[]"),
    screenshotMime: row.screenshot_mime,
    screenshotB64: row.screenshot_b64,
  };
}

function publicTicket(ticket) {
  return {
    id: ticket.id,
    userId: ticket.userId,
    status: ticket.status,
    message: ticket.message,
    lastStep: ticket.lastStep,
    hasScreenshot: ticket.hasScreenshot,
    createdAt: ticket.createdAt,
    acceptedAt: ticket.acceptedAt,
    repliedAt: ticket.repliedAt,
    closedAt: ticket.closedAt,
    replies: ticket.replies || [],
  };
}

async function findOpenTicket(db, userId) {
  const row = await db.prepare(
    "SELECT * FROM tickets WHERE user_id = ? AND status IN ('open','accepted','replied') ORDER BY created_at DESC LIMIT 1"
  ).bind(userId).first();
  return parseTicket(row);
}

function parseScreenshot(dataUrl) {
  if (!dataUrl) return null;
  const match = String(dataUrl).match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    const err = new Error("Поддерживаются только изображения PNG, JPEG или WebP.");
    err.status = 400;
    throw err;
  }
  const raw = atob(match[2]);
  if (raw.length > 1.5 * 1024 * 1024) {
    const err = new Error("Скриншот слишком большой. Максимум 1,5 МБ.");
    err.status = 400;
    throw err;
  }
  return { mime: match[1] === "image/jpg" ? "image/jpeg" : match[1], b64: match[2] };
}

async function telegramApi(env, method, payload) {
  const token = String(env.TELEGRAM_BOT_TOKEN || "").trim();
  if (!token) return null;
  const res = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return res.json().catch(() => ({}));
}

function startKeyboard(env) {
  const url = String(env.TELEGRAM_WEBAPP_URL || "").trim();
  const rows = [];
  if (url) {
    const join = url.includes("?") ? "&" : "?";
    rows.push([{ text: "Открыть Vektor MT5", web_app: { url } }]);
    rows.push([{ text: "У меня есть аккаунт Bybit", web_app: { url: url + join + "return=verify" } }]);
    rows.push([{ text: "Нет аккаунта — как открыть", web_app: { url: url + join + "return=register" } }]);
  }
  rows.push([{ text: "Позвать менеджера", url: MANAGER_LINK }]);
  return { inline_keyboard: rows };
}

async function handleTelegramUpdate(env, db, update) {
  const message = update.message || update.edited_message;
  if (!message || !message.chat) return;
  const text = String(message.text || "").trim();
  const userId = "tg_" + String(message.from && message.from.id ? message.from.id : message.chat.id);
  if (text === "/start" || text.startsWith("/start ")) {
    await ensureUser(db, userId);
    const fromLanding = text.slice(7).trim() === "vektor_land1";
    const intro =
      BOT_NAME +
      "\n\nИнструменты, гайды и поддержка для торговли золотом и Forex на Bybit MT5.\n\n" +
      (fromLanding ? "Вы пришли со страницы Vektor MT5. Команда Start уже получена.\n\n" : "") +
      "Если аккаунт Bybit уже есть — откройте приложение и укажите UID.\n" +
      "Если аккаунта ещё нет — в приложении откроется гид регистрации с партнёрским кодом 99230.";
    await telegramApi(env, "sendMessage", {
      chat_id: message.chat.id,
      text: intro,
      reply_markup: startKeyboard(env),
    });
  }
}

async function notifyTelegram(env, userId, text, returnStep) {
  if (!String(userId).startsWith("tg_")) return;
  const url = String(env.TELEGRAM_WEBAPP_URL || "").trim();
  const payload = {
    chat_id: userId.slice(3),
    text,
  };
  if (url) {
    const join = url.includes("?") ? "&" : "?";
    payload.reply_markup = {
      inline_keyboard: [[{ text: "Вернуться в приложение", web_app: { url: url + join + "return=" + encodeURIComponent(returnStep || "home") } }]],
    };
  }
  await telegramApi(env, "sendMessage", payload);
}

async function handleApi(request, env, url) {
  const db = env.DB;
  const method = request.method;
  const pathname = url.pathname;

  if (method === "GET" && pathname === "/api/health") {
    return json({
      ok: true,
      runtime: "cloudflare",
      bot: BOT_NAME,
      telegramConfigured: Boolean(String(env.TELEGRAM_BOT_TOKEN || "").trim()),
      partnerCode: PARTNER_CODE,
      partnerLink: PARTNER_LINK,
      managerLink: MANAGER_LINK,
      botLink: BOT_LINK,
      botStartLink: BOT_START_LINK,
    });
  }

  if (method === "GET" && pathname === "/api/config/public") {
    const config = await getConfig(db);
    return json({ ...publicConfig(config), partnerLink: PARTNER_LINK, managerLink: MANAGER_LINK, botLink: BOT_LINK });
  }

  if (method === "GET" && pathname === "/api/me") {
    const user = await ensureUser(db, requireUserId(url.searchParams.get("userId")));
    return json(statusPayload(user));
  }

  if (method === "POST" && pathname === "/api/progress") {
    const body = await readJson(request);
    const userId = requireUserId(body.userId);
    await ensureUser(db, userId);
    await db.prepare("UPDATE users SET last_step = ?, updated_at = ? WHERE user_id = ?")
      .bind(String(body.lastStep || "home").slice(0, 40), nowIso(), userId).run();
    return json(statusPayload(await ensureUser(db, userId)));
  }

  if (method === "POST" && pathname === "/api/eligibility/check") {
    const body = await readJson(request);
    const userId = requireUserId(body.userId);
    const uid = String(body.uid || "").trim();
    if (!/^[0-9]{5,16}$/.test(uid)) return error("Введите UID Bybit: только цифры, от 5 до 16 символов.");
    await ensureUser(db, userId);
    const fixtures = await getFixtures(db);
    const config = await getConfig(db);
    const result = evaluateFixture(fixtures[uid] || null, config);
    const now = nowIso();
    await db.prepare("UPDATE users SET uid = ?, state = ?, reason = ?, last_step = 'verify', checked_at = ?, updated_at = ? WHERE user_id = ?")
      .bind(uid, result.state, result.reason, now, now, userId).run();
    return json(statusPayload(await ensureUser(db, userId)));
  }

  if (method === "POST" && pathname === "/api/eligibility/retry") {
    const body = await readJson(request);
    const userId = requireUserId(body.userId);
    const user = await ensureUser(db, userId);
    if (!user.uid) return error("Сначала укажите UID.");
    const retryUrl = new URL(request.url);
    const retryReq = new Request(retryUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, uid: user.uid }),
    });
    return handleApi(retryReq, env, new URL("/api/eligibility/check", retryUrl));
  }

  if (method === "GET" && pathname === "/api/help/open") {
    const ticket = await findOpenTicket(db, requireUserId(url.searchParams.get("userId")));
    return json({ ticket: ticket ? publicTicket(ticket) : null });
  }

  if (method === "POST" && pathname === "/api/help") {
    const body = await readJson(request);
    const userId = requireUserId(body.userId);
    await ensureUser(db, userId);
    if (body.lastStep) {
      await db.prepare("UPDATE users SET last_step = ?, updated_at = ? WHERE user_id = ?")
        .bind(String(body.lastStep).slice(0, 40), nowIso(), userId).run();
    }
    const existing = await findOpenTicket(db, userId);
    if (existing) {
      const reused = publicTicket(existing);
      reused.reused = true;
      return json({ ticket: reused, reused: true });
    }
    const text = String(body.message || "").trim();
    if (!text) return error("Опишите проблему, чтобы создать обращение.");
    const shot = parseScreenshot(body.screenshotDataUrl);
    const id = newId("t");
    const user = await ensureUser(db, userId);
    await db.prepare(
      "INSERT INTO tickets (id, user_id, status, message, last_step, screenshot_mime, screenshot_b64, created_at, replies_json, follow_ups_json) VALUES (?, ?, 'open', ?, ?, ?, ?, ?, '[]', '[]')"
    ).bind(id, userId, text, body.lastStep || user.last_step || "home", shot && shot.mime, shot && shot.b64, nowIso()).run();
    const created = parseTicket(await db.prepare("SELECT * FROM tickets WHERE id = ?").bind(id).first());
    return json({ ticket: publicTicket(created), reused: false });
  }

  if (method === "GET" && pathname === "/api/notifications") {
    const userId = requireUserId(url.searchParams.get("userId"));
    const { results } = await db.prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC").bind(userId).all();
    return json({
      notifications: (results || []).map((row) => ({
        id: row.id,
        userId: row.user_id,
        ticketId: row.ticket_id,
        type: row.type,
        text: row.text,
        returnStep: row.return_step,
        createdAt: row.created_at,
        read: Boolean(row.read),
      })),
    });
  }

  if (method === "POST" && pathname === "/api/notifications/read") {
    const body = await readJson(request);
    const userId = requireUserId(body.userId);
    const ids = Array.isArray(body.ids) ? body.ids : [];
    if (!ids.length) {
      await db.prepare("UPDATE notifications SET read = 1 WHERE user_id = ?").bind(userId).run();
    } else {
      for (const id of ids) {
        await db.prepare("UPDATE notifications SET read = 1 WHERE user_id = ? AND id = ?").bind(userId, id).run();
      }
    }
    const { results } = await db.prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC").bind(userId).all();
    return json({
      notifications: (results || []).map((row) => ({
        id: row.id,
        userId: row.user_id,
        ticketId: row.ticket_id,
        type: row.type,
        text: row.text,
        returnStep: row.return_step,
        createdAt: row.created_at,
        read: Boolean(row.read),
      })),
    });
  }

  if (pathname.startsWith("/api/staff/")) {
    requireStaff(request, env);

    if (method === "GET" && pathname === "/api/staff/tickets") {
      const { results } = await db.prepare("SELECT * FROM tickets ORDER BY created_at DESC").all();
      return json({ tickets: (results || []).map((row) => publicTicket(parseTicket(row))) });
    }

    const ticketMatch = pathname.match(/^\/api\/staff\/tickets\/([^/]+)(?:\/(accept|reply|close|screenshot))?$/);
    if (ticketMatch) {
      const ticketId = decodeURIComponent(ticketMatch[1]);
      const action = ticketMatch[2];
      const row = await db.prepare("SELECT * FROM tickets WHERE id = ?").bind(ticketId).first();
      if (!row) return error("Обращение не найдено.", 404);
      const ticket = parseTicket(row);

      if (method === "GET" && action === "screenshot") {
        if (!ticket.screenshotB64) return error("Скриншот не приложен.", 404);
        const binary = Uint8Array.from(atob(ticket.screenshotB64), (c) => c.charCodeAt(0));
        return new Response(binary, { headers: { "Content-Type": ticket.screenshotMime || "application/octet-stream" } });
      }
      if (method === "GET" && !action) return json({ ticket: publicTicket(ticket) });

      if (method === "POST" && action === "accept") {
        if (ticket.status === "closed") return error("Закрытое обращение нельзя принять.");
        const acceptedAt = ticket.acceptedAt || nowIso();
        const status = ticket.status === "open" ? "accepted" : ticket.status;
        await db.prepare("UPDATE tickets SET status = ?, accepted_at = ? WHERE id = ?").bind(status, acceptedAt, ticketId).run();
        return json({ ticket: publicTicket(parseTicket(await db.prepare("SELECT * FROM tickets WHERE id = ?").bind(ticketId).first())) });
      }

      if (method === "POST" && action === "reply") {
        if (ticket.status === "closed") return error("Закрытое обращение нельзя ответить.");
        const body = await readJson(request);
        const reply = String(body.text || "").trim();
        if (!reply) return error("Введите текст ответа.");
        const replies = ticket.replies.concat([{ text: reply, at: nowIso() }]);
        const acceptedAt = ticket.acceptedAt || nowIso();
        const repliedAt = nowIso();
        await db.prepare("UPDATE tickets SET status = 'replied', accepted_at = ?, replied_at = ?, replies_json = ? WHERE id = ?")
          .bind(acceptedAt, repliedAt, JSON.stringify(replies), ticketId).run();
        const notification = {
          id: newId("n"),
          userId: ticket.userId,
          ticketId,
          type: "support_reply",
          text: reply,
          returnStep: ticket.lastStep || "home",
          createdAt: nowIso(),
          read: false,
        };
        await db.prepare(
          "INSERT INTO notifications (id, user_id, ticket_id, type, text, return_step, created_at, read) VALUES (?, ?, ?, ?, ?, ?, ?, 0)"
        ).bind(notification.id, notification.userId, ticketId, notification.type, reply, notification.returnStep, notification.createdAt).run();
        await notifyTelegram(
          env,
          ticket.userId,
          "Поддержка Vektor MT5 ответила по обращению.\n\n" + reply + "\n\nНажмите «Вернуться в приложение», чтобы продолжить с того же шага.",
          notification.returnStep
        );
        return json({
          ticket: publicTicket(parseTicket(await db.prepare("SELECT * FROM tickets WHERE id = ?").bind(ticketId).first())),
          notification,
        });
      }

      if (method === "POST" && action === "close") {
        const acceptedAt = ticket.acceptedAt || nowIso();
        await db.prepare("UPDATE tickets SET status = 'closed', accepted_at = ?, closed_at = ? WHERE id = ?")
          .bind(acceptedAt, ticket.closedAt || nowIso(), ticketId).run();
        return json({ ticket: publicTicket(parseTicket(await db.prepare("SELECT * FROM tickets WHERE id = ?").bind(ticketId).first())) });
      }
    }

    if (method === "GET" && pathname === "/api/staff/config") {
      return json({ config: await getConfig(db), fixtures: await getFixtures(db) });
    }

    if (method === "PUT" && pathname === "/api/staff/config") {
      const body = await readJson(request);
      const next = { ...(await getConfig(db)) };
      if (typeof body.requirePartnerCode === "boolean") next.requirePartnerCode = body.requirePartnerCode;
      if (typeof body.requireDeposit === "boolean") next.requireDeposit = body.requireDeposit;
      if (body.minDepositUsd === null || body.minDepositUsd === "") next.minDepositUsd = null;
      else if (body.minDepositUsd != null) {
        const amount = Number(body.minDepositUsd);
        if (!Number.isFinite(amount) || amount < 0) return error("Сумма депозита должна быть числом.");
        next.minDepositUsd = amount;
      }
      if (typeof body.accessSummary === "string" && body.accessSummary.trim()) {
        next.accessSummary = body.accessSummary.trim().slice(0, 500);
      }
      next.partnerCode = PARTNER_CODE;
      await db.prepare("UPDATE config SET json = ? WHERE id = 1").bind(JSON.stringify(next)).run();
      return json({ config: next });
    }
  }

  return error("Не найдено.", 404);
}

async function serveAsset(request, env, pathname) {
  const mapped = PAGE_MAP[pathname] || pathname;
  const assetUrl = new URL(mapped + new URL(request.url).search, request.url);
  return env.ASSETS.fetch(new Request(assetUrl, request));
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname === "/telegram/webhook" && request.method === "POST") {
        if (!String(env.TELEGRAM_BOT_TOKEN || "").trim()) {
          return error("Telegram token is not configured.", 503);
        }
        const update = await readJson(request);
        await handleTelegramUpdate(env, env.DB, update);
        return json({ ok: true });
      }
      if (url.pathname.startsWith("/api/")) {
        return await handleApi(request, env, url);
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method not allowed", { status: 405 });
      }
      return await serveAsset(request, env, url.pathname);
    } catch (err) {
      return error(err.message || "Ошибка сервера.", err.status || 500);
    }
  },
};
