// ============================================================
// قسم المستأجرون (نسخة محسّنة):
// • إضافة/تعديل/حذف مستأجرين مع منع التكرار الصارم
// • أرشفة واسترجاع بدل الحذف النهائي
// • تحقق سريع من التكرار قبل الحفظ (UX محسّن)
// • قيود قاعدة البيانات كخط دفاع أخير
// ============================================================

import { supabase, logAction, escapeHtml, handleError, showToast, createPaginatedTable, PAGE_SIZE } from "./shared.js";

// ============================================================
// تحسين 1: دالة تحقق متقدمة من التكرار (Fuzzy + Exact)
// ============================================================

/**
 * يبحث عن مستأجر متطابق (غير مؤرشف) بناءً على:
 *   1. رقم الجريدة (exact match) — الأولوية الأعلى
 *   2. الاسم + الناحية (exact match) — الثانية
 *   3. اسم قريب جداً (fuzzy) — تحذير إضافي للمستخدم
 * 
 * @param {string} gazette - رقم الجريدة
 * @param {string} name - اسم المستأجر
 * @param {string} district - الناحية
 * @returns {Promise<{type: string, severity: "error"|"warning", message: string, row?: object}>}
 */
async function checkForDuplicates({ gazette, name, district }) {
  const results = [];

  // فحص 1: الجريدة (إذا تم إدخالها)
  if (gazette?.trim()) {
    const { data } = await supabase
      .from("main_data")
      .select("id, name, district")
      .eq("gazette", gazette.trim())
      .is("deleted_at", null)
      .maybeSingle();
    
    if (data) {
      return {
        type: "gazette",
        severity: "error",
        message: `❌ يوجد مستأجر آخر بنفس رقم الجريدة: "${escapeHtml(data.name)}" في ${data.district || "بدون ناحية"}`,
        row: data,
      };
    }
  }

  // فحص 2: الاسم + الناحية (معاً)
  if (name?.trim()) {
    const query = supabase
      .from("main_data")
      .select("id, name, gazette")
      .ilike("name", name.trim()) // تجاهل الحالة
      .is("deleted_at", null);

    const finalQuery = district?.trim()
      ? query.eq("district", district.trim())
      : query.is("district", null);

    const { data } = await finalQuery.maybeSingle();

    if (data) {
      return {
        type: "name_district",
        severity: "error",
        message: `❌ يوجد مستأجر آخر بنفس الاسم والناحية: "${escapeHtml(data.name)}" (جريدة: ${data.gazette || "بدون"})`,
        row: data,
      };
    }
  }

  // فحص 3: أسماء قريبة جداً (تحذير فقط، وليس خطأ)
  // هذا يساعد في اكتشاف أخطاء إملائية بسيطة قبل الحفظ
  if (name?.trim() && name.length > 3) {
    const similarResults = await supabase.rpc("search_similar_names", {
      search_name: name.trim(),
      threshold: 0.8, // 80% تطابق (لو كانت الدالة موجودة)
      limit: 1,
    }).catch(() => ({ data: [] })); // fallback آمن إن لم تكن الدالة موجودة

    if (similarResults.data?.length) {
      results.push({
        type: "similar_name",
        severity: "warning",
        message: `⚠️ يوجد مستأجر بنفس الاسم قريباً: "${escapeHtml(similarResults.data[0].name)}" — هل تقصد هذا المستأجر؟`,
      });
    }
  }

  // أعد أهم التحذيرات أولاً
  return results.length ? results[0] : null;
}

// ============================================================
// تحسين 2: واجهة البحث والتحقق (Real-time Preview)
// ============================================================

/**
 * يُظهر معاينة حية (preview) لنتائج البحث عن تكرار
 * بينما يكتب المستخدم في حقول الاسم والناحية والجريدة
 */
