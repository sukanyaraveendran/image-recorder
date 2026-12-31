import { SETS_STORAGE_KEY } from './storage.js';

const DB_NAME = 'beforeAfterRecorderDB';
const DB_VERSION = 2;
const SETS_STORE = 'sets';
const IMAGES_STORE = 'images';
const REPORTS_STORE = 'reports';
const REPORT_IMAGES_STORE = 'reportImages';

let dbInstance = null;
let dbPromise = null;

function resetDbConnection() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close errors
    }
  }
  dbInstance = null;
  dbPromise = null;
}

// iOS Safari closes IndexedDB connections when backgrounding/switching to Camera or Photos.
// Clearing the cached handle ensures the next read/write opens a fresh connection cleanly.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    resetDbConnection();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      // Wait? Don't forcibly break an in-flight write, just mark handlers below to recover if Safari closes it.
      return;
    }
  });
}

function isClosingConnectionError(err) {
  const name = err?.name || '';
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    name === 'InvalidStateError' ||
    msg.includes('database connection is closing') ||
    msg.includes('connection is closing') ||
    msg.includes('the database connection was closed') ||
    msg.includes('connection was lost') ||
    msg.includes('backing store') ||
    name === 'UnknownError'
  );
}

function openDb() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      dbPromise = null;
      reject(err);
      return;
    }

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SETS_STORE)) {
        db.createObjectStore(SETS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(IMAGES_STORE)) {
        db.createObjectStore(IMAGES_STORE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(REPORTS_STORE)) {
        db.createObjectStore(REPORTS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(REPORT_IMAGES_STORE)) {
        db.createObjectStore(REPORT_IMAGES_STORE, { keyPath: 'key' });
      }
    };

    req.onblocked = () => {
      resetDbConnection();
      reject(new Error('Database upgrade blocked. Please close other tabs and try again.'));
    };

    req.onsuccess = () => {
      const db = req.result;
      dbInstance = db;

      db.onclose = () => {
        if (dbInstance === db) {
          dbInstance = null;
          dbPromise = null;
        }
      };

      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        if (dbInstance === db) {
          dbInstance = null;
          dbPromise = null;
        }
      };

      db.onerror = () => {
        // Keep recoverable; withDbRetry handles invalid state errors
      };

      resolve(db);
    };

    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Could not open IndexedDB storage.'));
    };
  });

  return dbPromise;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs an IndexedDB operation with automatic reconnect & retry when iOS Safari
 * closes the underlying IDBDatabase connection (e.g. after switching to Camera/Files).
 */
async function withDbRetry(operation, attempts = 3) {
  let lastError;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const db = await openDb();
      return await operation(db);
    } catch (err) {
      lastError = err;
      if (isClosingConnectionError(err) && i < attempts - 1) {
        resetDbConnection();
        await delay(80 * (i + 1));
        continue;
      }
      if (isClosingConnectionError(err)) {
        resetDbConnection();
      }
      throw err;
    }
  }
  throw lastError;
}

/**
 * Ensures any File from iOS Camera/Photo Library is copied into a durable in-memory
 * ArrayBuffer-backed Blob before storing in IndexedDB.
 */
export async function toDurableBlob(input, fallbackType = 'image/jpeg') {
  if (!input) return null;
  if (typeof input.arrayBuffer === 'function') {
    const buffer = await input.arrayBuffer();
    return new Blob([buffer], { type: input.type || fallbackType });
  }
  return input;
}

function idbReq(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted.'));
  });
}

export function dataUrlToBlob(dataUrl) {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);base64/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read stored image blob.'));
    reader.readAsDataURL(blob);
  });
}

function hydrateImageRecord(record) {
  if (!record?.blob) return null;
  const objectUrl = URL.createObjectURL(record.blob);
  return {
    dataUrl: objectUrl,
    blob: record.blob,
    width: record.width,
    height: record.height,
    sizeBytes: record.sizeBytes || record.blob.size,
    name: record.name || 'image.jpg',
    type: record.type || record.blob.type || 'image/jpeg',
    isObjectUrl: true
  };
}

function stripSetForMeta(set, order) {
  return {
    id: set.id,
    order,
    label: set.label || '',
    qrPlacement: set.qrPlacement || 'auto',
    createdAt: set.createdAt || Date.now()
  };
}

export function imageKey(setId, field) {
  return `${setId}:${field}`;
}

