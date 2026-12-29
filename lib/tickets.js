"use strict";

const { nowIso, newId, saveScreenshot } = require("./store");
const { ensureUser } = require("./eligibility");

const OPEN_STATUSES = new Set(["open", "accepted", "replied"]);

function isOpen(ticket) {
  return OPEN_STATUSES.has(ticket.status);
}

function findOpenTicket(store, userId) {
  return store.tickets.find((ticket) => ticket.userId === userId && isOpen(ticket)) || null;
}

function publicTicket(ticket) {
  return {
    id: ticket.id,
    userId: ticket.userId,
    status: ticket.status,
    message: ticket.message,
    lastStep: ticket.lastStep,
    hasScreenshot: Boolean(ticket.screenshot),
    createdAt: ticket.createdAt,
    acceptedAt: ticket.acceptedAt,
    repliedAt: ticket.repliedAt,
    closedAt: ticket.closedAt,
    replies: ticket.replies || [],
  };
}

function createOrReuseTicket(store, { userId, message, screenshotDataUrl, lastStep }) {
  const user = ensureUser(store, userId);
  if (lastStep) user.lastStep = lastStep;
  user.updatedAt = nowIso();

  const existing = findOpenTicket(store, userId);
  if (existing) {
    if (message && String(message).trim() && String(message).trim() !== existing.message) {
      existing.followUps = existing.followUps || [];
      existing.followUps.push({ text: String(message).trim(), at: nowIso() });
    }
    const reused = publicTicket(existing);
    reused.reused = true;
    return reused;
  }

  const text = String(message || "").trim();
  if (!text) {
    const err = new Error("Опишите проблему, чтобы создать обращение.");
    err.status = 400;
    throw err;
  }

  const ticket = {
    id: newId("t"),
    userId,
    status: "open",
    message: text,
    lastStep: lastStep || user.lastStep || "home",
    screenshot: null,
    createdAt: nowIso(),
    acceptedAt: null,
    repliedAt: null,
    closedAt: null,
    replies: [],
    followUps: [],
  };

  if (screenshotDataUrl) {
    ticket.screenshot = saveScreenshot(ticket.id, screenshotDataUrl);
  }

  store.tickets.unshift(ticket);
  return publicTicket(ticket);
}

function requireTicket(store, ticketId) {
  const ticket = store.tickets.find((item) => item.id === ticketId);
  if (!ticket) {
    const err = new Error("Обращение не найдено.");
    err.status = 404;
    throw err;
  }
  return ticket;
}

function acceptTicket(store, ticketId) {
  const ticket = requireTicket(store, ticketId);
  if (ticket.status === "closed") {
    const err = new Error("Закрытое обращение нельзя принять.");
    err.status = 400;
    throw err;
  }
  if (!ticket.acceptedAt) ticket.acceptedAt = nowIso();
  if (ticket.status === "open") ticket.status = "accepted";
  return publicTicket(ticket);
}

function replyTicket(store, ticketId, text) {
  const ticket = requireTicket(store, ticketId);
  if (ticket.status === "closed") {
    const err = new Error("Закрытое обращение нельзя ответить.");
    err.status = 400;
    throw err;
  }
  const reply = String(text || "").trim();
  if (!reply) {
    const err = new Error("Введите текст ответа.");
    err.status = 400;
    throw err;
  }
  if (!ticket.acceptedAt) ticket.acceptedAt = nowIso();
  ticket.replies.push({ text: reply, at: nowIso() });
  ticket.repliedAt = nowIso();
  ticket.status = "replied";

  const user = ensureUser(store, ticket.userId);
  const notification = {
    id: newId("n"),
    userId: ticket.userId,
    ticketId: ticket.id,
    type: "support_reply",
    text: reply,
    returnStep: ticket.lastStep || user.lastStep || "home",
    createdAt: nowIso(),
    read: false,
  };
  store.notifications.unshift(notification);
  store.telegramOutbox.push({
    id: newId("tg"),
    userId: ticket.userId,
    ticketId: ticket.id,
    text:
      "Поддержка Vektor MT5 ответила по обращению.\n\n" +
      reply +
      "\n\nНажмите «Вернуться в приложение», чтобы продолжить с того же шага.",
    returnStep: notification.returnStep,
    createdAt: notification.createdAt,
    delivered: false,
  });

  return { ticket: publicTicket(ticket), notification };
}

function closeTicket(store, ticketId) {
  const ticket = requireTicket(store, ticketId);
  if (ticket.status === "closed") return publicTicket(ticket);
  if (!ticket.acceptedAt) ticket.acceptedAt = nowIso();
  ticket.closedAt = nowIso();
  ticket.status = "closed";
  return publicTicket(ticket);
}

function listNotifications(store, userId) {
  return store.notifications.filter((item) => item.userId === userId);
}

function markNotificationsRead(store, userId, ids) {
  const set = new Set(ids || []);
  store.notifications.forEach((item) => {
    if (item.userId === userId && (set.size === 0 || set.has(item.id))) {
      item.read = true;
    }
  });
  return listNotifications(store, userId);
}

module.exports = {
  isOpen,
  findOpenTicket,
  publicTicket,
  createOrReuseTicket,
  acceptTicket,
  replyTicket,
  closeTicket,
  listNotifications,
  markNotificationsRead,
  requireTicket,
};
