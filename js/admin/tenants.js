// ============================================================
// قسم المستأجرون: إضافة مستأجر جديد + جدول مُقسّم على صفحات
// (أرشفة/استرجاع بدل الحذف النهائي).
// ============================================================
import { supabase, logAction, escapeHtml, handleError, showToast, createPaginatedTable, PAGE_SIZE } from "./shared.js";

export async function renderTenantsSection(box) {
  box.innerHTML = `
    <div class="calc-card">
      <h3>إضافة مستأجر جديد</h3>
      <div class="form-grid">
        <input id="t-name" placeholder="الاسم *" />
        <input id="t-gazette" placeholder="الجريدة" />
        <input id="t-district" placeholder="الناحية" />
        <input id="t-occupant" placeholder="واضع اليد" />
        <input id="t-feddan" type="number" step="any" placeholder="فدان" />
        <input id="t-qirat" type="number" step="any" placeholder="قيراط" />
        <input id="t-share" type="number" step="any" placeholder="سهم" />
        <input id="t-location" placeholder="رابط الموقع الجغرافي" />
      </div>
      <button id="t-add-btn" class="mini-btn">إضافة</button>
    </div>
    <div id="tenants-table" class="admin-table"></div>
  `;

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
          showToast("تمت الأرشفة", "success");
          paginator.refresh();
        })
      );
      rowsBox.querySelectorAll(".restore-btn").forEach((btn) =>
        btn.addEventListener("click", async (e) => {
          const id = e.target.closest(".list-row").dataset.id;
          const { error } = await supabase.from("main_data").update({ deleted_at: null }).eq("id", id);
          if (error) return handleError(error, "استرجاع مستأجر");
          await logAction("INFO", "UPDATE", `استرجاع مستأجر ${id}`, "main_data");
          showToast("تم الاسترجاع", "success");
          paginator.refresh();
        })
      );
    },
  });

  box.querySelector("#t-add-btn").addEventListener("click", async () => {
    const name = box.querySelector("#t-name").value.trim();
    if (!name) return showToast("الاسم مطلوب", "warning");
    const gazette = box.querySelector("#t-gazette").value.trim() || null;
    const district = box.querySelector("#t-district").value.trim() || null;

    const addBtn = box.querySelector("#t-add-btn");
    addBtn.disabled = true;
    try {
      // تحقق مسبق من التكرار (رقم الجريدة، أو الاسم+الناحية معاً) قبل الإدراج،
      // لعرض رسالة خطأ واضحة ومحددة بدل الاعتماد فقط على رفض قاعدة البيانات.
      const dup = await findDuplicateTenant({ gazette, name, district });
      if (dup) {
        showToast(dup, "warning");
        return;
      }

      const payload = {
        name,
        gazette,
        district,
        occupant: box.querySelector("#t-occupant").value || null,
        feddan: Number(box.querySelector("#t-feddan").value) || null,
        qirat: Number(box.querySelector("#t-qirat").value) || null,
        share: Number(box.querySelector("#t-share").value) || null,
        location_url: box.querySelector("#t-location").value || null,
      };
      const { error } = await supabase.from("main_data").insert(payload);
      if (error) {
        // شبكة الأمان الأخيرة: إن أفلت تكرار من الفحص المسبق (حالة تسابق نادرة
        // بين مستخدمين)، فقيد UNIQUE في قاعدة البيانات (005_add_unique_constraints.sql)
        // سيرفضه برمز 23505، وerrorHandler.js يترجمه لرسالة "قيمة مكررة" مفهومة.
        return handleError(error, "إضافة مستأجر");
      }
      await logAction("INFO", "INSERT", `إضافة مستأجر: ${name}`, "main_data");
      showToast("تمت إضافة المستأجر بنجاح", "success");
      box.querySelectorAll(".form-grid input").forEach((i) => (i.value = ""));
      paginator.reload();
    } finally {
      addBtn.disabled = false;
    }
  });
}

/**
 * يتحقق من وجود مستأجر آخر (غير مؤرشف) بنفس رقم الجريدة، أو بنفس
 * الاسم ضمن نفس الناحية. يُعيد رسالة خطأ عربية جاهزة للعرض، أو null
 * إن لم يوجد أي تكرار.
 * @param {{gazette: string|null, name: string, district: string|null}} params
 * @param {string} [excludeId] استثناء سجل معيّن من الفحص (عند التعديل)
 */
export async function findDuplicateTenant({ gazette, name, district }, excludeId) {
  if (gazette) {
    let query = supabase.from("main_data").select("id, name").eq("gazette", gazette).is("deleted_at", null).limit(1);
    if (excludeId) query = query.neq("id", excludeId);
    const { data, error } = await query;
    if (!error && data && data.length) {
      return `رقم الجريدة "${gazette}" مستخدم بالفعل للمستأجر "${data[0].name}"`;
    }
  }
  if (district) {
    let query = supabase
      .from("main_data")
      .select("id")
      .eq("name", name)
      .eq("district", district)
      .is("deleted_at", null)
      .limit(1);
    if (excludeId) query = query.neq("id", excludeId);
    const { data, error } = await query;
    if (!error && data && data.length) {
      return `يوجد مستأجر بنفس الاسم "${name}" في نفس الناحية "${district}" بالفعل`;
    }
  }
  return null;
}