export async function migrateFromLocalStorageIfNeeded() {
  try {
    const raw = localStorage.getItem(SETS_STORAGE_KEY);
    if (!raw) return false;
    const oldSets = JSON.parse(raw);
    if (!Array.isArray(oldSets) || oldSets.length === 0) {
      localStorage.removeItem(SETS_STORAGE_KEY);
      return false;
    }

    await withDbRetry(async (db) => {
      const tx = db.transaction([SETS_STORE, IMAGES_STORE], 'readwrite');
      const setsStore = tx.objectStore(SETS_STORE);
      const imagesStore = tx.objectStore(IMAGES_STORE);

      oldSets.forEach((set, idx) => {
        if (!set?.id) return;
        setsStore.put(stripSetForMeta(set, idx));
        ['before', 'after', 'qr'].forEach((field) => {
          const img = set[field];
          if (img?.dataUrl?.startsWith('data:')) {
            const blob = dataUrlToBlob(img.dataUrl);
            imagesStore.put({
              key: imageKey(set.id, field),
              blob,
              width: img.width || 0,
              height: img.height || 0,
              sizeBytes: blob.size,
              name: img.name || `${field}.jpg`,
              type: blob.type
            });
          }
        });
      });

      await txDone(tx);
    });

    localStorage.removeItem(SETS_STORAGE_KEY);
    return true;
  } catch (err) {
    console.warn('Migration from localStorage skipped:', err);
    return false;
  }
}

export async function loadAllSetsFromDb() {
  await migrateFromLocalStorageIfNeeded();

  const { rawSets, rawImages } = await withDbRetry(async (db) => {
    const tx = db.transaction([SETS_STORE, IMAGES_STORE], 'readonly');
    const setsPromise = idbReq(tx.objectStore(SETS_STORE).getAll());
    const imagesPromise = idbReq(tx.objectStore(IMAGES_STORE).getAll());
    const [sets, images] = await Promise.all([setsPromise, imagesPromise]);
    return { rawSets: sets, rawImages: images };
  });

  const imgMap = new Map();
  rawImages.forEach((rec) => {
    imgMap.set(rec.key, rec);
  });

  rawSets.sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0)
  );

  return rawSets.map((meta) => ({
    id: meta.id,
    label: meta.label || '',
    qrPlacement: meta.qrPlacement || 'auto',
    createdAt: meta.createdAt || Date.now(),
    before: hydrateImageRecord(imgMap.get(imageKey(meta.id, 'before'))),
    after: hydrateImageRecord(imgMap.get(imageKey(meta.id, 'after'))),
    qr: hydrateImageRecord(imgMap.get(imageKey(meta.id, 'qr')))
  }));
}

export async function saveSetMetaToDb(set, order = 0) {
  await withDbRetry(async (db) => {
    const tx = db.transaction(SETS_STORE, 'readwrite');
    tx.objectStore(SETS_STORE).put(stripSetForMeta(set, order));
    await txDone(tx);
  });
}

export async function saveSetsOrderToDb(sets) {
  await withDbRetry(async (db) => {
    const tx = db.transaction(SETS_STORE, 'readwrite');
    const store = tx.objectStore(SETS_STORE);
    sets.forEach((set, idx) => {
      store.put(stripSetForMeta(set, idx));
    });
    await txDone(tx);
  });
}

export async function saveImageToDb(setId, field, imageObj) {
  const key = imageKey(setId, field);

  if (!imageObj) {
    await withDbRetry(async (db) => {
      const tx = db.transaction(IMAGES_STORE, 'readwrite');
      tx.objectStore(IMAGES_STORE).delete(key);
      await txDone(tx);
    });
    return;
  }

  // Convert File / temporary Blob to a durable ArrayBuffer-backed Blob BEFORE opening transaction
  // (avoids iOS Safari closing transactions while awaiting async reads or failing on File handles)
  const rawBlob =
    imageObj.blob ||
    (imageObj.dataUrl?.startsWith('data:') ? dataUrlToBlob(imageObj.dataUrl) : null);
  if (!rawBlob) throw new Error('Missing image binary data.');

  const durableBlob = await toDurableBlob(rawBlob, imageObj.type || rawBlob.type || 'image/jpeg');

  await withDbRetry(async (db) => {
    const tx = db.transaction(IMAGES_STORE, 'readwrite');
    tx.objectStore(IMAGES_STORE).put({
      key,
      blob: durableBlob,
      width: imageObj.width || 0,
      height: imageObj.height || 0,
      sizeBytes: durableBlob.size,
      name: imageObj.name || `${field}.jpg`,
      type: durableBlob.type || 'image/jpeg'
    });
    await txDone(tx);
  });
}

