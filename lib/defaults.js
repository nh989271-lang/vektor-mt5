"use strict";

const PARTNER_CODE = "99230";
const PARTNER_LINK = "https://partner.bybit.com/b/99230";
const MANAGER_LINK = "https://t.me/yhQVQ";
const BOT_LINK = "https://t.me/vektormt5_bot";
const BOT_START_PARAM = "vektor_land1";
const BOT_START_LINK = BOT_LINK + "?start=" + BOT_START_PARAM;
const BOT_NAME = "Vektor MT5 | Трейдинг & Золото";

const STATES = {
  unverified: "unverified",
  under_review: "under_review",
  accessible: "accessible",
  conditions_not_met: "conditions_not_met",
  unavailable: "unavailable",
};

const STATE_LABELS_RU = {
  unverified: "Не проверено",
  under_review: "На проверке",
  accessible: "Доступ открыт",
  conditions_not_met: "Условия не выполнены",
  unavailable: "Временно нельзя проверить",
};

function defaultConfig() {
  return {
    requirePartnerCode: true,
    partnerCode: PARTNER_CODE,
    requireDeposit: false,
    minDepositUsd: null,
    accessSummary:
      "Доступ к инструкциям, чек-листам и поддержке Vektor MT5 для партнёров Bybit по коду 99230. UID сам по себе не подтверждает владение аккаунтом.",
  };
}

function defaultFixtures() {
  return {
    "10000001": {
      label: "Тест: доступ открыт",
      partnerRegistered: true,
      depositUsd: 0,
      forceState: "accessible",
    },
    "10000002": {
      label: "Тест: условия не выполнены",
      partnerRegistered: false,
      depositUsd: 0,
      forceState: "conditions_not_met",
    },
    "10000003": {
      label: "Тест: на проверке",
      partnerRegistered: true,
      depositUsd: 0,
      forceState: "under_review",
    },
    "10000004": {
      label: "Тест: временно нельзя проверить",
      partnerRegistered: true,
      depositUsd: 0,
      forceState: "unavailable",
    },
  };
}

module.exports = {
  PARTNER_CODE,
  PARTNER_LINK,
  MANAGER_LINK,
  BOT_LINK,
  BOT_START_PARAM,
  BOT_START_LINK,
  BOT_NAME,
  STATES,
  STATE_LABELS_RU,
  defaultConfig,
  defaultFixtures,
};
