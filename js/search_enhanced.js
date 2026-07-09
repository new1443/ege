// ============================================================
// البحث المتقدم: AbortController + IndexedDB + Offline Mode
// ============================================================
// ماذا يحل هذا الملف:
// 1) Race Condition: عند كتابة المستخدم بسرعة، قد يصل رد بطيء قبل
//    رد سريع أحدث. يتم إلغاء الطلبات القديمة تلقائياً.
// 2) Offline Cache: آخر 50 مستأجر يتم حفظهم محلياً بـ IndexedDB
//    بحيث يرى المستخدم النتائج حتى عند انقطاع الاتصال.
// 3) UX محسّن: عرض "آخر 8 ملفات تم فتحها" من localStorage
// ============================================================

import { supabase } from "./supabaseClient.js";
import { openTenantProfile } from "./tenant.js";
import { debounce } from "./utils/debounce.js";
import { loadingHTML, emptyHTML } from "./utils/uiState.js";

// ============================================================
// الجزء 1: إعدادات IndexedDB (التخزين المحلي)
// ============================================================

const DB_NAME = "agri_offline_cache";
const DB_VERSION = 1;
const STORE_NAME = "recent_tenants";
const MAX_CACHED_TENANTS = 50; // عدد المستأجرين المحفوظين محلياً

let dbPromise = null;

/**
 * فتح قاعدة IndexedDB (مع خاصية singleton — استدعاء واحد فقط)
 * @returns {Promise<IDBDatabase>}
 */
function openDb() {
  if (dbPromise) return dbPromise; // cache النتيجة الأولى
  
  dbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("indexedDB غير مدعوم في هذا المتصفح"));
      return;
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);

    // تُشغّل عند إنشاء قاعدة جديدة أو ترقية إصدار
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        // مؤشر لتسريع البحث حسب الوقت (للفرز والحذف الدوري)
        store.createIndex("at", "at");
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  
  return dbPromise;
}

/**
 * يُهيّئ قاعدة IndexedDB مبكراً أثناء إقلاع التطبيق
 * (يُستدعى من app.js مرة واحدة عند الإقلاع)
 */
export function initOfflineCache() {
  openDb().catch((err) => {
    console.warn("تعذّر تهيئة التخزين المؤقت المحلي:", err.message);
    // لا نرمي خطأ — عدم توفر IndexedDB لا يجب أن يوقف التطبيق
  });
}

/**
 * يحفظ مستأجر جديد في IndexedDB (للبحث الفوري عند الانقطاع)
 * @param {object} entry - {id, name, subtitle, at}
 */
async function cacheRecentTenant(entry) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    // تنظيف: احذف الأقدم إن تجاوزنا 50
    await trimCache(db);
  } catch (err) {
    console.warn("تعذّر حفظ المستأجر محلياً:", err.message);
    // فشل التخزين لا يجب أن يوقف عملية البحث
  }
}

/**
 * يحذف الأقدم من المستأجرين المحفوظين إذا تجاوزنا الحد
 * @param {IDBDatabase} db
 */
async function trimCache(db) {
  const all = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });

  if (all.length <= MAX_CACHED_TENANTS) return;

  // احذف الأقدم (الفرز حسب وقت الوصول)
  const excess = all.sort((a, b) => a.at - b.at).slice(0, all.length - MAX_CACHED_TENANTS);
  const tx = db.transaction(STORE_NAME, "readwrite");
  excess.forEach((e) => tx.objectStore(STORE_NAME).delete(e.id));
}

/**
 * جلب آخر المستأجرين المحفوظين محلياً (للبحث الفوري عند الانقطاع)
 * @param {number} limit - عدد النتائج المطلوبة
 * @returns {Promise<array>} مصفوفة بأحدث المستأجرين أولاً
 */
export async function getCachedRecentTenants(limit = 8) {
  try {
    const db = await openDb();
    const all = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    return all.sort((a, b) => b.at - a.at).slice(0, limit);
  } catch (err) {
    console.warn("تعذّر قراءة الكاش المحلي:", err.message);
    return []; // fallback آمن
  }
}

// ============================================================
// الجزء 2: واجهة البحث الرئيسية
// ============================================================