export async function duplicateSetInDb(newSet, sourceSet, order) {
  const preparedImages = [];
  for (const field of ['before', 'after', 'qr']) {
    const img = sourceSet[field];
    if (img?.blob) {
      const durableBlob = await toDurableBlob(img.blob, img.type || img.blob.type || 'image/jpeg');
      preparedImages.push({
        key: imageKey(newSet.id, field),
        blob: durableBlob,
        width: img.width || 0,
        height: img.height || 0,
        sizeBytes: durableBlob.size,
        name: img.name || `${field}.jpg`,
        type: durableBlob.type || 'image/jpeg'
      });
    }
  }

  await withDbRetry(async (db) => {
    const tx = db.transaction([SETS_STORE, IMAGES_STORE], 'readwrite');
    tx.objectStore(SETS_STORE).put(stripSetForMeta(newSet, order));
    const imagesStore = tx.objectStore(IMAGES_STORE);
    preparedImages.forEach((rec) => imagesStore.put(rec));
    await txDone(tx);
  });
}

export async function deleteSetFromDb(setId) {
  await withDbRetry(async (db) => {
    const tx = db.transaction([SETS_STORE, IMAGES_STORE], 'readwrite');
    tx.objectStore(SETS_STORE).delete(setId);
    const imgStore = tx.objectStore(IMAGES_STORE);
    ['before', 'after', 'qr'].forEach((field) => {
      imgStore.delete(imageKey(setId, field));
    });
    await txDone(tx);
  });
}

export async function clearActiveWorkspaceDb() {
  await withDbRetry(async (db) => {
    const tx = db.transaction([SETS_STORE, IMAGES_STORE], 'readwrite');
    tx.objectStore(SETS_STORE).clear();
    tx.objectStore(IMAGES_STORE).clear();
    await txDone(tx);
  });
}

