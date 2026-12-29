const tg = window.Telegram && window.Telegram.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
  if (tg.setHeaderColor) tg.setHeaderColor("#08090a");
  if (tg.setBackgroundColor) tg.setBackgroundColor("#08090a");
}

const STEPS = {
  home: "viewHome",
  register: "viewReg",
  verify: "viewVerify",
  benefits: "viewBenefits",
  access: "viewAccess",
  help: "viewHelp",
  notice: "viewNotice",
};

const STATE_LABELS = {
  unverified: "Не проверено",
  under_review: "На проверке",
  accessible: "Доступ открыт",
  conditions_not_met: "Условия не выполнены",
  unavailable: "Временно нельзя проверить",
};

let currentStep = "home";
let previousStep = "home";
let me = null;
let publicConfig = null;
let pendingReturnStep = "home";

function userId() {
  const tgUser = tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id;
  if (tgUser) return "tg_" + tgUser;
  const params = new URLSearchParams(location.search);
  if (params.get("userId")) {
    localStorage.setItem("vektor_user_id", params.get("userId"));
  }
  let id = localStorage.getItem("vektor_user_id");
  if (!id) {
    id = "local_" + Math.random().toString(36).slice(2, 10);
    localStorage.setItem("vektor_user_id", id);
  }
  return id;
}

async function api(path, options) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Не удалось выполнить запрос.");
  }
  return data;
}

function showView(step) {
  currentStep = step;
  Object.values(STEPS).forEach((id) => document.getElementById(id).classList.remove("active"));
  const view = document.getElementById(STEPS[step] || STEPS.home);
  view.classList.add("active");
  window.scrollTo(0, 0);
  api("/api/progress", {
    method: "POST",
    body: JSON.stringify({ userId: userId(), lastStep: step === "help" || step === "notice" ? previousStep : step }),
  }).catch(() => {});
}

function goHome() { showView("home"); refreshStatus(); }
function goRegister() { previousStep = "register"; showView("register"); }
function goVerify() { previousStep = "verify"; showView("verify"); refreshStatus(); }
function goBenefits() { previousStep = "benefits"; showView("benefits"); }
function goAccess() { previousStep = "access"; showView("access"); }
function goHelp() {
  previousStep = currentStep === "help" || currentStep === "notice" ? previousStep : currentStep;
  showView("help");
  loadOpenTicket();
}
function goBackFromHelp() { showView(previousStep || "home"); }

function toggleFaq(btn) {
  btn.parentElement.classList.toggle("open");
}
function toggleBlock(id) {
  document.getElementById(id).classList.toggle("hidden");
}

function copyCode() {
  const code = "99230";
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code).catch(() => {});
  }
  if (tg && tg.showAlert) {
    tg.showAlert("Код скопирован: " + code);
  } else {
    alert("Код скопирован: " + code);
  }
}

function applyStatus(status, options) {
  me = status;
  const label = STATE_LABELS[status.state] || status.state;
  const pill = document.getElementById("verifyStatusPill");
  pill.textContent = label;
  pill.className = "status-pill " + status.state;
  document.getElementById("verifyReason").textContent = status.reason || "";
  document.getElementById("retryBtn").classList.toggle("hidden", status.state !== "unavailable");
  if (status.uid) document.getElementById("uidInput").value = status.uid;
  const home = document.getElementById("homeStatusLine");
  home.textContent = status.state === "unverified" ? "" : "Текущий статус: " + label;
  if (options && options.openAccess && status.state === "accessible") {
    goAccess();
  }
}

async function refreshStatus() {
  try {
    const status = await api("/api/me?userId=" + encodeURIComponent(userId()));
    applyStatus(status);
  } catch (err) {
    document.getElementById("homeStatusLine").textContent =
      "Локальный сервер проверки недоступен. Регистрационный гид работает, проверка доступа — после запуска server.js.";
  }
}

async function loadConfig() {
  try {
    publicConfig = await api("/api/config/public");
    document.getElementById("homeAccessText").textContent = publicConfig.accessSummary;
    document.getElementById("uidNotice").textContent = publicConfig.uidNotice;
    document.getElementById("benefitsConfig").textContent = publicConfig.requireDeposit
      ? "Администратор включил условие депозита для тестовой проверки."
      : "Депозит для доступа сейчас не требуется. Партнёрский код: 99230.";
    document.getElementById("faqDeposit").textContent = publicConfig.requireDeposit
      ? "Администратор задал условие депозита для доступа. Точная сумма показывается только в правилах проверки, без чужих порогов по умолчанию."
      : "Нет скрытых подписок или оплаты за материалы — доступ предоставляется партнёрам Bybit по коду 99230. Условие депозита сейчас выключено.";
  } catch {
    /* static fallback keeps original copy */
  }
}

