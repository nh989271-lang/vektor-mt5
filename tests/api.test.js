"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vektor-mt5-"));
process.env.VEKTOR_DATA_DIR = dataDir;
process.env.SUPPORT_STAFF_KEY = "test-staff-key";
process.env.PORT = "0";
delete process.env.TELEGRAM_BOT_TOKEN;

const { start, server } = require("../server");

async function req(port, pathname, options = {}) {
  const res = await fetch("http://127.0.0.1:" + port + pathname, options);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { res, json, text };
}

async function run() {
  const port = await start(0);
  const userId = "local_tester";
  const staff = { "Content-Type": "application/json", "X-Staff-Key": "test-staff-key" };

  const health = await req(port, "/api/health");
  assert.equal(health.res.status, 200);
  assert.equal(health.json.partnerCode, "99230");
  assert.equal(health.json.partnerLink, "https://partner.bybit.com/b/99230");
  assert.equal(health.json.managerLink, "https://t.me/yhQVQ");
  assert.equal(health.json.botLink, "https://t.me/vektormt5_bot");
  assert.equal(health.json.botStartLink, "https://t.me/vektormt5_bot?start=vektor_land1");
  assert.equal(health.json.telegramConfigured, false);

  const landing = await req(port, "/landing");
  assert.equal(landing.res.status, 200);
  assert.match(landing.text, /https:\/\/t\.me\/vektormt5_bot\?start=vektor_land1/);
  assert.match(landing.text, /99230/);
  assert.match(landing.text, /https:\/\/partner\.bybit\.com\/b\/99230/);
  assert.match(landing.text, /https:\/\/t\.me\/yhQVQ/);
  assert.match(landing.text, /telegram\.html\?start=vektor_land1/);
  assert.doesNotMatch(landing.text, /falcon/i);
  assert.doesNotMatch(landing.text, /100\s*USD|100\$|\$100/);

  const telegram = await req(port, "/telegram?start=vektor_land1");
  assert.equal(telegram.res.status, 200);
  assert.match(telegram.text, /vektor_land1/);
  assert.match(telegram.text, /return", step/);

  const home = await req(port, "/");
  assert.equal(home.res.status, 200);
  assert.match(home.text, /99230/);
  assert.match(home.text, /https:\/\/partner\.bybit\.com\/b\/99230/);
  assert.match(home.text, /https:\/\/t\.me\/yhQVQ/);
  assert.match(home.text, /У меня есть аккаунт Bybit/);
  assert.match(home.text, /onclick="goVerify\(\)"/);
  assert.match(home.text, /Зарегистрироваться на Bybit/);
  assert.match(home.text, /helpStaticUi/);
  assert.match(home.text, /helpTicketUi/);
  assert.match(home.text, /Кабинет Vektor MT5/);
  assert.doesNotMatch(home.text, /10000001/);
  assert.doesNotMatch(home.text, /GitHub Pages/);
  assert.doesNotMatch(home.text, /первой версии|Первая версия/);
  assert.doesNotMatch(home.text, /администратор/i);

  const appJs = await req(port, "/app.js");
  assert.equal(appJs.res.status, 200);
  assert.match(appJs.text, /github\.io/);
  assert.match(appJs.text, /under_review/);
  assert.doesNotMatch(appJs.text, /10000001/);
  assert.doesNotMatch(appJs.text, /не ответ Bybit/);

  const me = await req(port, "/api/me?userId=" + userId);
  assert.equal(me.json.state, "unverified");

  const accessible = await req(port, "/api/eligibility/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, uid: "10000001" }),
  });
  assert.equal(accessible.json.state, "accessible");

  const denied = await req(port, "/api/eligibility/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: "local_denied", uid: "10000002" }),
  });
  assert.equal(denied.json.state, "conditions_not_met");
  assert.match(denied.json.reason, /менеджер/);

  const review = await req(port, "/api/eligibility/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: "local_review", uid: "10000003" }),
  });
  assert.equal(review.json.state, "under_review");

  const unavailable = await req(port, "/api/eligibility/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: "local_unavail", uid: "10000004" }),
  });
  assert.equal(unavailable.json.state, "unavailable");

  const unknown = await req(port, "/api/eligibility/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: "local_unknown", uid: "12345678" }),
  });
  assert.equal(unknown.json.state, "under_review");

  const config = await req(port, "/api/config/public");
  assert.equal(config.json.requireDeposit, false);
  assert.equal(config.json.partnerCode, "99230");

  const noStaff = await req(port, "/api/staff/tickets");
  assert.equal(noStaff.res.status, 401);

  const created = await req(port, "/api/help", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userId,
      message: "Не открывается проверка",
      lastStep: "verify",
    }),
  });
  assert.equal(created.res.status, 200);
  assert.equal(created.json.reused, false);
  const ticketId = created.json.ticket.id;

  const reused = await req(port, "/api/help", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userId,
      message: "Повторный клик",
      lastStep: "verify",
    }),
  });
  assert.equal(reused.json.reused, true);
  assert.equal(reused.json.ticket.id, ticketId);

  const listed = await req(port, "/api/staff/tickets", { headers: staff });
  assert.equal(listed.json.tickets.length, 1);

  const accepted = await req(port, "/api/staff/tickets/" + ticketId + "/accept", {
    method: "POST",
    headers: staff,
    body: "{}",
  });
  assert.ok(accepted.json.ticket.acceptedAt);

  const replied = await req(port, "/api/staff/tickets/" + ticketId + "/reply", {
    method: "POST",
    headers: staff,
    body: JSON.stringify({ text: "Проверьте тестовый UID 10000001." }),
  });
  assert.ok(replied.json.ticket.repliedAt);
  assert.equal(replied.json.notification.returnStep, "verify");

  const notes = await req(port, "/api/notifications?userId=" + userId);
  assert.equal(notes.json.notifications.length, 1);
  assert.equal(notes.json.notifications[0].returnStep, "verify");

  const closed = await req(port, "/api/staff/tickets/" + ticketId + "/close", {
    method: "POST",
    headers: staff,
    body: "{}",
  });
  assert.ok(closed.json.ticket.closedAt);

  const afterClose = await req(port, "/api/help", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userId,
      message: "Новый вопрос после закрытия",
      lastStep: "home",
    }),
  });
  assert.equal(afterClose.json.reused, false);
  assert.notEqual(afterClose.json.ticket.id, ticketId);

  const admin = await req(port, "/api/staff/config", {
    method: "PUT",
    headers: staff,
    body: JSON.stringify({ requireDeposit: false, requirePartnerCode: true }),
  });
  assert.equal(admin.json.config.partnerCode, "99230");
  assert.equal(admin.json.config.requireDeposit, false);

  console.log("All API tests passed");
}

run()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
