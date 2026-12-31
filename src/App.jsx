import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Eye,
  Download,
  Settings,
  LayoutGrid,
  FileSpreadsheet,
  HardDrive,
  AlertTriangle,
  X,
  CheckCircle2,
  Camera,
  Loader2,
  FileUp,
  FilePlus2,
  FolderOpen
} from 'lucide-react';
import SetCard from './components/SetCard.jsx';
import PdfPagePreview from './components/PdfPagePreview.jsx';
import PdfPreviewModal from './components/PdfPreviewModal.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import QrCropModal from './components/QrCropModal.jsx';
import ImportPdfModal from './components/ImportPdfModal.jsx';
import NewPdfModal from './components/NewPdfModal.jsx';
import SavedReportsModal from './components/SavedReportsModal.jsx';
import {
  createEmptySet,
  loadSettings,
  saveSettings,
  loadActiveReportId,
  saveActiveReportId,
  formatBytes
} from './utils/storage.js';
import {
  loadAllSetsFromDb,
  saveSetMetaToDb,
  saveSetsOrderToDb,
  saveImageToDb,
  duplicateSetInDb,
  deleteSetFromDb,
  clearActiveWorkspaceDb,
  clearAllDbData,
  getRealStorageEstimate,
  requestPersistentStorage,
  exportSetsToBackupJson,
  replaceAllSetsInDb,
  saveImportedSetsToDb,
  listSavedReportsFromDb,
  saveReportSnapshotToDb,
  loadSavedReportIntoWorkspaceDb,
  loadSavedReportFullForPdfDb,
  deleteSavedReportFromDb
} from './utils/dbStorage.js';
import {
  processImageFile,
  rotateStoredImage,
  loadImageForCropping
} from './utils/imageProcessor.js';
import { downloadPdf } from './utils/pdfGenerator.js';
import { importBeforeAfterPdf } from './utils/pdfImporter.js';
import { SETS_PER_PAGE } from './utils/pdfLayout.js';

function isSetComplete(set) {
  return Boolean(set?.before?.dataUrl && set?.after?.dataUrl && set?.qr?.dataUrl);
}

function revokeIfObjectUrl(imageObj) {
  if (imageObj?.isObjectUrl && imageObj?.dataUrl?.startsWith('blob:')) {
    URL.revokeObjectURL(imageObj.dataUrl);
  }
}