async function submitUid() {
  const error = document.getElementById("verifyError");
  error.classList.add("hidden");
  try {
    const status = await api("/api/eligibility/check", {
      method: "POST",
      body: JSON.stringify({ userId: userId(), uid: document.getElementById("uidInput").value }),
    });
    applyStatus(status, { openAccess: true });
  } catch (err) {
    error.textContent = err.message;
    error.classList.remove("hidden");
  }
}

async function retryCheck() {
  const error = document.getElementById("verifyError");
  error.classList.add("hidden");
  try {
    const status = await api("/api/eligibility/retry", {
      method: "POST",
      body: JSON.stringify({ userId: userId() }),
    });
    applyStatus(status, { openAccess: true });
  } catch (err) {
    error.textContent = err.message;
    error.classList.remove("hidden");
  }
}

async function loadOpenTicket() {
  try {
    const data = await api("/api/help/open?userId=" + encodeURIComponent(userId()));
    const box = document.getElementById("openTicketBox");
    if (data.ticket) {
      box.hidden = false;
      document.getElementById("openTicketText").textContent =
        "Тикет " + data.ticket.id + " · " + data.ticket.status + ". " + data.ticket.message;
    } else {
      box.hidden = true;
    }
  } catch {
    document.getElementById("openTicketBox").hidden = true;
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Не удалось прочитать скриншот."));
    reader.readAsDataURL(file);
  });
}

async function submitHelp() {
  const error = document.getElementById("helpError");
  const ok = document.getElementById("helpOk");
  error.classList.add("hidden");
  ok.classList.add("hidden");
  try {
    const file = document.getElementById("helpShot").files[0];
    const screenshotDataUrl = file ? await readFileAsDataUrl(file) : null;
    const data = await api("/api/help", {
      method: "POST",
      body: JSON.stringify({
        userId: userId(),
        message: document.getElementById("helpMessage").value,
        screenshotDataUrl,
        lastStep: previousStep || "home",
      }),
    });
    ok.textContent = data.reused
      ? "Открытое обращение сохранено: " + data.ticket.id
      : "Обращение создано: " + data.ticket.id;
    ok.classList.remove("hidden");
    loadOpenTicket();
  } catch (err) {
    error.textContent = err.message;
    error.classList.remove("hidden");
  }
}

async function pollNotifications() {
  try {
    const data = await api("/api/notifications?userId=" + encodeURIComponent(userId()));
    const unread = (data.notifications || []).find((item) => !item.read);
    if (unread && currentStep !== "notice") {
      pendingReturnStep = unread.returnStep || previousStep || "home";
      document.getElementById("noticeText").textContent = unread.text;
      showView("notice");
      await api("/api/notifications/read", {
        method: "POST",
        body: JSON.stringify({ userId: userId(), ids: [unread.id] }),
      });
    }
  } catch {
    /* ignore while offline */
  }
}

function returnToOriginalStep() {
  const step = pendingReturnStep || "home";
  if (step === "verify") goVerify();
  else if (step === "register") goRegister();
  else if (step === "benefits") goBenefits();
  else if (step === "access") goAccess();
  else goHome();
}

const carousel = document.getElementById("carousel");
const dots = document.querySelectorAll("#dots .dot");
if (carousel) {
  carousel.addEventListener("scroll", () => {
    const index = Math.round(carousel.scrollLeft / (carousel.offsetWidth * 0.82));
    dots.forEach((d, i) => d.classList.toggle("active", i === index));
  }, { passive: true });
}

const params = new URLSearchParams(location.search);
const returnStep = params.get("return");
loadConfig();
refreshStatus().then(() => {
  if (returnStep && STEPS[returnStep]) {
    if (returnStep === "verify") goVerify();
    else if (returnStep === "register") goRegister();
    else if (returnStep === "benefits") goBenefits();
    else if (returnStep === "access") goAccess();
  }
});
setInterval(pollNotifications, 2500);