export async function clearAllDbData() {
  await withDbRetry(async (db) => {
    const tx = db.transaction(
      [SETS_STORE, IMAGES_STORE, REPORTS_STORE, REPORT_IMAGES_STORE],
      'readwrite'
    );
    tx.objectStore(SETS_STORE).clear();
    tx.objectStore(IMAGES_STORE).clear();
    tx.objectStore(REPORTS_STORE).clear();
    tx.objectStore(REPORT_IMAGES_STORE).clear();
    await txDone(tx);
  });
  try {
    localStorage.removeItem(SETS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function reportImageKey(reportId, setId, field) {
  return `${reportId}:${setId}:${field}`;
}

function getReportKeyRange(reportId) {
  return IDBKeyRange.bound(`${reportId}:`, `${reportId}:\uffff`);
}

function isSetCompleteMeta(set) {
  return Boolean(set?.before && set?.after && set?.qr);
}

/**
 * Saves (or updates) a full snapshot of the given sets & settings into Saved Reports.
 * Returns the saved report summary object.
 */
export async function saveReportSnapshotToDb({ reportId, sets, settings }) {
  const now = Date.now();
  const id = reportId || `report_${now}_${Math.random().toString(36).slice(2, 7)}`;

  // Check if updating an existing report so we preserve createdAt
  let createdAt = now;
  try {
    const existing = await withDbRetry(async (db) => {
      const tx = db.transaction(REPORTS_STORE, 'readonly');
      return await idbReq(tx.objectStore(REPORTS_STORE).get(id));
    });
    if (existing?.createdAt) createdAt = existing.createdAt;
  } catch {
    // ignore lookup error
  }

  const preparedImages = [];
  let totalBytes = 0;
  let imageCount = 0;
  let thumbKey = null;

  const setMetas = sets.map((set, idx) => stripSetForMeta(set, idx));

  for (const set of sets) {
    for (const field of ['before', 'after', 'qr']) {
      const img = set[field];
      if (!img) continue;
      let durableBlob = null;
      if (img.blob) {
        durableBlob = await toDurableBlob(img.blob, img.type || img.blob.type || 'image/jpeg');
      } else if (img.dataUrl?.startsWith('data:')) {
        durableBlob = dataUrlToBlob(img.dataUrl);
      }
      if (!durableBlob) continue;

      const key = reportImageKey(id, set.id, field);
      if (!thumbKey) thumbKey = key;
      totalBytes += durableBlob.size;
      imageCount += 1;

      preparedImages.push({
        key,
        reportId: id,
        setId: set.id,
        field,
        blob: durableBlob,
        width: img.width || 0,
        height: img.height || 0,
        sizeBytes: durableBlob.size,
        name: img.name || `${field}.jpg`,
        type: durableBlob.type || 'image/jpeg'
      });
    }
  }

  const reportRecord = {
    id,
    reportTitle: (settings?.reportTitle || 'BEFORE & AFTER VIEW').trim() || 'BEFORE & AFTER VIEW',
    fileName:
      (settings?.fileName || 'before-after-installation-report').trim() ||
      'before-after-installation-report',
    showPageNumbers: Boolean(settings?.showPageNumbers),
    showSetBorders: settings?.showSetBorders !== false,
    setCount: sets.length,
    completeCount: sets.filter(isSetCompleteMeta).length,
    imageCount,
    totalBytes,
    thumbKey,
    createdAt,
    updatedAt: now,
    sets: setMetas
  };

  await withDbRetry(async (db) => {
    const tx = db.transaction([REPORTS_STORE, REPORT_IMAGES_STORE], 'readwrite');
    const reportsStore = tx.objectStore(REPORTS_STORE);
    const imgStore = tx.objectStore(REPORT_IMAGES_STORE);

    // Clear old image blobs for this report ID before writing updated set
    const oldKeys = await idbReq(imgStore.getAllKeys(getReportKeyRange(id)));
    oldKeys.forEach((k) => imgStore.delete(k));

    reportsStore.put(reportRecord);
    preparedImages.forEach((rec) => imgStore.put(rec));
    await txDone(tx);
  });

  return reportRecord;
}

/**
 * Lists all saved reports (newest updated first) with optional objectURL thumbnails.
 */
export async function listSavedReportsFromDb({ withThumbnails = false } = {}) {
  const reports = await withDbRetry(async (db) => {
    const tx = db.transaction(REPORTS_STORE, 'readonly');
    return await idbReq(tx.objectStore(REPORTS_STORE).getAll());
  });

  reports.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  if (!withThumbnails || reports.length === 0) {
    return reports;
  }

  const thumbMap = new Map();
  try {
    await withDbRetry(async (db) => {
      const tx = db.transaction(REPORT_IMAGES_STORE, 'readonly');
      const imgStore = tx.objectStore(REPORT_IMAGES_STORE);
      const promises = reports
        .filter((r) => Boolean(r.thumbKey))
        .map(async (r) => {
          const rec = await idbReq(imgStore.get(r.thumbKey));
          if (rec?.blob) {
            thumbMap.set(r.id, URL.createObjectURL(rec.blob));
          }
        });
      await Promise.all(promises);
    });
  } catch {
    // non-fatal if a thumbnail fails
  }

  return reports.map((r) => ({
    ...r,
    thumbUrl: thumbMap.get(r.id) || null
  }));
}

/**
 * Reads a saved report and its hydrated sets WITHOUT modifying the active workspace.
 * Useful for downloading a saved PDF directly from the library.
 */
export async function loadSavedReportFullForPdfDb(reportId) {
  const { report, rawImages } = await withDbRetry(async (db) => {
    const tx = db.transaction([REPORTS_STORE, REPORT_IMAGES_STORE], 'readonly');
    const [rep, imgs] = await Promise.all([
      idbReq(tx.objectStore(REPORTS_STORE).get(reportId)),
      idbReq(tx.objectStore(REPORT_IMAGES_STORE).getAll(getReportKeyRange(reportId)))
    ]);
    return { report: rep, rawImages: imgs };
  });

  if (!report) {
    throw new Error('Saved report not found.');
  }

  const imgMap = new Map();
  rawImages.forEach((rec) => {
    imgMap.set(`${rec.setId}:${rec.field}`, rec);
  });

  const sortedMetas = (report.sets || [])
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));

  const hydratedSets = sortedMetas.map((meta) => ({
    id: meta.id,
    label: meta.label || '',
    qrPlacement: meta.qrPlacement || 'auto',
    createdAt: meta.createdAt || Date.now(),
    before: hydrateImageRecord(imgMap.get(`${meta.id}:before`)),
    after: hydrateImageRecord(imgMap.get(`${meta.id}:after`)),
    qr: hydrateImageRecord(imgMap.get(`${meta.id}:qr`))
  }));

  return { report, sets: hydratedSets };
}

/**
 * Copies a saved report into the active workspace (`sets` + `images`) for editing.
 */
export async function loadSavedReportIntoWorkspaceDb(reportId) {
  const { report, rawImages } = await withDbRetry(async (db) => {
    const tx = db.transaction([REPORTS_STORE, REPORT_IMAGES_STORE], 'readonly');
    const [rep, imgs] = await Promise.all([
      idbReq(tx.objectStore(REPORTS_STORE).get(reportId)),
      idbReq(tx.objectStore(REPORT_IMAGES_STORE).getAll(getReportKeyRange(reportId)))
    ]);
    return { report: rep, rawImages: imgs };
  });

  if (!report) {
    throw new Error('Saved report not found.');
  }

  const preparedWorkspaceImgs = [];
  const imgMap = new Map();

  for (const rec of rawImages) {
    if (!rec?.blob) continue;
    const durableBlob = await toDurableBlob(rec.blob, rec.type || rec.blob.type || 'image/jpeg');
    const wsKey = imageKey(rec.setId, rec.field);
    const wsRec = {
      key: wsKey,
      blob: durableBlob,
      width: rec.width || 0,
      height: rec.height || 0,
      sizeBytes: durableBlob.size,
      name: rec.name || `${rec.field}.jpg`,
      type: durableBlob.type || 'image/jpeg'
    };
    preparedWorkspaceImgs.push(wsRec);
    imgMap.set(wsKey, wsRec);
  }

  const sortedMetas = (report.sets || [])
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));

  await withDbRetry(async (db) => {
    const tx = db.transaction([SETS_STORE, IMAGES_STORE], 'readwrite');
    const setsStore = tx.objectStore(SETS_STORE);
    const imagesStore = tx.objectStore(IMAGES_STORE);
    setsStore.clear();
    imagesStore.clear();
    sortedMetas.forEach((meta, idx) => setsStore.put(stripSetForMeta(meta, idx)));
    preparedWorkspaceImgs.forEach((rec) => imagesStore.put(rec));
    await txDone(tx);
  });

  const hydratedSets = sortedMetas.map((meta) => ({
    id: meta.id,
    label: meta.label || '',
    qrPlacement: meta.qrPlacement || 'auto',
    createdAt: meta.createdAt || Date.now(),
    before: hydrateImageRecord(imgMap.get(imageKey(meta.id, 'before'))),
    after: hydrateImageRecord(imgMap.get(imageKey(meta.id, 'after'))),
    qr: hydrateImageRecord(imgMap.get(imageKey(meta.id, 'qr')))
  }));

  return { report, sets: hydratedSets };
}

