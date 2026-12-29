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
  guide: "viewGuide",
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

const USER_REASONS = {
  unverified: "Введите UID, чтобы отправить заявку на доступ.",
  under_review: "Заявка принята. Менеджер проверит доступ. UID используется только как идентификатор аккаунта.",
  accessible: "Доступ открыт. Можно перейти к материалам Vektor MT5.",
  conditions_not_met: "По текущим условиям доступ пока не открыт. Если нужна помощь, напишите менеджеру.",
  unavailable: "Сейчас не получается завершить проверку. Попробуйте ещё раз или напишите менеджеру.",
};

const GUIDES = {
  mt5: {
    title: "Подключение MT5",
    blocks: [
      ["Установите терминал", "Скачайте MetaTrader 5 и войдите данными торгового счёта Bybit MT5."],
      ["Откройте XAUUSD", "В обзоре рынка найдите золото и добавьте инструмент на график."],
      ["Проверьте связь", "Убедитесь, что котировки обновляются, а ордера доступны. Если вход не проходит, напишите менеджеру."],
    ],
  },
  gold: {
    title: "Золото XAUUSD",
    blocks: [
      ["Сначала условия", "Перед сделкой посмотрите спред и размер позиции. Не увеличивайте объём, если шаг неясен."],
      ["Один сценарий", "Заранее определите вход, ограничение убытка и выход. Не держите позицию без плана."],
      ["Без спешки", "Золото двигается резко. Если рынок непонятен, лучше пропустить вход и вернуться к гайду."],
    ],
  },
  forex: {
    title: "Forex и условия",
    blocks: [
      ["Спред", "Сравните стоимость входа до сделки. Учитывайте комиссию и объём."],
      ["Партнёрский доступ", "Регистрация через Vektor MT5 идёт с кодом 99230 и ссылкой партнёра."],
      ["Счёт", "Торгуйте только той суммой, потерю которой можете принять."],
    ],
  },
  risk: {
    title: "Чек-лист риска",
    blocks: [
      ["Инструмент", "Проверьте, что открыт нужный символ: XAUUSD или выбранная валютная пара."],
      ["Объём и плечо", "Сверьте размер позиции. Не используйте заёмные средства, которые нельзя потерять."],
      ["Выход", "Заранее задайте ограничение убытка и условие закрытия."],
    ],
  },
  partner: {
    title: "Партнёрский доступ",
    blocks: [
      ["Код", "Реферальный код Vektor MT5: 99230."],
      ["Ссылка", "Регистрация открывается по партнёрской ссылке Bybit, код уже указан в ней."],
      ["После регистрации", "Вернитесь в приложение и отправьте UID, чтобы продолжить проверку доступа."],
    ],
  },
};

let currentStep = "home";
let previousStep = "home";
let guideReturnStep = "home";
let me = null;
let pendingReturnStep = "home";
let backendAvailable = false;
let carouselTimer = null;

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

function publicStatus(status) {
  const state = status.state || "unverified";
  return {
    ...status,
    state,
    reason: USER_REASONS[state] || status.reason || USER_REASONS.unverified,
  };
}

function readLocalStatus() {
  try {
    const saved = JSON.parse(localStorage.getItem(statusKey()) || "null");
    if (saved && saved.state) return publicStatus(saved);
  } catch {
    /* ignore broken cache */
  }
  return publicStatus({
    userId: userId(),
    uid: null,
    state: "unverified",
    lastStep: "home",
  });
}

function writeLocalStatus(status) {
  localStorage.setItem(statusKey(), JSON.stringify(status));
  return publicStatus(status);
}