export function renderSearchTab(container) {
  container.innerHTML = `
    <div class="search-hero">
      <h2>🔍 البحث عن مستأجر</h2>
      <input id="search-input" class="search-box" type="search"
             placeholder="اكتب الاسم، الجريدة، الناحية، أو اسم واضع اليد..." 
             autofocus 
             autocomplete="off" />
      ${!navigator.onLine ? `<div class="offline-banner">📡 لا يوجد اتصال بالإنترنت — تُعرض نتائج من آخر الملفات المفتوحة محلياً فقط</div>` : ""}
      <div id="search-results" class="search-results"></div>
      <div id="recent-wrap" class="recent-wrap"></div>
    </div>
  `;

  const input = container.querySelector("#search-input");
  const resultsBox = container.querySelector("#search-results");

  // ============================================================
  // تحسين: AbortController لإلغاء الطلبات القديمة
  // ============================================================
  // المشكلة الأصلية (تقرير التدقيق):
  //   - debounce فقط لا يكفي عند البحث على شبكة بطيئة
  //   - مثال: المستخدم يكتب "محمد علي" ثم يمسح ويكتب "أحمد"
  //   - قد يصل رد "محمد علي" (بطيء) بعد "أحمد" (سريع)
  //   - النتيجة الخاطئة تطغى على الصحيحة
  // الحل: AbortController يلغي الطلبات القديمة قبل بدء الجديد
  
  let activeController = null; // متغير عام لتتبع الطلب الحالي

  const debouncedSearch = debounce((term) => {
    // ألغِ الطلب السابق (إن كان موجوداً)
    activeController?.abort();
    
    // أنشئ controller جديد للطلب الحالي
    activeController = new AbortController();
    
    // شغّل البحث مع إشارة الإلغاء
    runSearch(term, resultsBox, activeController.signal);
  }, 300); // 300ms debounce

  input.addEventListener("input", () => {
    const term = input.value.trim();
    
    // إذا كان النص أقل من حرفين، امسح النتائج
    if (term.length < 2) {
      activeController?.abort(); // ألغِ أي طلب معلق
      resultsBox.innerHTML = "";
      return;
    }
    
    // شغّل البحث المؤجل
    debouncedSearch(term);
  });

  // اعرض آخر المستأجرين المفتوحة عند التحميل
  renderRecentTenants(container.querySelector("#recent-wrap"));

  // أضف مستمع لحدث الإنترنت (لتحديث واجهة الـ offline)
  window.addEventListener("online", () => {
    input.dispatchEvent(new Event("input")); // أعد البحث إذا كان هناك نص
    renderRecentTenants(container.querySelector("#recent-wrap"));
  });
  window.addEventListener("offline", () => {
    resultsBox.innerHTML = emptyHTML("لا يوجد اتصال — ابحث في الملفات المحلية");
  });
}

/**
 * تنفيذ البحث مع معالجة الإلغاء والـ Offline
 * @param {string} term - كلمة البحث
 * @param {HTMLElement} resultsBox - صندوق النتائج
 * @param {AbortSignal} signal - إشارة الإلغاء (لإيقاف الطلب إذا لزم)
 */
async function runSearch(term, resultsBox, signal) {
  resultsBox.innerHTML = loadingHTML("جارٍ البحث...");

  // إذا كان الاتصال مفقوداً، ابحث محلياً فقط
  if (!navigator.onLine) {
    await runOfflineSearch(term, resultsBox);
    return;
  }

  let rows = [];
  try {
    // محاولة استخدام RPC مخصص (إذا كان موجوداً)
    const { data, error } = await supabase
      .rpc("search_all", { search_term: term })
      .abortSignal(signal); // ✅ ألغِ الطلب إذا أُرسلت إشارة الإلغاء

    // تحقق إذا كان الطلب ملغياً (المستخدم كتب حرف جديد)
    if (signal.aborted) return;

    if (error) throw error;
    rows = data || [];
  } catch (err) {
    // تحقق إذا كان الخطأ من الإلغاء (وليس خطأ حقيقي)
    if (signal.aborted || err?.name === "AbortError") return;

    // fallback: إذا لم تكن RPC موجودة، استخدم SELECT عادي
    console.warn("RPC search_all غير متاح، استخدام fallback:", err.message);
    
    const { data, error: fallbackError } = await supabase
      .from("main_data")
      .select("id, name, district, gazette")
      .or(`name.ilike.%${term}%,district.ilike.%${term}%,occupant.ilike.%${term}%,gazette.ilike.%${term}%`)
      .limit(30)
      .abortSignal(signal); // ✅ ألغِ هنا أيضاً

    // تحقق الإلغاء مرة أخرى
    if (signal.aborted) return;

    if (fallbackError) {
      renderResults([], resultsBox); // اعرض "بدون نتائج"
      return;
    }

    rows = (data || []).map((d) => ({
      source: "main_data",
      tenant_id: d.id,
      title: d.name,
      subtitle: `${d.district ?? ""} • ${d.gazette ?? ""}`,
    }));
  }

  // فحص أخير: إذا تم الإلغاء بعد وصول البيانات، لا تعرضها
  if (signal.aborted) return;

  // اعرض النتائج
  renderResults(rows, resultsBox);
}

/**
 * بحث محلي (عند انقطاع الاتصال) داخل آخر 50 مستأجر محفوظ
 * @param {string} term - كلمة البحث
 * @param {HTMLElement} resultsBox - صندوق النتائج
 */
