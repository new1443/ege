import { supabase, logAction } from "./supabaseClient.js";

let currentProfile = null;

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  await logAction("INFO", "LOGIN", `تسجيل دخول: ${email}`, "auth");
  return data;
}

export async function signOut() {
  const { data: { user } } = await supabase.auth.getUser();
  await logAction("INFO", "LOGOUT", `تسجيل خروج: ${user?.email ?? ""}`, "auth");
  await supabase.auth.signOut();
  currentProfile = null;
}

export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

/** يجلب صف profiles الخاص بالمستخدم الحالي (الدور، التفضيلات) ويخزّنه مؤقتاً */
export async function getCurrentProfile(forceRefresh = false) {
  if (currentProfile && !forceRefresh) return currentProfile;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  if (error) {
    console.warn("تعذّر جلب الملف الشخصي:", error.message);
    return null;
  }
  currentProfile = { ...data, email: user.email };
  return currentProfile;
}

export function isAdmin(profile) {
  return profile?.role === "admin";
}
export function canEdit(profile) {
  return profile?.role === "admin" || profile?.role === "editor";
}

export function onAuthStateChange(callback) {
  return supabase.auth.onAuthStateChange((_event, session) => {
    currentProfile = null;
    callback(session);
  });
}
