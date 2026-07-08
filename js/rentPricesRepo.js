// ============================================================
// مستودع أسعار إيجار الفدان السنوية — مربوط بجدول rent_prices في
// Supabase (بدل التخزين المحلي عبر IndexedDB سابقاً)، بحيث يرى كل
// المستخدمين نفس السعر لنفس السنة بدل أن يُخزَّن على كل جهاز وحده.
// جدول القاعدة: rent_prices(rent_year smallint PK, price numeric, updated_at)
// راجع database/002_enhancements.sql (تعريف الجدول والصلاحيات RLS).
// ============================================================
import { supabase, logAction } from "./supabaseClient.js";
import { handleError } from "./errorHandler.js";

/** يجلب سعر إيجار الفدان لسنة معيّنة، أو null إن لم يوجد سجل بعد */
export async function getRentPrice(year) {
  const { data, error } = await supabase.from("rent_prices").select("rent_year, price").eq("rent_year", Number(year)).maybeSingle();
  if (error) {
    handleError(error, "تحميل سعر إيجار الفدان");
    return null;
  }
  return data ? { year: data.rent_year, price: data.price } : null;
}

/** يحفظ/يحدّث سعر إيجار الفدان لسنة معيّنة (upsert على المفتاح rent_year) */
export async function saveRentPrice(year, price) {
  const payload = { rent_year: Number(year), price: Number(price) || 0, updated_at: new Date().toISOString() };
  const { error } = await supabase.from("rent_prices").upsert(payload, { onConflict: "rent_year" });
  if (error) {
    handleError(error, "حفظ سعر إيجار الفدان");
    return false;
  }
  await logAction("INFO", "UPSERT", `تحديث سعر إيجار الفدان لسنة ${payload.rent_year} إلى ${payload.price}`, "rent_prices");
  return true;
}

/** يجلب كل أسعار السنوات المخزّنة في القاعدة، مرتبة تنازلياً بالسنة */
export async function getAllRentPrices() {
  const { data, error } = await supabase.from("rent_prices").select("rent_year, price").order("rent_year", { ascending: false });
  if (error) {
    handleError(error, "تحميل كل أسعار الإيجار");
    return [];
  }
  return (data || []).map((r) => ({ year: r.rent_year, price: r.price }));
}
