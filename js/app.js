import { getSession, signIn, onAuthStateChange, getCurrentProfile, isAdmin } from "./auth.js";
import { loadSavedThemePreferences, applyTheme, applyFontScale } from "./theme.js";
import { renderSearchTab } from "./search.js";
import { renderCalculatorTab } from "./calculatorTab.js";
import { renderNotesTab } from "./notes.js";
import { renderAccountTab } from "./account.js";
import { renderAdminTab } from "./admin/index.js";
import { APP_NAME, SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
import { getRoute, navigateTo, onRouteChange } from "./router.js";
import { maybeStartOnboarding } from "./onboarding.js";

const appRoot = document.getElementById("app");
loadSavedThemePreferences();

function isSupabaseConfigured() {
  return (
    SUPABASE_URL &&
    SUPABASE_ANON_KEY &&
    !SUPABASE_URL.includes("YOUR-DEV-PROJECT-REF") &&
    !SUPABASE_URL.includes("YOUR-PROD-PROJECT-REF") &&
    !SUPABASE_ANON_KEY.includes("YOUR-DEV-ANON-PUBLIC-KEY") &&
    !SUPABASE_ANON_KEY.includes("YOUR-PROD-ANON-PUBLIC-KEY")
  );
}

function renderSetupNeeded() {
  appRoot.innerHTML = `
    <div class="login-screen">
      <div class="login-card" style="max-width:480px; text-align:right;">
        <h1 style="text-align:center;">${APP_NAME}</h1>
        <p class="muted" style="text-align:center;">لم يتم إعداد الاتصال بقاعدة البيانات بعد ⚠️</p>
        <ol style="line-height:2; padding-inline-start:20px;">
          <li>أنشئ مشروعاً على <b>supabase.com</b> ونفّذ ملفي SQL الموجودين في مجلد <code>database/</code> من SQL Editor.</li>
          <li>من <b>Project Settings → API</b> انسخ <code>Project URL</code> و<code>anon public key</code>.</li>
          <li>افتح ملف <code>js/config.js</code> وضع القيم في <code>DEV_CONFIG</code> (وأيضاً <code>PROD_CONFIG</code> عند النشر النهائي).</li>
          <li>أعد رفع الملف أو أعد نشر الموقع.</li>
        </ol>
        <p class="muted" style="text-align:center;">التفاصيل الكاملة موجودة في README.md المرفق.</p>
      </div>
    </div>
  `;
}

const TABS = [
  { id: "search", label: "البحث", icon: "🔍", render: renderSearchTab },
  { id: "calculator", label: "الحاسبة", icon: "🧮", render: renderCalculatorTab },
  { id: "notes", label: "المذكرة", icon: "📝", render: renderNotesTab },
  { id: "account", label: "حسابي", icon: "👤", render: renderAccountTab },
  { id: "admin", label: "الإدارة", icon: "⚙️", render: renderAdminTab, adminOnly: true },
];

const initialRoute = getRoute();
let activeTab = TABS.some((t) => t.id === initialRoute?.tab) ? initialRoute.tab : "search";

async function boot() {
  const session = await getSession();
  if (!session) {
    renderLogin();
    return;
  }
  await renderShell();
}

function renderLogin() {
  appRoot.innerHTML = `
    <div class="login-screen">
      <div class="login-card">
        <h1>${APP_NAME}</h1>
        <p class="muted">سجّل الدخول للمتابعة</p>
        <input id="login-email" type="email" placeholder="البريد الإلكتروني" autocomplete="username" />
        <input id="login-password" type="password" placeholder="كلمة المرور" autocomplete="current-password" />
        <button id="login-btn">تسجيل الدخول</button>
        <div id="login-msg" class="muted"></div>
      </div>
    </div>
  `;
  const doLogin = async () => {
    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;
    const msg = document.getElementById("login-msg");
    msg.textContent = "جارٍ الدخول...";
    try {
      await signIn(email, password);
      await renderShell();
    } catch (err) {
      msg.textContent = "خطأ: " + err.message;
    }
  };
  document.getElementById("login-btn").addEventListener("click", doLogin);
  document.getElementById("login-password").addEventListener("keydown", (e) => {
    if (e.key === "Enter") doLogin();
  });
}

async function renderShell() {
  const profile = await getCurrentProfile(true);
  if (profile?.theme) applyTheme(profile.theme);
  if (profile?.font_scale) applyFontScale(profile.font_scale);

  const visibleTabs = TABS.filter((t) => !t.adminOnly || isAdmin(profile));
  if (!visibleTabs.find((t) => t.id === activeTab)) activeTab = "search";

  appRoot.innerHTML = `
    <div class="app-shell">
      <header class="app-header">
        <span class="app-title">${APP_NAME}</span>
      </header>
      <main id="tab-content" class="tab-content"></main>
      <nav class="tab-bar" id="tab-bar">
        ${visibleTabs
          .map(
            (t) => `<button class="tab-btn ${t.id === activeTab ? "active" : ""}" data-tab="${t.id}">
              <span class="tab-icon">${t.icon}</span><span class="tab-label">${t.label}</span>
            </button>`
          )
          .join("")}
      </nav>
    </div>
  `;

  const content = document.getElementById("tab-content");
  const renderActive = () => {
    const tab = visibleTabs.find((t) => t.id === activeTab);
    tab.render(content);
  };
  renderActive();
  navigateTo(activeTab, null, true); // يثبّت الرابط الحالي دون إضافة سجل تاريخ زائد

  // أول تسجيل دخول فقط: تعرض جولة تعريفية توضح تبويبات التطبيق (تُخزَّن الحالة في localStorage)
  maybeStartOnboarding(visibleTabs);

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.tab === activeTab) return;
      activeTab = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      navigateTo(activeTab);
      renderActive();
    });
  });

  // دعم زر الرجوع/التقدم بالمتصفح: التبديل للتبويب الصحيح دون إعادة رسم الهيكل كاملاً
  onRouteChange((route) => {
    const nextTab = visibleTabs.find((t) => t.id === route?.tab)?.id || "search";
    if (nextTab === activeTab) return;
    activeTab = nextTab;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === activeTab));
    renderActive();
  });
}

if (!isSupabaseConfigured()) {
  renderSetupNeeded();
} else {
  onAuthStateChange((session) => {
    if (!session) {
      renderLogin();
    }
  });
  boot();
}

// تسجيل Service Worker (PWA) إن كان متاحاً
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
