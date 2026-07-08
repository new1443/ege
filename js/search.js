import { supabase } from "./supabaseClient.js";
import { openTenantProfile } from "./tenant.js";
import { debounce } from "./utils/debounce.js";
import { loadingHTML, emptyHTML } from "./utils/uiState.js";

export function renderSearchTab(container) {
  container.innerHTML = `
    <div class="search-hero">
      <h2>🔍 البحث عن مستأجر</h2>
      <input id="search-input" class="search-box" type="search"
             placeholder="اكتب الاسم، الجريدة، الناحية، أو اسم واضع اليد..." autofocus />
      <div id="search-results" class="search-results"></div>
      <div id="recent-wrap" class="recent-wrap"></div>
    </div>
  `;

  const input = container.querySelector("#search-input");
  const resultsBox = container.querySelector("#search-results");

  // يُلغي طلب البحث السابق فور كتابة حرف جديد (يمنع أن تصل استجابة قديمة
  // متأخرة فتُظهر نتائج بحث لا تطابق ما هو مكتوب الآن في الحقل)
  let activeController = null;
  const debouncedSearch = debounce((term) => {
    runSearchWithAbort(term, resultsBox, (controller) => (activeController = controller));
  }, 300);

  input.addEventListener("input", () => {
    const term = input.value.trim();
    // إلغاء أي طلب سابق قيد التنفيذ فوراً عند كل تغيير، حتى قبل انتهاء الـ debounce
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    if (term.length < 2) {
      resultsBox.innerHTML = "";
      return;
    }
    debouncedSearch(term);
  });

  renderRecentTenants(container.querySelector("#recent-wrap"));
}

async function runSearchWithAbort(term, resultsBox, setController) {
  const controller = new AbortController();
  setController(controller);

  resultsBox.innerHTML = loadingHTML("جارٍ البحث...");
  let rows = [];
  try {
    const { data, error } = await supabase.rpc("search_all", { search_term: term }).abortSignal(controller.signal);
    if (error) throw error;
    rows = data || [];
  } catch (err) {
    // تجاهل تماماً إن كان الإلغاء بسبب كتابة حرف جديد (وليس خطأً حقيقياً)
    if (err?.name === "AbortError" || controller.signal.aborted) return;
    try {
      // fallback بسيط في حال عدم توفر دالة RPC بعد على القاعدة
      const { data } = await supabase
        .from("main_data")
        .select("id, name, district, gazette")
        .or(`name.ilike.%${term}%,district.ilike.%${term}%,occupant.ilike.%${term}%,gazette.ilike.%${term}%`)
        .abortSignal(controller.signal)
        .limit(30);
      rows = (data || []).map((d) => ({
        source: "main_data",
        tenant_id: d.id,
        title: d.name,
        subtitle: `${d.district ?? ""} • ${d.gazette ?? ""}`,
      }));
    } catch (fallbackErr) {
      if (fallbackErr?.name === "AbortError" || controller.signal.aborted) return;
    }
  }

  // إن أُلغي هذا الطلب أثناء انتظار الشبكة، لا نعرض نتائجه (طلب أحدث تولّى الأمر)
  if (controller.signal.aborted) return;

  if (!rows.length) {
    resultsBox.innerHTML = emptyHTML("لا توجد نتائج مطابقة");
    return;
  }

  // إزالة التكرار حسب tenant_id مع الإبقاء على أول ظهور (الأعلى صلة)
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

  resultsBox.querySelectorAll(".result-card").forEach((card) => {
    card.addEventListener("click", () => {
      rememberRecentTenant(card.dataset.id, card.querySelector(".result-title").textContent);
      openTenantProfile(card.dataset.id);
    });
  });
}

function rememberRecentTenant(id, name) {
  try {
    const list = JSON.parse(localStorage.getItem("recent_tenants") || "[]").filter((t) => t.id !== id);
    list.unshift({ id, name, at: Date.now() });
    localStorage.setItem("recent_tenants", JSON.stringify(list.slice(0, 8)));
  } catch (_) {}
}

function renderRecentTenants(container) {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem("recent_tenants") || "[]");
  } catch (_) {}
  if (!list.length) {
    container.innerHTML = "";
    return;
  }
  container.innerHTML = `
    <div class="recent-title">آخر ملفات تم فتحها</div>
    <div class="recent-chips">
      ${list
        .map((t) => `<button class="chip" data-id="${t.id}">${escapeHtml(t.name)}</button>`)
        .join("")}
    </div>`;
  container.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => openTenantProfile(chip.dataset.id));
  });
}

export function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
