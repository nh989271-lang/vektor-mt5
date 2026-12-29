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

const STATIC_FIXTURES = {
  "10000001": {
    state: "accessible",
    reason: "Локальная тестовая проверка: условия доступа выполнены. Это не ответ Bybit и не подтверждение владения аккаунтом.",
  },
  "10000002": {
    state: "conditions_not_met",
    reason: "Локальная тестовая проверка: аккаунт не отмечен как зарегистрированный через партнёрский код 99230. Это не ответ Bybit.",
  },
  "10000003": {
    state: "under_review",
    reason: "Локальная тестовая проверка: заявка на проверке. UID сам по себе не открывает доступ и не подтверждает владение аккаунтом.",
  },
  "10000004": {
    state: "unavailable",
    reason: "Локальная тестовая проверка: источник временно недоступен. Повторите попытку позже. Это не ответ Bybit.",
  },
};

let currentStep = "home";
let previousStep = "home";
let me = null;
let publicConfig = null;
let pendingReturnStep = "home";
let backendAvailable = false;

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

function statusKey() {
  return "vektor_status_" + userId();
}

function readLocalStatus() {
  try {
    const saved = JSON.parse(localStorage.getItem(statusKey()) || "null");
    if (saved && saved.state) return saved;
  } catch {
    /* ignore broken cache */
  }
  return {
    userId: userId(),
    uid: null,
    state: "unverified",
    reason: "Проверка ещё не запускалась. Это локальная тестовая проверка, не ответ Bybit.",
    lastStep: "home",
  };
}

function writeLocalStatus(status) {
  localStorage.setItem(statusKey(), JSON.stringify(status));
  return status;
}

function localCheck(uid) {
  const clean = String(uid || "").trim();
  if (!/^[0-9]{5,16}$/.test(clean)) {
    throw new Error("Введите UID Bybit: только цифры, от 5 до 16 символов.");
  }
  const fixture = STATIC_FIXTURES[clean];
  const result = fixture || {
    state: "under_review",
    reason: "UID принят только как идентификатор. Владение аккаунтом не подтверждено, данные на Bybit не отправлялись.",
  };
  return writeLocalStatus({
    userId: userId(),
    uid: clean,
    state: result.state,
    reason: result.reason,
    lastStep: "verify",
  });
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

async function detectBackend() {
  if (location.hostname.endsWith("github.io") || location.protocol === "file:") {
    backendAvailable = false;
    return false;
  }
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    backendAvailable = res.ok;
  } catch {
    backendAvailable = false;
  }
  return backendAvailable;
}

function applyHelpMode() {
  const ticketUi = document.getElementById("helpTicketUi");
  const staticUi = document.getElementById("helpStaticUi");
  if (!ticketUi || !staticUi) return;
  ticketUi.classList.toggle("hidden", !backendAvailable);
  staticUi.classList.toggle("hidden", backendAvailable);
}

function showView(step) {
  currentStep = step;
  Object.values(STEPS).forEach((id) => document.getElementById(id).classList.remove("active"));
  const view = document.getElementById(STEPS[step] || STEPS.home);
  view.classList.add("active");
  window.scrollTo(0, 0);
  if (backendAvailable) {
    api("/api/progress", {
      method: "POST",
      body: JSON.stringify({ userId: userId(), lastStep: step === "help" || step === "notice" ? previousStep : step }),
    }).catch(() => {});
  }
}

function goHome() { showView("home"); refreshStatus(); }
function goRegister() { previousStep = "register"; showView("register"); }
function goVerify() { previousStep = "verify"; showView("verify"); refreshStatus(); }
function goBenefits() { previousStep = "benefits"; showView("benefits"); }
function goAccess() { previousStep = "access"; showView("access"); }
function goHelp() {
  previousStep = currentStep === "help" || currentStep === "notice" ? previousStep : currentStep;
  showView("help");
  applyHelpMode();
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
  if (!backendAvailable) {
    applyStatus(readLocalStatus());
    return;
  }
  try {
    const status = await api("/api/me?userId=" + encodeURIComponent(userId()));
    applyStatus(status);
  } catch (err) {
    backendAvailable = false;
    applyHelpMode();
    applyStatus(readLocalStatus());
  }
}

async function loadConfig() {
  const staticSummary = "Все инструкции, чек-листы и поддержка доступны пользователям Bybit, зарегистрированным через Vektor MT5. Проверка на этой странице локальная и тестовая.";
  if (!backendAvailable) {
    document.getElementById("homeAccessText").textContent = staticSummary;
    document.getElementById("uidNotice").textContent =
      "UID — только идентификатор. Он не подтверждает владение аккаунтом. Эта страница выполняет локальную тестовую проверку и не отправляет данные на Bybit.";
    document.getElementById("benefitsConfig").textContent = "Депозит для доступа сейчас не требуется. Партнёрский код: 99230.";
    return;
  }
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
    backendAvailable = false;
    applyHelpMode();
    document.getElementById("homeAccessText").textContent = staticSummary;
  }
}

async function submitUid() {
  const error = document.getElementById("verifyError");
  error.classList.add("hidden");
  try {
    const status = backendAvailable
      ? await api("/api/eligibility/check", {
          method: "POST",
          body: JSON.stringify({ userId: userId(), uid: document.getElementById("uidInput").value }),
        })
      : localCheck(document.getElementById("uidInput").value);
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
    const current = backendAvailable ? me : readLocalStatus();
    const status = backendAvailable
      ? await api("/api/eligibility/retry", {
          method: "POST",
          body: JSON.stringify({ userId: userId() }),
        })
      : localCheck(current && current.uid);
    applyStatus(status, { openAccess: true });
  } catch (err) {
    error.textContent = err.message;
    error.classList.remove("hidden");
  }
}

async function loadOpenTicket() {
  if (!backendAvailable) {
    document.getElementById("openTicketBox").hidden = true;
    return;
  }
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
  if (!backendAvailable) {
    error.textContent = "На этой публикации тикеты поддержки недоступны. Напишите куратору @yhQVQ.";
    error.classList.remove("hidden");
    return;
  }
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
  if (!backendAvailable) return;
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
detectBackend().then(() => {
  applyHelpMode();
  loadConfig();
  return refreshStatus();
}).then(() => {
  if (returnStep && STEPS[returnStep]) {
    if (returnStep === "verify") goVerify();
    else if (returnStep === "register") goRegister();
    else if (returnStep === "benefits") goBenefits();
    else if (returnStep === "access") goAccess();
  }
});
setInterval(pollNotifications, 2500);
