export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
  localStorage.setItem("theme", theme);
}

export function applyFontScale(scale) {
  document.documentElement.style.setProperty("--font-scale", scale || 1);
  localStorage.setItem("font_scale", String(scale || 1));
}

export function loadSavedThemePreferences() {
  const theme = localStorage.getItem("theme") || "light";
  const scale = Number(localStorage.getItem("font_scale") || 1);
  applyTheme(theme);
  applyFontScale(scale);
}
