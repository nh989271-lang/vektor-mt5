"use strict";

const { BOT_NAME, MANAGER_LINK, PARTNER_CODE } = require("./defaults");

function telegramConfigured() {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_TOKEN.trim());
}

function webAppUrl() {
  return (process.env.TELEGRAM_WEBAPP_URL || "").trim();
}

async function telegramApi(method, payload) {
  const token = process.env.TELEGRAM_BOT_TOKEN.trim();
  const res = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) {
    const err = new Error(data.description || "Telegram API error");
    err.status = 502;
    throw err;
  }
  return data.result;
}

function startKeyboard() {
  const url = webAppUrl();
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

function returnKeyboard(returnStep) {
  const url = webAppUrl();
  if (!url) {
    return { inline_keyboard: [[{ text: "Позвать менеджера", url: MANAGER_LINK }]] };
  }
  const join = url.includes("?") ? "&" : "?";
  return {
    inline_keyboard: [
      [{ text: "Вернуться в приложение", web_app: { url: url + join + "return=" + encodeURIComponent(returnStep || "home") } }],
    ],
  };
}

async function handleUpdate(update, storeApi) {
  const message = update.message || update.edited_message;
  if (!message || !message.chat) return;
  const chatId = message.chat.id;
  const text = String(message.text || "").trim();
  const userId = "tg_" + String(message.from && message.from.id ? message.from.id : chatId);

  if (text === "/start" || text.startsWith("/start ")) {
    storeApi.ensureTelegramUser(userId);
    const fromLanding = text.slice(7).trim() === "vektor_land1";
    const intro =
      BOT_NAME +
      "\n\nИнструменты, гайды и поддержка для торговли золотом и Forex на Bybit MT5.\n\n" +
      (fromLanding
        ? "Вы пришли со страницы Vektor MT5. Команда Start уже получена.\n\n"
        : "") +
      "Если аккаунт Bybit уже есть — откройте приложение и укажите UID. UID только идентифицирует аккаунт и сам по себе не подтверждает владение.\n" +
      "Если аккаунта ещё нет — в приложении откроется гид регистрации с партнёрским кодом " +
      PARTNER_CODE +
      ".";
    await telegramApi("sendMessage", {
      chat_id: chatId,
      text: intro,
      reply_markup: startKeyboard(),
    });
    return;
  }

  if (text === "/help" || text.toLowerCase() === "помощь") {
    await telegramApi("sendMessage", {
      chat_id: chatId,
      text: "Откройте приложение и нажмите «Позвать менеджера», либо напишите куратору: " + MANAGER_LINK,
      reply_markup: startKeyboard(),
    });
  }
}

async function deliverOutbox(storeApi) {
  if (!telegramConfigured()) return;
  const pending = storeApi.pendingOutbox();
  for (const item of pending) {
    if (!String(item.userId).startsWith("tg_")) {
      storeApi.markOutbox(item.id, true);
      continue;
    }
    const chatId = item.userId.slice(3);
    try {
      await telegramApi("sendMessage", {
        chat_id: chatId,
        text: item.text,
        reply_markup: returnKeyboard(item.returnStep),
      });
      storeApi.markOutbox(item.id, true);
    } catch (err) {
      console.error("Telegram delivery failed:", err.message);
    }
  }
}

function startTelegramAdapter(storeApi) {
  if (!telegramConfigured()) {
    console.log("Telegram token is not set. Use the local simulator at /telegram");
    return { stop() {} };
  }
  if (!webAppUrl()) {
    console.log("TELEGRAM_WEBAPP_URL is empty. Bot messages will work, but the mini app button needs a public HTTPS URL.");
  }

  let offset = 0;
  let stopped = false;

  async function poll() {
    while (!stopped) {
      try {
        const updates = await telegramApi("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] });
        for (const update of updates) {
          offset = update.update_id + 1;
          await handleUpdate(update, storeApi);
        }
        await deliverOutbox(storeApi);
      } catch (err) {
        console.error("Telegram poll error:", err.message);
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
  }

  poll();
  console.log("Telegram adapter started with the configured bot token.");
  return {
    stop() {
      stopped = true;
    },
  };
}

module.exports = {
  telegramConfigured,
  webAppUrl,
  startTelegramAdapter,
  handleUpdate,
  deliverOutbox,
};
