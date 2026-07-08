import { supabase, logAction } from "./supabaseClient.js";
import { escapeHtml } from "./search.js";
import { debounce } from "./utils/debounce.js";

export async function renderNotesTab(container) {
  container.innerHTML = `
    <h2>📝 المذكرة</h2>
    <div class="note-composer">
      <textarea id="note-content" placeholder="اكتب ملاحظة جديدة..." rows="3"></textarea>
      <div class="note-composer-row">
        <input id="note-tenant-search" placeholder="ربط بمستأجر (اختياري) — اكتب اسمه" />
        <input id="note-reminder" type="datetime-local" title="تذكير بتاريخ" />
        <button id="note-add-btn">+ إضافة</button>
      </div>
      <div id="note-tenant-suggestions" class="tenant-suggestions"></div>
    </div>
    <div id="notes-list" class="notes-list"></div>
  `;

  let linkedTenantId = null;
  let linkedTenantName = null;

  const tenantSearchInput = container.querySelector("#note-tenant-search");
  const suggestionsBox = container.querySelector("#note-tenant-suggestions");
  const debouncedTenantSearch = debounce(async (term) => {
    const { data } = await supabase.from("main_data").select("id, name").ilike("name", `%${term}%`).limit(6);
    suggestionsBox.innerHTML = (data || [])
      .map((t) => `<button class="chip" data-id="${t.id}" data-name="${escapeHtml(t.name)}">${escapeHtml(t.name)}</button>`)
      .join("");
    suggestionsBox.querySelectorAll(".chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        linkedTenantId = chip.dataset.id;
        linkedTenantName = chip.dataset.name;
        tenantSearchInput.value = linkedTenantName;
        suggestionsBox.innerHTML = "";
      });
    });
  }, 300);
  tenantSearchInput.addEventListener("input", () => {
    linkedTenantId = null;
    const term = tenantSearchInput.value.trim();
    if (term.length < 2) {
      suggestionsBox.innerHTML = "";
      return;
    }
    debouncedTenantSearch(term);
  });

  container.querySelector("#note-add-btn").addEventListener("click", async () => {
    const content = container.querySelector("#note-content").value.trim();
    if (!content) return;
    const reminderVal = container.querySelector("#note-reminder").value;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { error } = await supabase.from("notes").insert({
      user_id: user.id,
      tenant_id: linkedTenantId,
      content,
      reminder_at: reminderVal ? new Date(reminderVal).toISOString() : null,
    });
    if (error) {
      alert("تعذّرت إضافة الملاحظة: " + error.message);
      return;
    }
    await logAction("INFO", "INSERT", "إضافة ملاحظة جديدة", "notes");
    container.querySelector("#note-content").value = "";
    container.querySelector("#note-reminder").value = "";
    tenantSearchInput.value = "";
    linkedTenantId = null;
    loadNotes(container);
  });

  loadNotes(container);
}

async function loadNotes(container) {
  const list = container.querySelector("#notes-list");
  list.innerHTML = `<div class="muted">جارٍ التحميل...</div>`;
  const { data, error } = await supabase
    .from("notes")
    .select("*, main_data(name)")
    .order("is_pinned", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    list.innerHTML = `<div class="muted">تعذّر تحميل المذكرة: ${escapeHtml(error.message)}</div>`;
    return;
  }
  if (!data.length) {
    list.innerHTML = `<div class="muted">لا توجد ملاحظات بعد</div>`;
    return;
  }

  list.innerHTML = data
    .map(
      (n) => `
    <div class="note-card ${n.is_pinned ? "pinned" : ""}" data-id="${n.id}">
      <div class="note-body">${escapeHtml(n.content)}</div>
      <div class="note-meta">
        ${n.main_data ? `<span class="tag">🔗 ${escapeHtml(n.main_data.name)}</span>` : ""}
        ${n.reminder_at ? `<span class="tag">⏰ ${new Date(n.reminder_at).toLocaleString("ar-EG")}</span>` : ""}
        <span class="tag">${new Date(n.created_at).toLocaleDateString("ar-EG")}</span>
      </div>
      <div class="note-actions">
        <button class="pin-btn">${n.is_pinned ? "📌 إلغاء التثبيت" : "📍 تثبيت"}</button>
        <button class="del-btn">🗑️ حذف</button>
      </div>
    </div>`
    )
    .join("");

  list.querySelectorAll(".pin-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const card = e.target.closest(".note-card");
      const id = card.dataset.id;
      const isPinned = card.classList.contains("pinned");
      await supabase.from("notes").update({ is_pinned: !isPinned }).eq("id", id);
      loadNotes(container);
    });
  });
  list.querySelectorAll(".del-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const card = e.target.closest(".note-card");
      if (!confirm("حذف هذه الملاحظة؟")) return;
      await supabase.from("notes").delete().eq("id", card.dataset.id);
      loadNotes(container);
    });
  });
}