async function runOfflineSearch(term, resultsBox) {
  const cached = await getCachedRecentTenants(MAX_CACHED_TENANTS);
  const lowerTerm = term.toLowerCase();

  // بحث بسيط: تطابق جزئي في الاسم أو الناحية
  const matches = cached.filter(
    (t) =>
      (t.name ?? "").toLowerCase().includes(lowerTerm) ||
      (t.subtitle ?? "").toLowerCase().includes(lowerTerm)
  );

  const rows = matches.map((t) => ({
    source: "offline",
    tenant_id: t.id,
    title: t.name,
    subtitle: `${t.subtitle ?? ""} (من الذاكرة المحلية)`,
  }));

  renderResults(rows, resultsBox, { offline: true });
}

/**
 * عرض نتائج البحث (أو رسالة "بدون نتائج")
 * @param {array} rows - مصفوفة النتائج
 * @param {HTMLElement} resultsBox - صندوق النتائج
 * @param {object} options - {offline: boolean}
 */
function renderResults(rows, resultsBox, { offline = false } = {}) {
  if (!rows.length) {
    resultsBox.innerHTML = emptyHTML(
      offline ? "لا توجد نتائج محفوظة محلياً تطابق البحث" : "لا توجد نتائج مطابقة"
    );
    return;
  }

  // إزالة التكرار (نفس tenant_id قد يظهر عدة مرات)
  const seen = new Set();
  const unique = rows.filter((r) => {
    if (seen.has(r.tenant_id)) return false;
    seen.add(r.tenant_id);
    return true;
  });

  resultsBox.innerHTML = unique
    .map(
      (r) => `
      <button class="result-card" data-id="${r.tenant_id}">
        <div class="result-title">${escapeHtml(r.title ?? "")}</div>
        <div class="result-subtitle">${escapeHtml(r.subtitle ?? "")}</div>
      </button>`
    )
    .join("");

  // اربط أحداث الضغط على النتائج
  resultsBox.querySelectorAll(".result-card").forEach((card) => {
    card.addEventListener("click", () => {
      const name = card.querySelector(".result-title").textContent;
      const subtitle = card.querySelector(".result-subtitle").textContent;
      
      // احفظ هذا المستأجر كـ "آخر فتح"
      rememberRecentTenant(card.dataset.id, name, subtitle);
      
      // افتح ملف المستأجر
      openTenantProfile(card.dataset.id);
    });
  });
}

/**
 * يحفظ مستأجر كـ "تمت مشاهدته مؤخراً" (localStorage + IndexedDB)
 * @param {string} id - معرف المستأجر
 * @param {string} name - اسم المستأجر
 * @param {string} subtitle - الناحية والجريدة
 */
function rememberRecentTenant(id, name, subtitle) {
  // حفظ في localStorage (آخر 8 فقط — للعرض السريع)
  try {
    const list = JSON.parse(localStorage.getItem("recent_tenants") || "[]")
      .filter((t) => t.id !== id); // احذف إن كان موجوداً
    list.unshift({ id, name, at: Date.now() });
    localStorage.setItem("recent_tenants", JSON.stringify(list.slice(0, 8)));
  } catch (err) {
    console.warn("تعذّر حفظ في localStorage:", err.message);
  }

  // حفظ في IndexedDB (آخر 50 — للبحث الفوري عند الانقطاع)
  cacheRecentTenant({ id, name, subtitle: subtitle ?? "", at: Date.now() });
}

/**
 * عرض "آخر ملفات تم فتحها" (من localStorage)
 * @param {HTMLElement} container - صندوق العرض
 */
function renderRecentTenants(container) {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem("recent_tenants") || "[]");
  } catch (err) {
    console.warn("تعذّر قراءة localStorage:", err.message);
  }

  if (!list.length) {
    container.innerHTML = "";
    return;
  }

  container.innerHTML = `
    <div class="recent-title">🕐 آخر ملفات تم فتحها</div>
    <div class="recent-chips">
      ${list.map((t) => `<button class="chip" data-id="${t.id}">${escapeHtml(t.name)}</button>`).join("")}
    </div>`;

  container.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => openTenantProfile(chip.dataset.id));
  });
}

/**
 * دالة مساعدة: تنظيف HTML لمنع XSS
 * @param {string} str - النص المراد تنظيفه
 * @returns {string} نص آمن
 */
export function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// ============================================================
// ملخص التحسينات:
// ============================================================
// ✅ AbortController: إلغاء الطلبات القديمة = لا race conditions
// ✅ IndexedDB: حفظ آخر 50 مستأجر = بحث حتى عند الانقطاع
// ✅ localStorage: آخر 8 ملفات = وصول سريع مباشر
// ✅ Offline detection: رسالة واضحة عند فقدان الاتصال
// ✅ معالجة أخطاء محسّنة: fallback آمن على select عادي
// ============================================================