export default function App() {
  const [sets, setSets] = useState([]);
  const [loadingDb, setLoadingDb] = useState(true);
  const [settings, setSettings] = useState(() => loadSettings());
  const [activeTab, setActiveTab] = useState('edit'); // 'edit' | 'sheet'
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'complete' | 'incomplete'
  const [busySlot, setBusySlot] = useState(null); // `${setId}:${field}`
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newPdfOpen, setNewPdfOpen] = useState(false);
  const [savedReportsOpen, setSavedReportsOpen] = useState(false);
  const [savedReports, setSavedReports] = useState([]);
  const [savedReportsCount, setSavedReportsCount] = useState(0);
  const [loadingSavedReports, setLoadingSavedReports] = useState(false);
  const [savingCurrentReport, setSavingCurrentReport] = useState(false);
  const [busyReportId, setBusyReportId] = useState(null);
  const [activeReportId, setActiveReportId] = useState(() => loadActiveReportId());
  const [importingPdf, setImportingPdf] = useState(false);
  const [applyingPdfImport, setApplyingPdfImport] = useState(false);
  const [pendingPdfImport, setPendingPdfImport] = useState(null); // { fileName, sets, meta }
  const [cropState, setCropState] = useState(null); // { setId, field, image, isTemp }
  const [lightboxImage, setLightboxImage] = useState(null); // { dataUrl, label }
  const [toast, setToast] = useState(null);
  const [storageUsage, setStorageUsage] = useState({
    appBytes: 0,
    usedBytes: 0,
    quotaBytes: 1024 * 1024 * 1024,
    hasExactQuota: false,
    percent: 0,
    persisted: false,
    engine: 'IndexedDB'
  });
  const [storageError, setStorageError] = useState(null);

  const toastTimerRef = useRef(null);
  const importPdfInputRef = useRef(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3400);
  }, []);

  const refreshStorageUsage = useCallback(async () => {
    const est = await getRealStorageEstimate();
    setStorageUsage(est);
  }, []);

  const revokeReportThumbnails = useCallback((list) => {
    (list || []).forEach((r) => {
      if (r?.thumbUrl?.startsWith('blob:')) URL.revokeObjectURL(r.thumbUrl);
    });
  }, []);

  const refreshSavedReports = useCallback(
    async ({ withThumbnails = false } = {}) => {
      try {
        const list = await listSavedReportsFromDb({ withThumbnails });
        setSavedReportsCount(list.length);
        if (withThumbnails) {
          setSavedReports((prev) => {
            revokeReportThumbnails(prev);
            return list;
          });
        } else {
          setSavedReports((prev) => {
            // Keep count accurate even when modal isn't open
            return prev.length === list.length ? prev : list;
          });
        }
        return list;
      } catch {
        return [];
      }
    },
    [revokeReportThumbnails]
  );

  // Persist active saved-report link across reloads
  useEffect(() => {
    saveActiveReportId(activeReportId);
  }, [activeReportId]);

  // Load sets from IndexedDB (auto-migrating any old localStorage data)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadAllSetsFromDb();
        if (cancelled) return;
        if (loaded.length > 0) {
          setSets(loaded);
        } else {
          const initial = createEmptySet();
          await saveSetMetaToDb(initial, 0);
          setSets([initial]);
        }
        // Request persistent storage AFTER database opens (prevents iOS Safari race)
        await requestPersistentStorage();
        await Promise.all([refreshStorageUsage(), refreshSavedReports()]);
      } catch (err) {
        console.error('Database initialization failed:', err);
        if (!cancelled) {
          setStorageError(
            'Could not open high-capacity IndexedDB storage in this browser context. Try disabling private/incognito restrictions.'
          );
          setSets([createEmptySet()]);
        }
      } finally {
        if (!cancelled) setLoadingDb(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshStorageUsage]);

  // Persist small settings object in localStorage
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  const completeCount = useMemo(() => sets.filter(isSetComplete).length, [sets]);
  const totalPages = Math.max(1, Math.ceil(sets.length / SETS_PER_PAGE));
  const existingImageCount = useMemo(
    () =>
      sets.reduce(
        (sum, s) =>
          sum +
          (s.before?.dataUrl ? 1 : 0) +
          (s.after?.dataUrl ? 1 : 0) +
          (s.qr?.dataUrl ? 1 : 0),
        0
      ),
    [sets]
  );
  const hasExistingContent = useMemo(
    () =>
      sets.length > 1 ||
      existingImageCount > 0 ||
      sets.some((s) => Boolean(s.label?.trim())),
    [sets, existingImageCount]
  );

  const filteredSets = useMemo(() => {
    return sets
      .map((s, idx) => ({ set: s, originalIndex: idx }))
      .filter(({ set }) => {
        if (filterMode === 'complete') return isSetComplete(set);
        if (filterMode === 'incomplete') return !isSetComplete(set);
        return true;
      });
  }, [sets, filterMode]);

  const handleAddSet = async () => {
    const next = createEmptySet();
    try {
      await saveSetMetaToDb(next, sets.length);
      setSets((prev) => [...prev, next]);
      setFilterMode('all');
      setActiveTab('edit');
      showToast(`Added Set #${sets.length + 1}`);
      setTimeout(() => {
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
      }, 60);
    } catch (err) {
      showToast(err?.message || 'Could not add set.', 'error');
    }
  };

  const handleUploadField = async (setId, field, file) => {
    const slotKey = `${setId}:${field}`;
    setBusySlot(slotKey);
    try {
      // Open exact rectangle cropper automatically for QR / equipment barcode plates
      if (field === 'qr') {
        const workingImg = await loadImageForCropping(file);
        setCropState({ setId, field: 'qr', image: workingImg, isTemp: true });
        return;
      }

      const processed = await processImageFile(file, 'photo', settings.qualityPreset);
      await saveImageToDb(setId, field, processed);

      setStorageError(null);
      setSets((prev) =>
        prev.map((item) => {
          if (item.id !== setId) return item;
          revokeIfObjectUrl(item[field]);
          return { ...item, [field]: processed };
        })
      );
      await refreshStorageUsage();
    } catch (err) {
      const msg =
        err?.name === 'QuotaExceededError'
          ? 'Device storage is full. Switch photo quality to High/Balanced in Settings or free up device space.'
          : err?.message || 'Could not save photo.';
      setStorageError(msg);
      showToast(msg, 'error');
    } finally {
      setBusySlot(null);
    }
  };

  const handleOpenCropField = (setId, field) => {
    const target = sets.find((s) => s.id === setId);
    if (!target?.[field]?.dataUrl) return;
    setCropState({ setId, field, image: target[field], isTemp: false });
  };

  const handleCancelCrop = () => {
    if (cropState?.isTemp) {
      revokeIfObjectUrl(cropState.image);
    }
    setCropState(null);
  };

  const handleApplyCroppedImage = async (croppedImage) => {
    if (!cropState) return;
    const { setId, field, isTemp, image: oldTemp } = cropState;
    try {
      await saveImageToDb(setId, field, croppedImage);
      setStorageError(null);
      setSets((prev) =>
        prev.map((item) => {
          if (item.id !== setId) return item;
          revokeIfObjectUrl(item[field]);
          return { ...item, [field]: croppedImage };
        })
      );
      if (isTemp) revokeIfObjectUrl(oldTemp);
      setCropState(null);
      await refreshStorageUsage();
      showToast('QR code cropped & saved');
    } catch (err) {
      revokeIfObjectUrl(croppedImage);
      showToast(err?.message || 'Could not save cropped QR image.', 'error');
    }
  };

  const handleRotateField = async (setId, field) => {
    const target = sets.find((s) => s.id === setId);
    if (!target?.[field]) return;
    const slotKey = `${setId}:${field}`;
    setBusySlot(slotKey);
    try {
      const rotated = await rotateStoredImage(target[field]);
      await saveImageToDb(setId, field, rotated);
      setSets((prev) =>
        prev.map((item) => {
          if (item.id !== setId) return item;
          revokeIfObjectUrl(item[field]);
          return { ...item, [field]: rotated };
        })
      );
      await refreshStorageUsage();
    } catch {
      showToast('Failed to rotate image.', 'error');
    } finally {
      setBusySlot(null);
    }
  };

  const handleClearField = async (setId, field) => {
    try {
      await saveImageToDb(setId, field, null);
      setSets((prev) =>
        prev.map((item) => {
          if (item.id !== setId) return item;
          revokeIfObjectUrl(item[field]);
          return { ...item, [field]: null };
        })
      );
      await refreshStorageUsage();
    } catch {
      showToast('Could not remove image.', 'error');
    }
  };

  const handleUpdateMeta = async (setId, patch) => {
    const idx = sets.findIndex((s) => s.id === setId);
    if (idx < 0) return;
    const updated = { ...sets[idx], ...patch };
    setSets((prev) => prev.map((item) => (item.id === setId ? updated : item)));
    try {
      await saveSetMetaToDb(updated, idx);
    } catch {
      // ignore transient error
    }
  };

  const handleMoveSet = async (setId, direction) => {
    const idx = sets.findIndex((s) => s.id === setId);
    const nextIdx = idx + direction;
    if (idx < 0 || nextIdx < 0 || nextIdx >= sets.length) return;
    const copy = [...sets];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    setSets(copy);
    try {
      await saveSetsOrderToDb(copy);
    } catch {
      showToast('Could not update set order.', 'error');
    }
  };

  const handleDuplicateSet = async (setId) => {
    const source = sets.find((s) => s.id === setId);
    if (!source) return;
    const clone = {
      id: `set_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      label: source.label ? `${source.label} (copy)` : '',
      qrPlacement: source.qrPlacement || 'auto',
      createdAt: Date.now(),
      before: source.before?.blob
        ? { ...source.before, dataUrl: URL.createObjectURL(source.before.blob) }
        : null,
      after: source.after?.blob
        ? { ...source.after, dataUrl: URL.createObjectURL(source.after.blob) }
        : null,
      qr: source.qr?.blob
        ? { ...source.qr, dataUrl: URL.createObjectURL(source.qr.blob) }
        : null
    };
    try {
      await duplicateSetInDb(clone, source, sets.length);
      setSets((prev) => [...prev, clone]);
      await refreshStorageUsage();
      showToast('Set duplicated');
    } catch (err) {
      showToast(err?.message || 'Could not duplicate set.', 'error');
    }
  };

  const handleDeleteSet = async (setId) => {
    const target = sets.find((s) => s.id === setId);
    if (sets.length === 1) {
      const confirmed = window.confirm('Clear this last set?');
      if (!confirmed) return;
      try {
        await deleteSetFromDb(setId);
        if (target) ['before', 'after', 'qr'].forEach((f) => revokeIfObjectUrl(target[f]));
        const fresh = createEmptySet();
        await saveSetMetaToDb(fresh, 0);
        setSets([fresh]);
        await refreshStorageUsage();
        showToast('Set cleared');
      } catch {
        showToast('Could not clear set.', 'error');
      }
      return;
    }

    const idx = sets.findIndex((s) => s.id === setId);
    const confirmed = window.confirm(`Delete Set #${idx + 1}?`);
    if (!confirmed) return;
    try {
      await deleteSetFromDb(setId);
      if (target) ['before', 'after', 'qr'].forEach((f) => revokeIfObjectUrl(target[f]));
      const next = sets.filter((item) => item.id !== setId);
      await saveSetsOrderToDb(next);
      setSets(next);
      await refreshStorageUsage();
      showToast(`Deleted Set #${idx + 1}`);
    } catch {
      showToast('Could not delete set.', 'error');
    }
  };

  const isEditingSavedReport = useMemo(
    () => Boolean(activeReportId && savedReports.some((r) => r.id === activeReportId)),
    [activeReportId, savedReports]
  );

  const handleDownloadPdf = async () => {
    const hasAnyImage = sets.some((s) => s.before?.dataUrl || s.after?.dataUrl || s.qr?.dataUrl);
    if (!hasAnyImage) {
      showToast('Upload at least one photo before downloading the PDF.', 'error');
      return false;
    }
    setDownloadingPdf(true);
    try {
      const { fileName } = await downloadPdf(sets, settings);
      showToast(`Downloaded ${fileName}`);
      return true;
    } catch (err) {
      console.error(err);
      showToast('Failed to generate PDF. Please try again.', 'error');
      return false;
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleOpenPreview = () => {
    setPreviewOpen(true);
  };

  const applyImportedPdf = async (payload, mode, applySettings = true) => {
    setApplyingPdfImport(true);
    try {
      const saved = await saveImportedSetsToDb(payload.sets, mode, sets.length);
      // Clean up temporary preview URLs from the parser output
      payload.sets.forEach((s) => ['before', 'after', 'qr'].forEach((f) => revokeIfObjectUrl(s[f])));

      if (mode === 'replace') {
        sets.forEach((s) => ['before', 'after', 'qr'].forEach((f) => revokeIfObjectUrl(s[f])));
        setSets(saved);
        setActiveReportId(null);
      } else {
        setSets((prev) => [...prev, ...saved]);
      }

      if (applySettings && payload.meta) {
        setSettings((prev) => ({
          ...prev,
          reportTitle: payload.meta.reportTitle || prev.reportTitle,
          fileName: payload.meta.fileName || prev.fileName,
          showPageNumbers:
            typeof payload.meta.showPageNumbers === 'boolean'
              ? payload.meta.showPageNumbers
              : prev.showPageNumbers,
          showSetBorders:
            typeof payload.meta.showSetBorders === 'boolean'
              ? payload.meta.showSetBorders
              : prev.showSetBorders
        }));
      }

      setPendingPdfImport(null);
      setStorageError(null);
      setActiveTab('edit');
      setFilterMode('all');
      await refreshStorageUsage();
      showToast(
        mode === 'append'
          ? `Appended ${saved.length} ${saved.length === 1 ? 'set' : 'sets'} (${payload.meta.imageCount} images) from PDF`
          : `Loaded ${saved.length} ${saved.length === 1 ? 'set' : 'sets'} (${payload.meta.imageCount} images) from PDF`
      );
    } catch (err) {
      showToast(err?.message || 'Could not save imported PDF sets.', 'error');
    } finally {
      setApplyingPdfImport(false);
    }
  };

  const handleImportPdfFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportingPdf(true);
    try {
      const parsed = await importBeforeAfterPdf(file);
      const payload = {
        fileName: file.name,
        sets: parsed.sets,
        meta: parsed.meta
      };

      if (hasExistingContent) {
        setPendingPdfImport(payload);
      } else {
        await applyImportedPdf(payload, 'replace', true);
      }
    } catch (err) {
      console.error('PDF import failed:', err);
      showToast(err?.message || 'Could not read this PDF file.', 'error');
    } finally {
      setImportingPdf(false);
    }
  };

  const handleCancelPdfImport = () => {
    if (pendingPdfImport?.sets) {
      pendingPdfImport.sets.forEach((s) =>
        ['before', 'after', 'qr'].forEach((f) => revokeIfObjectUrl(s[f]))
      );
    }
    setPendingPdfImport(null);
  };

  const handleOpenSavedReports = async () => {
    setSavedReportsOpen(true);
    setLoadingSavedReports(true);
    try {
      await refreshSavedReports({ withThumbnails: true });
    } finally {
      setLoadingSavedReports(false);
    }
  };

  const handleCloseSavedReports = () => {
    setSavedReportsOpen(false);
    setSavedReports((prev) => {
      revokeReportThumbnails(prev);
      return prev.map((r) => ({ ...r, thumbUrl: null }));
    });
  };

  const handleSaveCurrentReport = async (asNewCopy = false) => {
    if (existingImageCount === 0) {
      showToast('Add at least one photo before saving this report.', 'error');
      return;
    }
    setSavingCurrentReport(true);
    try {
      const targetId = !asNewCopy && isEditingSavedReport ? activeReportId : undefined;
      const savedRep = await saveReportSnapshotToDb({
        reportId: targetId,
        sets,
        settings
      });
      setActiveReportId(savedRep.id);
      await Promise.all([
        refreshSavedReports({ withThumbnails: savedReportsOpen }),
        refreshStorageUsage()
      ]);
      showToast(
        targetId
          ? `Updated saved report "${savedRep.reportTitle}"`
          : `Saved "${savedRep.reportTitle}" to Saved PDFs`
      );
    } catch (err) {
      showToast(err?.message || 'Could not save report.', 'error');
    } finally {
      setSavingCurrentReport(false);
    }
  };

  const handleSwitchToSavedReport = async (reportId) => {
    if (reportId === activeReportId) return;
    setBusyReportId(reportId);
    try {
      let autoSavedPrevious = false;
      if (existingImageCount > 0) {
        const prevId = isEditingSavedReport ? activeReportId : undefined;
        await saveReportSnapshotToDb({
          reportId: prevId,
          sets,
          settings
        });
        autoSavedPrevious = true;
      }

      const { report, sets: loadedSets } = await loadSavedReportIntoWorkspaceDb(reportId);
      sets.forEach((s) => ['before', 'after', 'qr'].forEach((f) => revokeIfObjectUrl(s[f])));

      if (loadedSets.length > 0) {
        setSets(loadedSets);
      } else {
        const fresh = createEmptySet();
        await saveSetMetaToDb(fresh, 0);
        setSets([fresh]);
      }

      setSettings((prev) => ({
        ...prev,
        reportTitle: report.reportTitle || prev.reportTitle,
        fileName: report.fileName || prev.fileName,
        showPageNumbers: Boolean(report.showPageNumbers),
        showSetBorders: report.showSetBorders !== false
      }));
      setActiveReportId(report.id);
      setActiveTab('edit');
      setFilterMode('all');
      handleCloseSavedReports();
      await Promise.all([refreshSavedReports(), refreshStorageUsage()]);
      showToast(
        autoSavedPrevious
          ? `Previous report saved & opened "${report.reportTitle}"`
          : `Opened "${report.reportTitle}" for editing`
      );
    } catch (err) {
      showToast(err?.message || 'Could not open saved report.', 'error');
    } finally {
      setBusyReportId(null);
    }
  };

  const handleDownloadSavedReport = async (reportId) => {
    setBusyReportId(reportId);
    try {
      const { report, sets: loadedSets } = await loadSavedReportFullForPdfDb(reportId);
      try {
        const { fileName } = await downloadPdf(loadedSets, {
          reportTitle: report.reportTitle,
          fileName: report.fileName,
          showPageNumbers: report.showPageNumbers,
          showSetBorders: report.showSetBorders
        });
        showToast(`Downloaded ${fileName}`);
      } finally {
        loadedSets.forEach((s) => ['before', 'after', 'qr'].forEach((f) => revokeIfObjectUrl(s[f])));
      }
    } catch (err) {
      showToast(err?.message || 'Could not download saved PDF.', 'error');
    } finally {
      setBusyReportId(null);
    }
  };

  const handleDeleteSavedReport = async (reportId) => {
    const target = savedReports.find((r) => r.id === reportId);
    const confirmed = window.confirm(
      `Delete saved report "${target?.reportTitle || 'this report'}"? This cannot be undone.`
    );
    if (!confirmed) return;
    setBusyReportId(reportId);
    try {
      await deleteSavedReportFromDb(reportId);
      if (activeReportId === reportId) {
        setActiveReportId(null);
      }
      await Promise.all([refreshSavedReports({ withThumbnails: true }), refreshStorageUsage()]);
      showToast('Saved report deleted');
    } catch (err) {
      showToast(err?.message || 'Could not delete saved report.', 'error');
    } finally {
      setBusyReportId(null);
    }
  };

  const handleStartNewPdf = async ({ reportTitle, fileName, saveCurrent }) => {
    try {
      let savedPrevTitle = null;
      if (saveCurrent && existingImageCount > 0) {
        const targetId = isEditingSavedReport ? activeReportId : undefined;
        const savedRep = await saveReportSnapshotToDb({
          reportId: targetId,
          sets,
          settings
        });
        savedPrevTitle = savedRep.reportTitle;
      }

      sets.forEach((s) => ['before', 'after', 'qr'].forEach((f) => revokeIfObjectUrl(s[f])));
      await clearActiveWorkspaceDb();
      const fresh = createEmptySet();
      await saveSetMetaToDb(fresh, 0);
      setSets([fresh]);
      setActiveReportId(null);
      setSettings((prev) => ({
        ...prev,
        reportTitle,
        fileName
      }));
      setStorageError(null);
      setFilterMode('all');
      setActiveTab('edit');
      await Promise.all([refreshSavedReports(), refreshStorageUsage()]);
      setNewPdfOpen(false);
      showToast(
        savedPrevTitle
          ? `Saved "${savedPrevTitle}" & started new PDF`
          : 'Started a new PDF report'
      );
    } catch (err) {
      showToast(err?.message || 'Could not start a new PDF.', 'error');
    }
  };

  const handleRequestPersist = async () => {
    const granted = await requestPersistentStorage();
    await refreshStorageUsage();
    showToast(
      granted
        ? 'Persistent storage enabled!'
        : 'Browser kept standard high-capacity IndexedDB storage.'
    );
  };

  const handleExportBackup = async () => {
    try {
      showToast('Preparing backup file…');
      await exportSetsToBackupJson(sets, settings);
      showToast('Backup JSON exported');
    } catch (err) {
      showToast(err?.message || 'Failed to export backup.', 'error');
    }
  };

  const handleImportBackup = async (file) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed?.sets)) {
        throw new Error('Invalid backup file format.');
      }
      sets.forEach((s) => ['before', 'after', 'qr'].forEach((f) => revokeIfObjectUrl(s[f])));
      const imported = await replaceAllSetsInDb(
        parsed.sets.length > 0 ? parsed.sets : [createEmptySet()]
      );
      setSets(imported);
      if (parsed.settings) {
        setSettings((prev) => ({ ...prev, ...parsed.settings }));
      }
      await refreshStorageUsage();
      setSettingsOpen(false);
      showToast(`Imported ${imported.length} sets from backup`);
    } catch (err) {
      showToast(err?.message || 'Could not import backup file.', 'error');
    }
  };

  const handleClearAll = async () => {
    const confirmed = window.confirm(
      'This will permanently remove all active sets, saved PDF reports, and photos from this device. Continue?'
    );
    if (!confirmed) return;
    try {
      sets.forEach((s) => ['before', 'after', 'qr'].forEach((f) => revokeIfObjectUrl(s[f])));
      revokeReportThumbnails(savedReports);
      await clearAllDbData();
      const fresh = createEmptySet();
      await saveSetMetaToDb(fresh, 0);
      setSets([fresh]);
      setSavedReports([]);
      setSavedReportsCount(0);
      setActiveReportId(null);
      setStorageError(null);
      await refreshStorageUsage();
      setSettingsOpen(false);
      showToast('All local data cleared');
    } catch {
      showToast('Could not clear data.', 'error');
    }
  };

  const handleJumpToSetFromSheet = (setId) => {
    setActiveTab('edit');
    setFilterMode('all');
    setTimeout(() => {
      const el = document.getElementById(`card-${setId}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header__inner">
          <div className="brand">
            <div className="brand__badge" aria-hidden="true">
              <Camera size={18} />
            </div>
            <div className="brand__text">
              <h1>Before &amp; After</h1>
              <span>Installation PDF Recorder</span>
            </div>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className={`storage-chip ${storageUsage.percent >= 85 ? 'is-danger' : storageUsage.percent >= 65 ? 'is-warn' : ''}`}
              onClick={() => setSettingsOpen(true)}
              title="High-capacity IndexedDB storage usage & settings"
            >
              <HardDrive size={14} />
              <span>
                {formatBytes(storageUsage.appBytes)}
                {storageUsage.hasExactQuota ? ` / ${formatBytes(storageUsage.quotaBytes)}` : ''}
              </span>
            </button>

            <button
              type="button"
              className="btn btn--secondary hide-mobile"
              onClick={handleOpenPreview}
            >
              <Eye size={16} />
              <span>View PDF</span>
            </button>

            <button
              type="button"
              className="btn btn--primary hide-mobile"
              disabled={downloadingPdf}
              onClick={handleDownloadPdf}
            >
              {downloadingPdf ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
              <span>{downloadingPdf ? 'Building…' : 'Download PDF'}</span>
            </button>

            <button
              type="button"
              className="icon-btn header-settings-btn"
              onClick={() => setSettingsOpen(true)}
              title="Report & storage settings"
              aria-label="Open report and storage settings"
            >
              <Settings size={19} />
            </button>
          </div>
        </div>
      </header>

      <main className="app-main">
        {storageError && (
          <div className="alert-banner" role="alert">
            <AlertTriangle size={18} />
            <span>{storageError}</span>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setStorageError(null)}
              aria-label="Dismiss warning"
            >
              <X size={16} />
            </button>
          </div>
        )}

        <section className="toolbar">
          <div className="stats-row">
            <div className="stat-card">
              <span className="stat-card__value">{sets.length}</span>
              <span className="stat-card__label">Total Sets</span>
            </div>
            <div className="stat-card">
              <span className="stat-card__value stat-card__value--ok">{completeCount}</span>
              <span className="stat-card__label">Complete</span>
            </div>
            <div className="stat-card">
              <span className="stat-card__value">{totalPages}</span>
              <span className="stat-card__label">A4 {totalPages === 1 ? 'Page' : 'Pages'}</span>
            </div>
          </div>

          <div className="toolbar__right">
            <div className="view-switch" role="tablist" aria-label="Workspace view">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'edit'}
                className={`view-switch__btn ${activeTab === 'edit' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('edit')}
              >
                <LayoutGrid size={15} />
                <span>Upload Sets</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'sheet'}
                className={`view-switch__btn ${activeTab === 'sheet' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('sheet')}
              >
                <FileSpreadsheet size={15} />
                <span>Sheet Layout</span>
              </button>
            </div>

            <div className="toolbar__actions">
              <input
                ref={importPdfInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                onChange={handleImportPdfFile}
              />
              <button
                type="button"
                className="btn btn--secondary"
                disabled={importingPdf || applyingPdfImport}
                onClick={handleOpenSavedReports}
                title="View, edit, or download your saved PDF reports"
              >
                <FolderOpen size={16} />
                <span>
                  Saved PDFs{savedReportsCount > 0 ? ` (${savedReportsCount})` : ''}
                </span>
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                disabled={importingPdf || applyingPdfImport}
                onClick={() => importPdfInputRef.current?.click()}
                title="Re-upload a generated PDF to edit or replace its photos and QR codes"
              >
                {importingPdf ? <Loader2 size={16} className="spin" /> : <FileUp size={16} />}
                <span>{importingPdf ? 'Reading PDF…' : 'Import PDF'}</span>
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                disabled={importingPdf || applyingPdfImport}
                onClick={() => setNewPdfOpen(true)}
                title="Start a brand new empty PDF report"
              >
                <FilePlus2 size={16} />
                <span>New PDF</span>
              </button>
              <button type="button" className="btn btn--accent" onClick={handleAddSet}>
                <Plus size={17} />
                <span>Add Set</span>
              </button>
            </div>
          </div>
        </section>

        {loadingDb ? (
          <div className="empty-state" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <Loader2 className="spin" size={20} />
            <span>Loading saved sets from device storage…</span>
          </div>
        ) : activeTab === 'edit' ? (
          <>
            <div className="filter-bar">
              <div className="filter-pills">
                {[
                  { id: 'all', label: `All (${sets.length})` },
                  { id: 'complete', label: `Ready (${completeCount})` },
                  { id: 'incomplete', label: `Incomplete (${sets.length - completeCount})` }
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`filter-pill ${filterMode === f.id ? 'is-active' : ''}`}
                    onClick={() => setFilterMode(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <p className="filter-hint">
                10 sets per A4 PDF page (2 × 5 grid) · High-capacity IndexedDB storage (supports 5 MB+ photos)
              </p>
            </div>

            {filteredSets.length === 0 ? (
              <div className="empty-state">
                <p>No sets match the selected filter.</p>
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setFilterMode('all')}
                >
                  Show All Sets
                </button>
              </div>
            ) : (
              <section className="sets-grid" aria-label="Installation photo sets">
                {filteredSets.map(({ set, originalIndex }) => (
                  <div key={set.id} id={`card-${set.id}`}>
                    <SetCard
                      set={set}
                      index={originalIndex}
                      total={sets.length}
                      busyField={
                        busySlot?.startsWith(`${set.id}:`)
                          ? busySlot.split(':')[1]
                          : null
                      }
                      onUploadField={handleUploadField}
                      onCropField={handleOpenCropField}
                      onRotateField={handleRotateField}
                      onClearField={handleClearField}
                      onUpdateMeta={handleUpdateMeta}
                      onMove={handleMoveSet}
                      onDuplicate={handleDuplicateSet}
                      onDelete={handleDeleteSet}
                      onPreviewImage={(img, label) =>
                        setLightboxImage({ dataUrl: img.dataUrl, label })
                      }
                    />
                  </div>
                ))}
              </section>
            )}

            <div className="add-more-wrap">
              <button type="button" className="add-more-card" onClick={handleAddSet}>
                <Plus size={22} />
                <span>Add Another Installation Set</span>
                <small>Before Photo · After Photo · QR Code / Equipment Tag</small>
              </button>
            </div>
          </>
        ) : (
          <section className="sheet-tab-wrap" aria-label="PDF Sheet Layout Preview">
            <div className="sheet-tab-note">
              <span>Live A4 PDF layout preview (tap any set box to edit it).</span>
              <div className="sheet-tab-note__btns">
                <button type="button" className="btn btn--secondary btn--sm" onClick={handleOpenPreview}>
                  <Eye size={14} />
                  <span>Full Preview</span>
                </button>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  disabled={downloadingPdf}
                  onClick={handleDownloadPdf}
                >
                  {downloadingPdf ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                  <span>{downloadingPdf ? 'Building…' : 'Download PDF'}</span>
                </button>
              </div>
            </div>
            <PdfPagePreview
              sets={sets}
              settings={settings}
              onSelectSet={handleJumpToSetFromSheet}
            />
          </section>
        )}
      </main>

      <nav className="mobile-bottom-bar" aria-label="PDF quick actions">
        <button type="button" className="btn btn--secondary" onClick={handleOpenPreview}>
          <Eye size={17} />
          <span>View PDF</span>
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={downloadingPdf}
          onClick={handleDownloadPdf}
        >
          {downloadingPdf ? <Loader2 size={17} className="spin" /> : <Download size={17} />}
          <span>{downloadingPdf ? 'Building…' : 'Download PDF'}</span>
        </button>
      </nav>

      <PdfPreviewModal
        open={previewOpen}
        sets={sets}
        settings={settings}
        onClose={() => setPreviewOpen(false)}
        onDownload={handleDownloadPdf}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        storageUsage={storageUsage}
        setCount={sets.length}
        onChange={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
        onRequestPersist={handleRequestPersist}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onClearAll={handleClearAll}
        onClose={() => setSettingsOpen(false)}
      />

      <ImportPdfModal
        open={Boolean(pendingPdfImport)}
        pendingImport={pendingPdfImport}
        existingSetCount={sets.length}
        existingImageCount={existingImageCount}
        applying={applyingPdfImport}
        onConfirm={(mode, applySettings) => applyImportedPdf(pendingPdfImport, mode, applySettings)}
        onCancel={handleCancelPdfImport}
      />

      <NewPdfModal
        open={newPdfOpen}
        currentTitle={settings.reportTitle}
        currentFileName={settings.fileName}
        existingSetCount={sets.length}
        existingImageCount={existingImageCount}
        isEditingSavedReport={isEditingSavedReport}
        downloadingPdf={downloadingPdf}
        onDownloadCurrent={handleDownloadPdf}
        onCreateNew={handleStartNewPdf}
        onClose={() => setNewPdfOpen(false)}
      />

      <SavedReportsModal
        open={savedReportsOpen}
        reports={savedReports}
        loading={loadingSavedReports}
        activeReportId={activeReportId}
        hasActiveImages={existingImageCount > 0}
        currentTitle={settings.reportTitle}
        savingCurrent={savingCurrentReport}
        busyReportId={busyReportId}
        onSaveCurrent={() => handleSaveCurrentReport(false)}
        onSaveAsNew={() => handleSaveCurrentReport(true)}
        onOpenReport={handleSwitchToSavedReport}
        onDownloadReport={handleDownloadSavedReport}
        onDeleteReport={handleDeleteSavedReport}
        onClose={handleCloseSavedReports}
      />

      <QrCropModal
        open={Boolean(cropState)}
        sourceImage={cropState?.image}
        qualityPreset={settings.qualityPreset}
        onApply={handleApplyCroppedImage}
        onCancel={handleCancelCrop}
      />

      {lightboxImage && (
        <div
          className="modal-backdrop lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxImage.label}
          onClick={() => setLightboxImage(null)}
        >
          <div className="lightbox" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox__head">
              <span>{lightboxImage.label}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setLightboxImage(null)}
                aria-label="Close image preview"
              >
                <X size={20} />
              </button>
            </div>
            <img src={lightboxImage.dataUrl} alt={lightboxImage.label} />
          </div>
        </div>
      )}

      {toast && (
        <div className={`toast toast--${toast.type}`} role="status">
          {toast.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
