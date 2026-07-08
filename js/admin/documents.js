// ============================================================
// قسم الوثائق: إضافة وثيقة جديدة مع رفع فعلي للملف إلى Supabase
// Storage (bucket: documents)، أو إلصاق رابط خارجي بدلاً من الرفع.
// ============================================================
import { supabase, logAction, escapeHtml, handleError, showToast, createPaginatedTable, PAGE_SIZE, attachTenantAutocomplete, DOCUMENTS_BUCKET } from "./shared.js";

export async function renderDocumentsSection(box) {
  box.innerHTML = `
    <div class="calc-card">
      <h3>إضافة وثيقة جديدة</h3>
      <div class="form-grid">
        <input id="d-tenant-search" placeholder="اسم المستأجر *" />
        <input id="d-type" placeholder="نوع الوثيقة" />
        <input id="d-number" placeholder="رقم الوثيقة" />
        <input id="d-authority" placeholder="الجهة المصدرة" />
        <input id="d-date" type="date" placeholder="تاريخ الوثيقة" />
      </div>
      <div id="d-suggestions" class="tenant-suggestions"></div>

      <div id="d-file-drop" class="file-drop">
        <input type="file" id="d-file-input" hidden accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx" />
        <p>📎 اسحب الملف هنا، أو <button type="button" id="d-file-browse" class="link-btn">اختر ملفاً</button></p>
        <div id="d-file-name" class="muted"></div>
      </div>
      <input id="d-url" placeholder="أو الصق رابط ملف خارجي بدلاً من الرفع (اختياري)" />

      <button id="d-add-btn" class="mini-btn">إضافة الوثيقة</button>
    </div>
    <div id="documents-table" class="admin-table"></div>
  `;
  let selectedTenantId = null;
  let selectedTenantName = null;
  let selectedFile = null;

  attachTenantAutocomplete(box.querySelector("#d-tenant-search"), box.querySelector("#d-suggestions"), (id, name) => {
    selectedTenantId = id;
    selectedTenantName = name;
  });

  // -------- منطقة السحب والإفلات لرفع الملف --------
  const dropZone = box.querySelector("#d-file-drop");
  const fileInput = box.querySelector("#d-file-input");
  const fileNameLabel = box.querySelector("#d-file-name");
  const browseBtn = box.querySelector("#d-file-browse");

  function setSelectedFile(file) {
    selectedFile = file || null;
    fileNameLabel.textContent = selectedFile ? `الملف المختار: ${selectedFile.name} (${(selectedFile.size / 1024).toFixed(0)} كيلوبايت)` : "";
  }

  browseBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => setSelectedFile(fileInput.files?.[0]));
  ["dragover", "dragenter"].forEach((evt) =>
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.add("dragover");
    })
  );
  ["dragleave", "dragend"].forEach((evt) => dropZone.addEventListener(evt, () => dropZone.classList.remove("dragover")));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("dragover");
    const file = e.dataTransfer.files?.[0];
    if (file) setSelectedFile(file);
  });

  const paginator = createPaginatedTable({
    container: box.querySelector("#documents-table"),
    pageSize: PAGE_SIZE,
    emptyMessage: "لا توجد وثائق مسجّلة",
    fetchPage: (from, to) =>
      supabase
        .from("documents")
        .select("id, tenant_name, document_type, document_number, authority, document_date, document_url", { count: "exact" })
        .order("document_date", { ascending: false })
        .range(from, to),
    renderRow: (d) => `<div class="list-row" data-id="${d.id}">
      <b>${escapeHtml(d.tenant_name ?? "—")}</b>
      <span>${escapeHtml(d.document_type ?? "وثيقة")} #${escapeHtml(d.document_number ?? "")} — ${escapeHtml(d.authority ?? "—")}</span>
      <small>${d.document_date ?? ""} ${d.document_url ? `— <a href="${d.document_url}" target="_blank" rel="noopener">فتح الملف ↗</a>` : ""}</small>
      <div class="row-actions"><button class="del-doc-btn">🗑️ حذف</button></div>
    </div>`,
    onMount: (rowsBox) => {
      rowsBox.querySelectorAll(".del-doc-btn").forEach((btn) =>
        btn.addEventListener("click", async (e) => {
          const id = e.target.closest(".list-row").dataset.id;
          if (!confirm("حذف هذه الوثيقة نهائياً؟")) return;
          const { error } = await supabase.from("documents").delete().eq("id", id);
          if (error) return handleError(error, "حذف وثيقة");
          await logAction("WARNING", "DELETE", `حذف وثيقة ${id}`, "documents");
          showToast("تم الحذف", "success");
          paginator.refresh();
        })
      );
    },
  });

  box.querySelector("#d-add-btn").addEventListener("click", async () => {
    if (!selectedTenantId) return showToast("اختر مستأجراً من نتائج البحث أولاً", "warning");

    const addBtn = box.querySelector("#d-add-btn");
    addBtn.disabled = true;
    const originalLabel = addBtn.textContent;

    let documentUrl = box.querySelector("#d-url").value.trim() || null;

    if (selectedFile) {
      addBtn.textContent = "جارٍ رفع الملف...";
      const uploadedUrl = await uploadDocumentFile(selectedFile, selectedTenantId);
      if (!uploadedUrl) {
        addBtn.disabled = false;
        addBtn.textContent = originalLabel;
        return; // فشل الرفع، تم عرض رسالة الخطأ بالفعل عبر handleError
      }
      documentUrl = uploadedUrl;
    }

    const payload = {
      tenant_id: selectedTenantId,
      tenant_name: selectedTenantName,
      document_type: box.querySelector("#d-type").value || null,
      document_number: box.querySelector("#d-number").value || null,
      authority: box.querySelector("#d-authority").value || null,
      document_date: box.querySelector("#d-date").value || null,
      document_url: documentUrl,
      document_name: selectedFile?.name || null,
    };
    const { error } = await supabase.from("documents").insert(payload);
    addBtn.disabled = false;
    addBtn.textContent = originalLabel;
    if (error) return handleError(error, "إضافة وثيقة");
    await logAction("INFO", "INSERT", `إضافة وثيقة لـ ${selectedTenantName}`, "documents");
    showToast("تمت إضافة الوثيقة", "success");
    box.querySelectorAll(".form-grid input, #d-url").forEach((i) => (i.value = ""));
    setSelectedFile(null);
    fileInput.value = "";
    selectedTenantId = null;
    paginator.reload();
  });
}

/**
 * يرفع ملف وثيقة إلى Supabase Storage (bucket: documents) ضمن مجلد باسم المستأجر،
 * ويُعيد الرابط العام للملف، أو null مع عرض رسالة خطأ عند الفشل.
 */
async function uploadDocumentFile(file, tenantId) {
  const MAX_SIZE_MB = 15;
  if (file.size > MAX_SIZE_MB * 1024 * 1024) {
    showToast(`حجم الملف يتجاوز ${MAX_SIZE_MB} ميجابايت`, "warning");
    return null;
  }
  const ext = (file.name.split(".").pop() || "bin").toLowerCase();
  const uniqueSuffix = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const path = `${tenantId}/${uniqueSuffix}.${ext}`;

  const { error: uploadError } = await supabase.storage.from(DOCUMENTS_BUCKET).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: file.type || undefined,
  });
  if (uploadError) {
    handleError(uploadError, "رفع ملف الوثيقة");
    return null;
  }
  const { data } = supabase.storage.from(DOCUMENTS_BUCKET).getPublicUrl(path);
  return data?.publicUrl ?? null;
}
