export const THEME_MODES = Object.freeze(['auto', 'light', 'dark']);
export const THEME_STORAGE_KEY = 'foxclass.themeMode';

export function resolveTheme(mode, date = new Date()) {
  if (mode === 'light' || mode === 'dark') return mode;
  const hour = date.getHours();
  return hour >= 8 && hour < 22 ? 'light' : 'dark';
}

export function normalizeThemeMode(value) {
  return THEME_MODES.includes(value) ? value : 'auto';
}

export function readThemeMode(storage = globalThis.localStorage) {
  try {
    return normalizeThemeMode(storage?.getItem?.(THEME_STORAGE_KEY));
  } catch {
    return 'auto';
  }
}

export function saveThemeMode(mode, storage = globalThis.localStorage) {
  const normalized = normalizeThemeMode(mode);
  try {
    storage?.setItem?.(THEME_STORAGE_KEY, normalized);
  } catch {
    // Theme persistence is best effort; the current session still applies it.
  }
  return normalized;
}

export function applyTheme(mode, root = globalThis.document?.documentElement, date = new Date()) {
  const normalized = normalizeThemeMode(mode);
  const resolved = resolveTheme(normalized, date);
  if (root) root.dataset.theme = resolved;
  return { mode: normalized, resolved };
}
