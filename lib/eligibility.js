"use strict";

const { STATES, STATE_LABELS_RU } = require("./defaults");
const { nowIso } = require("./store");

function normalizeUid(uid) {
  return String(uid || "").trim();
}

function isValidUid(uid) {
  return /^[0-9]{5,16}$/.test(uid);
}

function publicConfig(config) {
  return {
    requirePartnerCode: Boolean(config.requirePartnerCode),
    partnerCode: config.partnerCode,
    requireDeposit: Boolean(config.requireDeposit),
    minDepositUsd: config.requireDeposit ? config.minDepositUsd : null,
    accessSummary: config.accessSummary,
    uidNotice:
      "UID — только идентификатор. Он не подтверждает, что аккаунт принадлежит вам. Для первой версии используется тестовая проверка, без отправки данных на Bybit.",
  };
}

function evaluateFixture(fixture, config) {
  if (!fixture) {
    return {
      state: STATES.under_review,
      reason:
        "UID принят как идентификатор, но владение аккаунтом не подтверждено. Заявка ожидает проверки из разрешённого источника.",
    };
  }

  if (fixture.forceState === STATES.unavailable) {
    return {
      state: STATES.unavailable,
      reason: "Источник проверки временно недоступен. Повторите попытку позже.",
    };
  }

  if (fixture.forceState === STATES.under_review) {
    return {
      state: STATES.under_review,
      reason: "Заявка принята и находится на проверке. UID сам по себе не открывает доступ.",
    };
  }

  const reasons = [];
  if (config.requirePartnerCode && !fixture.partnerRegistered) {
    reasons.push("Аккаунт не отмечен как зарегистрированный через партнёрский код " + config.partnerCode + ".");
  }
  if (config.requireDeposit) {
    const min = Number(config.minDepositUsd);
    const have = Number(fixture.depositUsd || 0);
    if (!Number.isFinite(min) || min <= 0) {
      reasons.push("Включено условие депозита, но сумма не задана администратором.");
    } else if (have < min) {
      reasons.push("Тестовые данные не выполняют условие депозита, заданное администратором.");
    }
  }

  if (fixture.forceState === STATES.conditions_not_met || reasons.length) {
    return {
      state: STATES.conditions_not_met,
      reason: reasons[0] || "Тестовые данные не выполняют текущие условия доступа.",
    };
  }

  return {
    state: STATES.accessible,
    reason: "Тестовые данные выполняют текущие условия доступа. Это локальная проверка, не ответ Bybit.",
  };
}

function ensureUser(store, userId) {
  if (!store.users[userId]) {
    store.users[userId] = {
      userId,
      uid: null,
      state: STATES.unverified,
      reason: "Проверка ещё не запускалась.",
      lastStep: "home",
      checkedAt: null,
      updatedAt: nowIso(),
    };
  }
  return store.users[userId];
}

function statusPayload(user) {
  return {
    userId: user.userId,
    uid: user.uid,
    state: user.state,
    stateLabel: STATE_LABELS_RU[user.state] || user.state,
    reason: user.reason,
    lastStep: user.lastStep,
    checkedAt: user.checkedAt,
    updatedAt: user.updatedAt,
  };
}

function checkEligibility(store, { userId, uid }) {
  const user = ensureUser(store, userId);
  const cleanUid = normalizeUid(uid);
  if (!isValidUid(cleanUid)) {
    const err = new Error("Введите UID Bybit: только цифры, от 5 до 16 символов.");
    err.status = 400;
    throw err;
  }

  const fixture = store.fixtures[cleanUid] || null;
  const result = evaluateFixture(fixture, store.config);
  user.uid = cleanUid;
  user.state = result.state;
  user.reason = result.reason;
  user.checkedAt = nowIso();
  user.updatedAt = user.checkedAt;
  user.lastStep = "verify";
  return statusPayload(user);
}

function retryEligibility(store, { userId }) {
  const user = ensureUser(store, userId);
  if (!user.uid) {
    const err = new Error("Сначала укажите UID.");
    err.status = 400;
    throw err;
  }
  return checkEligibility(store, { userId, uid: user.uid });
}

module.exports = {
  normalizeUid,
  isValidUid,
  publicConfig,
  evaluateFixture,
  ensureUser,
  statusPayload,
  checkEligibility,
  retryEligibility,
};
