import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});

// تسجيل عملية في system_logs (لا يوقف التطبيق إن فشل)
export async function logAction(log_type, operation, details, context) {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from("system_logs").insert({
      log_type,
      operation,
      user_id: user?.id ?? null,
      details,
      context,
    });
  } catch (err) {
    console.warn("تعذّر تسجيل الحدث:", err.message);
  }
}