function localCheck(uid) {
  const clean = String(uid || "").trim();
  if (!/^[0-9]{5,16}$/.test(clean)) {
    throw new Error("Введите UID Bybit: только цифры, от 5 до 16 символов.");
  }
  return writeLocalStatus({
    userId: userId(),
    uid: clean,
    state: "under_review",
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
      body: JSON.stringify({ userId: userId(), lastStep: step === "help" || step === "notice" || step === "guide" ? previousStep : step }),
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
function goBackFromGuide() {
  if (guideReturnStep === "access") goAccess();
  else if (guideReturnStep === "register") goRegister();
  else goHome();
}

function openGuide(id) {
  const guide = GUIDES[id];
  if (!guide) return;
  guideReturnStep = currentStep === "access" || currentStep === "register" ? currentStep : "home";
  document.getElementById("guideTitle").textContent = guide.title;
  document.getElementById("guideBody").innerHTML = guide.blocks.map((block, index) => (
    '<div class="benefit"><h3>' + (index + 1) + ". " + block[0] + "</h3><p>" + block[1] + "</p></div>"
  )).join("");
  previousStep = guideReturnStep;
  showView("guide");
}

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
  me = publicStatus(status);
  const label = STATE_LABELS[me.state] || me.state;
  const pill = document.getElementById("verifyStatusPill");
  pill.textContent = label;
  pill.className = "status-pill " + me.state;
  document.getElementById("verifyReason").textContent = me.reason || "";
  document.getElementById("retryBtn").classList.toggle("hidden", me.state !== "unavailable");
  if (me.uid) document.getElementById("uidInput").value = me.uid;
  const home = document.getElementById("homeStatusLine");
  if (me.state === "accessible") {
    home.innerHTML = '<button class="text-link" type="button" onclick="goAccess()">Открыть кабинет</button>';
  } else if (me.state === "under_review") {
    home.textContent = "Заявка на проверке. Менеджер поможет завершить доступ.";
  } else {
    home.textContent = "";
  }
  if (options && options.openAccess && me.state === "accessible") {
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
  document.getElementById("homeAccessText").textContent =
    "Гайды, чек-листы и сопровождение для партнёров Bybit, зарегистрированных через Vektor MT5.";
  document.getElementById("uidNotice").textContent =
    "Укажите UID аккаунта Bybit. Это только идентификатор. Пароль и другие секреты не нужны.";
  document.getElementById("benefitsConfig").textContent = "Партнёрский код: 99230.";
  if (!backendAvailable) return;
  try {
    const publicConfig = await api("/api/config/public");
    if (publicConfig.requireDeposit) {
      document.getElementById("faqDeposit").textContent =
        "Для доступа действуют условия партнёра Vektor MT5. Подробности подскажет менеджер.";
    }
  } catch {
    backendAvailable = false;
    applyHelpMode();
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
    const box = document.getElementById("openTicketBox");
    if (box) box.hidden = true;
    return;
  }
  try {
    const data = await api("/api/help/open?userId=" + encodeURIComponent(userId()));
    const box = document.getElementById("openTicketBox");
    if (data.ticket) {
      box.hidden = false;
      document.getElementById("openTicketText").textContent =
        "Обращение принято. Менеджер ответит здесь.";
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
    error.textContent = "Напишите менеджеру @yhQVQ в Telegram.";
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
      ? "Сообщение добавлено к открытому обращению."
      : "Обращение отправлено менеджеру.";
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

function setupCarousel() {
  const carousel = document.getElementById("carousel");
  const dotsWrap = document.getElementById("dots");
  if (!carousel || !dotsWrap) return;
  const slides = carousel.querySelectorAll(".slide");
  dotsWrap.innerHTML = Array.from(slides).map((_, i) => '<span class="dot' + (i === 0 ? " active" : "") + '"></span>').join("");
  const dots = dotsWrap.querySelectorAll(".dot");
  const sync = () => {
    const index = Math.round(carousel.scrollLeft / (carousel.offsetWidth * 0.82));
    dots.forEach((d, i) => d.classList.toggle("active", i === index));
  };
  carousel.addEventListener("scroll", sync, { passive: true });
  carouselTimer = setInterval(() => {
    if (currentStep !== "home") return;
    const width = carousel.offsetWidth * 0.82;
    const next = (Math.round(carousel.scrollLeft / width) + 1) % slides.length;
    carousel.scrollTo({ left: next * width, behavior: "smooth" });
  }, 4200);
}

const params = new URLSearchParams(location.search);
const returnStep = params.get("return");
setupCarousel();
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
const helpShot = document.getElementById("helpShot");
if (helpShot) {
  helpShot.addEventListener("change", () => {
    const name = helpShot.files[0] ? helpShot.files[0].name : "Файл не выбран";
    document.getElementById("helpShotName").textContent = name;
  });
}
setInterval(pollNotifications, 2500);
