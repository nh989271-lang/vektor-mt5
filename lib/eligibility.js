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
      "Укажите UID аккаунта Bybit. Это только идентификатор. Пароль и другие секреты не нужны.",
  };
}

function evaluateFixture(fixture, config) {
  if (!fixture) {
    return {
      state: STATES.under_review,
      reason:
        "Заявка принята. Менеджер проверит доступ. UID используется только как идентификатор аккаунта.",
    };
  }

  if (fixture.forceState === STATES.unavailable) {
    return {
      state: STATES.unavailable,
      reason: "Сейчас не получается завершить проверку. Попробуйте ещё раз или напишите менеджеру.",
    };
  }

  if (fixture.forceState === STATES.under_review) {
    return {
      state: STATES.under_review,
      reason: "Заявка принята. Менеджер проверит доступ. UID используется только как идентификатор аккаунта.",
    };
  }

  const reasons = [];
  if (config.requirePartnerCode && !fixture.partnerRegistered) {
    reasons.push("По текущим условиям доступ пока не открыт. Если нужна помощь, напишите менеджеру.");
  }
  if (config.requireDeposit) {
    const min = Number(config.minDepositUsd);
    const have = Number(fixture.depositUsd || 0);
    if (!Number.isFinite(min) || min <= 0) {
      reasons.push("Для доступа действуют условия партнёра Vektor MT5. Подробности подскажет менеджер.");
    } else if (have < min) {
      reasons.push("По текущим условиям доступ пока не открыт. Если нужна помощь, напишите менеджеру.");
    }
  }

  if (fixture.forceState === STATES.conditions_not_met || reasons.length) {
    return {
      state: STATES.conditions_not_met,
      reason: reasons[0] || "По текущим условиям доступ пока не открыт. Если нужна помощь, напишите менеджеру.",
    };
  }

  return {
    state: STATES.accessible,
    reason: "Доступ открыт. Можно перейти к материалам Vektor MT5.",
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