function attachLiveValidation(box) {
  const nameInput = box.querySelector("#t-name");
  const districtInput = box.querySelector("#t-district");
  const gazetteInput = box.querySelector("#t-gazette");
  let previewBox = box.querySelector("#duplicate-preview");

  // أنشئ صندوق preview إذا لم يكن موجوداً
  if (!previewBox) {
    previewBox = document.createElement("div");
    previewBox.id = "duplicate-preview";
    previewBox.className = "duplicate-preview";
    nameInput.parentElement.insertAdjacentElement("afterend", previewBox);
  }

  const checkPreview = async () => {
    const result = await checkForDuplicates({
      gazette: gazetteInput.value,
      name: nameInput.value,
      district: districtInput.value,
    });

    if (!result) {
      previewBox.innerHTML = "";
      previewBox.classList.remove("show");
      return;
    }

    const icon = result.severity === "error" ? "❌" : "⚠️";
    previewBox.innerHTML = `<div class="preview-item ${result.severity}">${icon} ${result.message}</div>`;
    previewBox.classList.add("show");
  };

  // تحديث المعاينة على كل كتابة (مع debounce)
  const debouncedCheck = debounce(checkPreview, 400);
  nameInput.addEventListener("input", debouncedCheck);
  districtInput.addEventListener("input", debouncedCheck);
  gazetteInput.addEventListener("input", debouncedCheck);
}

// helper: debounce بسيط
function debounce(fn, delay) {
  let timeoutId;
  return function (...args) {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn.apply(this, args), delay);
  };
}

// ============================================================
// تحسين 3: واجهة جدول المستأجرين المحسّنة
// ============================================================