export async function deleteSavedReportFromDb(reportId) {
  await withDbRetry(async (db) => {
    const tx = db.transaction([REPORTS_STORE, REPORT_IMAGES_STORE], 'readwrite');
    tx.objectStore(REPORTS_STORE).delete(reportId);
    const imgStore = tx.objectStore(REPORT_IMAGES_STORE);
    const oldKeys = await idbReq(imgStore.getAllKeys(getReportKeyRange(reportId)));
    oldKeys.forEach((k) => imgStore.delete(k));
    await txDone(tx);
  });
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persisted && navigator.storage?.persist) {
      const already = await navigator.storage.persisted();
      if (already) return true;
      return await navigator.storage.persist();
    }
    return false;
  } catch {
    return false;
  }
}

export async function getRealStorageEstimate() {
  let appBytes = 0;
  try {
    const { activeImages, savedImages } = await withDbRetry(async (db) => {
      const tx = db.transaction([IMAGES_STORE, REPORT_IMAGES_STORE], 'readonly');
      const [active, saved] = await Promise.all([
        idbReq(tx.objectStore(IMAGES_STORE).getAll()),
        idbReq(tx.objectStore(REPORT_IMAGES_STORE).getAll())
      ]);
      return { activeImages: active, savedImages: saved };
    });
    activeImages.forEach((rec) => {
      appBytes += rec?.sizeBytes || rec?.blob?.size || 0;
    });
    savedImages.forEach((rec) => {
      appBytes += rec?.sizeBytes || rec?.blob?.size || 0;
    });
  } catch {
    // ignore
  }

  let usedBytes = appBytes;
  let quotaBytes = 0;
  let persisted = false;

  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      usedBytes = Math.max(appBytes, est.usage || 0);
      quotaBytes = est.quota || 0;
    }
    if (navigator.storage?.persisted) {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    // ignore
  }

  const safeQuota = quotaBytes > 0 ? quotaBytes : 1024 * 1024 * 1024;
  const percent =
    safeQuota > 0 ? Math.min(100, Math.round((usedBytes / safeQuota) * 1000) / 10) : 0;

  return {
    appBytes,
    usedBytes,
    quotaBytes: safeQuota,
    hasExactQuota: quotaBytes > 0,
    percent,
    persisted,
    engine: 'IndexedDB'
  };
}

