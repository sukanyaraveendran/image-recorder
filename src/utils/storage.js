export const SETS_STORAGE_KEY = 'beforeAfterApp_sets_v1';
export const SETTINGS_STORAGE_KEY = 'beforeAfterApp_settings_v1';
export const ACTIVE_REPORT_ID_KEY = 'beforeAfterApp_activeReportId_v1';

export function loadActiveReportId() {
  try {
    return localStorage.getItem(ACTIVE_REPORT_ID_KEY) || null;
  } catch {
    return null;
  }
}

export function saveActiveReportId(id) {
  try {
    if (id) localStorage.setItem(ACTIVE_REPORT_ID_KEY, id);
    else localStorage.removeItem(ACTIVE_REPORT_ID_KEY);
  } catch {
    // ignore storage errors
  }
}

// Approximate browser localStorage limit (5 MB in UTF-16 chars / bytes varies by browser)
// In Chrome/Safari/Firefox, standard quota is ~5 MiB (~5,242,880 UTF-16 characters or bytes depending on engine).
// We report UTF-16 JS string byte size conservatively against 5 MB so users get early warning.
export const ESTIMATED_QUOTA_BYTES = 5 * 1024 * 1024;

export const DEFAULT_SETTINGS = {
  reportTitle: 'BEFORE & AFTER VIEW',
  fileName: 'before-after-installation-report',
  qualityPreset: 'high', // 'original' | 'high' | 'balanced' | 'compact'
  showPageNumbers: false,
  showSetBorders: true
};

export function createEmptySet() {
  return {
    id: `set_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    label: '',
    before: null, // { dataUrl, width, height, sizeBytes, name }
    after: null,
    qr: null,
    qrPlacement: 'auto', // 'auto' | 'middle' | 'bottom'
    createdAt: Date.now()
  };
}

export function loadSets() {
  try {
    const raw = localStorage.getItem(SETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Failed to read sets from localStorage:', err);
    return [];
  }
}

export function saveSets(sets) {
  try {
    const serialized = JSON.stringify(sets);
    localStorage.setItem(SETS_STORAGE_KEY, serialized);
    return { ok: true, usedBytes: serialized.length };
  } catch (err) {
    const isQuota =
      err?.name === 'QuotaExceededError' ||
      err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err?.code === 22 ||
      err?.code === 1014;
    return {
      ok: false,
      quotaExceeded: isQuota,
      error: isQuota
        ? 'Local storage is full! Switch to Compact quality in Settings, remove unused sets, or download your PDF and clear old records.'
        : 'Could not save to local storage.'
    };
  }
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export function getStorageUsage() {
  try {
    let totalChars = 0;
    let appChars = 0;
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      const val = localStorage.getItem(key) || '';
      const entryLen = (key?.length || 0) + val.length;
      totalChars += entryLen;
      if (key === SETS_STORAGE_KEY || key === SETTINGS_STORAGE_KEY) {
        appChars += entryLen;
      }
    }
    // UTF-16 in localStorage stores 1 char ≈ 1–2 bytes depending on engine (ASCII JSON uses 1 byte in Chrome UTF-8/latin1 mode, 2 in some WebKit engines)
    const usedBytes = totalChars;
    const appBytes = appChars;
    const percent = Math.min(100, Math.round((usedBytes / ESTIMATED_QUOTA_BYTES) * 100));
    return {
      usedBytes,
      appBytes,
      quotaBytes: ESTIMATED_QUOTA_BYTES,
      percent
    };
  } catch {
    return {
      usedBytes: 0,
      appBytes: 0,
      quotaBytes: ESTIMATED_QUOTA_BYTES,
      percent: 0
    };
  }
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function exportBackupJson(sets, settings) {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    sets
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `before-after-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