export async function renderTenantsSection(box) {
  box.innerHTML = `
    <div class="calc-card">
      <h3>✨ إضافة مستأجر جديد</h3>
      <p class="muted">جميع الحقول تُتحقق تلقائياً من التكرار قبل الحفظ.</p>
      <div class="form-grid">
        <input id="t-name" placeholder="اسم المستأجر *" autocomplete="off" />
        <input id="t-gazette" placeholder="رقم الجريدة (حصري)" autocomplete="off" />
        <input id="t-district" placeholder="الناحية" autocomplete="off" />
        <input id="t-occupant" placeholder="واضع اليد" autocomplete="off" />
        <input id="t-feddan" type="number" step="any" placeholder="فدان" />
        <input id="t-qirat" type="number" step="any" placeholder="قيراط" />
        <input id="t-share" type="number" step="any" placeholder="سهم" />
        <input id="t-location" placeholder="رابط الموقع الجغرافي" type="url" />
      </div>
      <!-- سيُضاف صندوق المعاينة هنا تلقائياً -->
      <button id="t-add-btn" class="mini-btn">➕ إضافة</button>
    </div>
    <div id="tenants-table" class="admin-table"></div>
  `;

  // تفعيل المعاينة الحية للتكرار
  attachLiveValidation(box);

  // إعداد جدول المستأجرين
  const paginator = createPaginatedTable({
    container: box.querySelector("#tenants-table"),
    pageSize: PAGE_SIZE,
    emptyMessage: "لا يوجد مستأجرون بعد",
    fetchPage: (from, to) =>
      supabase
        .from("main_data")
        .select("id, name, district, gazette, feddan, qirat, share, violations_count, deleted_at", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(from, to),
    renderRow: (t) => `<div class="list-row ${t.deleted_at ? "archived" : ""}" data-id="${t.id}">
      <b>${escapeHtml(t.name)}</b>
      <span>${escapeHtml(t.district ?? "—")} • ${escapeHtml(t.gazette ?? "—")}</span>
      <span>${t.feddan ?? 0}ف:${t.qirat ?? 0}ق:${t.share ?? 0}س ${t.violations_count ? "⚠️" + t.violations_count : ""}</span>
      <div class="row-actions">
        ${t.deleted_at ? `<button class="restore-btn">↩️ استرجاع</button>` : `<button class="archive-btn">🗄️ أرشفة</button>`}
      </div>
    </div>`,
    onMount: (rowsBox) => {
      rowsBox.querySelectorAll(".archive-btn").forEach((btn) =>
        btn.addEventListener("click", async (e) => {
          const id = e.target.closest(".list-row").dataset.id;
          if (!confirm("أرشفة هذا المستأجر؟ (يمكن الاسترجاع لاحقاً)")) return;
          const { error } = await supabase.from("main_data").update({ deleted_at: new Date().toISOString() }).eq("id", id);
          if (error) return handleError(error, "أرشفة مستأجر");
          await logAction("WARNING", "UPDATE", `أرشفة مستأجر ${id}`, "main_data");
          showToast("✅ تمت الأرشفة", "success");
          paginator.refresh();
        })
      );
      rowsBox.querySelectorAll(".restore-btn").forEach((btn) =>
        btn.addEventListener("click", async (e) => {
          const id = e.target.closest(".list-row").dataset.id;
          const { error } = await supabase.from("main_data").update({ deleted_at: null }).eq("id", id);
          if (error) return handleError(error, "استرجاع مستأجر");
          await logAction("INFO", "UPDATE", `استرجاع مستأجر ${id}`, "main_data");
          showToast("✅ تم الاسترجاع", "success");
          paginator.refresh();
        })
      );
    },
  });

  // معالج زر الإضافة
  box.querySelector("#t-add-btn").addEventListener("click", async () => {
    const addBtn = box.querySelector("#t-add-btn");
    const name = box.querySelector("#t-name").value.trim();
    
    // تحقق أساسي
    if (!name) return showToast("⚠️ الاسم مطلوب", "warning");

    const gazette = box.querySelector("#t-gazette").value.trim() || null;
    const district = box.querySelector("#t-district").value.trim() || null;

    addBtn.disabled = true;
    try {
      // فحص متقدم للتكرار
      const duplicate = await checkForDuplicates({ gazette, name, district });
      if (duplicate) {
        showToast(duplicate.message, duplicate.severity);
        return;
      }

      // بيانات المستأجر الجديد
      const payload = {
        name,
        gazette,
        district,
        occupant: box.querySelector("#t-occupant").value?.trim() || null,
        feddan: Number(box.querySelector("#t-feddan").value) || null,
        qirat: Number(box.querySelector("#t-qirat").value) || null,
        share: Number(box.querySelector("#t-share").value) || null,
        location_url: box.querySelector("#t-location").value?.trim() || null,
      };

      // حاول الإدراج
      const { error } = await supabase.from("main_data").insert(payload);
      if (error) {
        // خطأ unique_violation: حدث تسابق (طلبين في نفس اللحظة)
        if (error.code === "23505") {
          showToast("❌ هذا المستأجر مُدرَج بالفعل (ربما أضافه شخص آخر الآن)", "error");
          return;
        }
        return handleError(error, "إضافة مستأجر");
      }

      // نجح! سجّل الإجراء وحدّث الجدول
      await logAction("INFO", "INSERT", `إضافة مستأجر: ${name}`, "main_data");
      showToast("✅ تمت إضافة المستأجر بنجاح", "success");
      
      // مسح النموذج
      box.querySelectorAll(".form-grid input").forEach((i) => (i.value = ""));
      box.querySelector("#duplicate-preview").innerHTML = "";
      
      // تحديث الجدول
      paginator.reload();
    } finally {
      addBtn.disabled = false;
    }
  });
}

// ============================================================
// CSS محسّن (CSS-in-JS) — أضف هذا إلى style.css أيضاً:
// ============================================================

/*
.duplicate-preview {
  display: none;
  margin-top: 12px;
  padding: 12px;
  border-radius: 6px;
  background-color: #fff3cd;
  border-left: 4px solid #ff9800;
  font-size: 14px;
  direction: rtl;
}

.duplicate-preview.show {
  display: block;
}

.duplicate-preview .preview-item {
  line-height: 1.5;
}

.duplicate-preview .preview-item.error {
  background-color: #ffebee;
  border-left-color: #f44336;
  color: #c62828;
}

.duplicate-preview .preview-item.warning {
  background-color: #fff3e0;
  border-left-color: #ff9800;
  color: #e65100;
}
*/

// ============================================================
// تصدير الدوال للاستخدام الخارجي (إن لزم)
// ============================================================

export { checkForDuplicates };
