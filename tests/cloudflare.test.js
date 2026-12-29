"use strict";

const assert = require("assert");

const BASE = process.env.CF_BASE || "http://127.0.0.1:8788";
const STAFF = process.env.SUPPORT_STAFF_KEY || "vektor-cf-local";

async function req(pathname, options = {}) {
  const res = await fetch(BASE + pathname, options);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { res, json, text };
}

async function run() {
  const health = await req("/api/health");
  assert.equal(health.res.status, 200);
  assert.equal(health.json.runtime, "cloudflare");
  assert.equal(health.json.partnerCode, "99230");
  assert.equal(health.json.telegramConfigured, false);

  const home = await req("/");
  assert.equal(home.res.status, 200);
  assert.match(home.text, /Vektor MT5/);
  assert.match(home.text, /goVerify/);

  const landing = await req("/landing");
  assert.equal(landing.res.status, 200);
  assert.match(landing.text, /vektormt5_bot/);

  const userId = "cf_tester";
  const me = await req("/api/me?userId=" + userId);
  assert.equal(me.json.state, "unverified");

  const accessible = await req("/api/eligibility/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, uid: "10000001" }),
  });
  assert.equal(accessible.json.state, "accessible");

  const denied = await req("/api/eligibility/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: "cf_denied", uid: "10000002" }),
  });
  assert.equal(denied.json.state, "conditions_not_met");

  const noStaff = await req("/api/staff/tickets");
  assert.equal(noStaff.res.status, 401);

  const created = await req("/api/help", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, message: "Нужна помощь с проверкой", lastStep: "verify" }),
  });
  assert.equal(created.json.reused, false);
  const ticketId = created.json.ticket.id;

  const reused = await req("/api/help", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, message: "Повтор", lastStep: "verify" }),
  });
  assert.equal(reused.json.reused, true);
  assert.equal(reused.json.ticket.id, ticketId);

  const staff = { "Content-Type": "application/json", "X-Staff-Key": STAFF };
  const reply = await req("/api/staff/tickets/" + ticketId + "/reply", {
    method: "POST",
    headers: staff,
    body: JSON.stringify({ text: "Проверьте UID и напишите, если шаг неясен." }),
  });
  assert.equal(reply.res.status, 200);
  assert.ok(reply.json.ticket.repliedAt);

  const notes = await req("/api/notifications?userId=" + userId);
  assert.equal(notes.json.notifications.length, 1);

  const webhook = await req("/telegram/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: { chat: { id: 1 }, text: "/start" } }),
  });
  assert.equal(webhook.res.status, 503);

  console.log("All Cloudflare local tests passed");
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