export async function exportSetsToBackupJson(sets, settings) {
  const serializedSets = [];
  for (const set of sets) {
    const copy = {
      id: set.id,
      label: set.label || '',
      qrPlacement: set.qrPlacement || 'auto',
      createdAt: set.createdAt || Date.now(),
      before: null,
      after: null,
      qr: null
    };
    for (const field of ['before', 'after', 'qr']) {
      const img = set[field];
      if (img?.blob) {
        const dataUrl = await blobToDataUrl(img.blob);
        copy[field] = {
          dataUrl,
          width: img.width,
          height: img.height,
          sizeBytes: img.blob.size,
          name: img.name
        };
      } else if (img?.dataUrl?.startsWith('data:')) {
        copy[field] = img;
      }
    }
    serializedSets.push(copy);
  }

  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    settings,
    sets: serializedSets
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `before-after-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function saveImportedSetsToDb(importedSets, mode = 'replace', existingCount = 0) {
  if (mode === 'replace') {
    await clearActiveWorkspaceDb();
  }

  const startOrder = mode === 'append' ? existingCount : 0;
  const records = [];
  const hydrated = [];

  for (let idx = 0; idx < importedSets.length; idx += 1) {
    const set = importedSets[idx];
    const id = `set_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 8)}`;
    const meta = stripSetForMeta({ ...set, id }, startOrder + idx);
    const out = { ...meta, before: null, after: null, qr: null };
    const imgs = [];

    for (const field of ['before', 'after', 'qr']) {
      const img = set[field];
      if (!img) continue;
      let durableBlob = null;
      if (img.blob) {
        durableBlob = await toDurableBlob(img.blob, img.type || img.blob.type || 'image/jpeg');
      } else if (img.dataUrl?.startsWith('data:')) {
        durableBlob = dataUrlToBlob(img.dataUrl);
      }
      if (!durableBlob) continue;

      const rec = {
        key: imageKey(id, field),
        blob: durableBlob,
        width: img.width || 0,
        height: img.height || 0,
        sizeBytes: durableBlob.size,
        name: img.name || `${field}.jpg`,
        type: durableBlob.type || 'image/jpeg'
      };
      imgs.push(rec);
      out[field] = hydrateImageRecord(rec);
    }

    records.push({ meta, imgs });
    hydrated.push(out);
  }

  await withDbRetry(async (db) => {
    const tx = db.transaction([SETS_STORE, IMAGES_STORE], 'readwrite');
    const setsStore = tx.objectStore(SETS_STORE);
    const imagesStore = tx.objectStore(IMAGES_STORE);
    records.forEach(({ meta, imgs }) => {
      setsStore.put(meta);
      imgs.forEach((rec) => imagesStore.put(rec));
    });
    await txDone(tx);
  });

  return hydrated;
}

export async function replaceAllSetsInDb(importedSets) {
  await clearActiveWorkspaceDb();

  const records = [];
  const hydrated = [];

  importedSets.forEach((set, idx) => {
    const id = set.id || `set_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const meta = stripSetForMeta({ ...set, id }, idx);
    const out = { ...meta, before: null, after: null, qr: null };
    const imgs = [];

    ['before', 'after', 'qr'].forEach((field) => {
      const img = set[field];
      if (img?.dataUrl?.startsWith('data:')) {
        const blob = dataUrlToBlob(img.dataUrl);
        const rec = {
          key: imageKey(id, field),
          blob,
          width: img.width || 0,
          height: img.height || 0,
          sizeBytes: blob.size,
          name: img.name || `${field}.jpg`,
          type: blob.type
        };
        imgs.push(rec);
        out[field] = hydrateImageRecord(rec);
      }
    });

    records.push({ meta, imgs });
    hydrated.push(out);
  });

  await withDbRetry(async (db) => {
    const tx = db.transaction([SETS_STORE, IMAGES_STORE], 'readwrite');
    const setsStore = tx.objectStore(SETS_STORE);
    const imagesStore = tx.objectStore(IMAGES_STORE);
    records.forEach(({ meta, imgs }) => {
      setsStore.put(meta);
      imgs.forEach((rec) => imagesStore.put(rec));
    });
    await txDone(tx);
  });

  return hydrated;
}
