import { useRef } from 'react';
import { X, Download, Upload, Trash2, HardDrive, ShieldCheck } from 'lucide-react';
import { formatBytes } from '../utils/storage.js';

export default function SettingsModal({
  open,
  settings,
  storageUsage,
  setCount,
  onChange,
  onRequestPersist,
  onExportBackup,
  onImportBackup,
  onClearAll,
  onClose
}) {
  const importRef = useRef(null);

  if (!open) return null;

  const handleImportFile = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportBackup(file);
    }
    e.target.value = '';
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Report & Storage Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="settings-modal">
        <header className="settings-modal__header">
          <h2>Report &amp; Storage Settings</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close settings"
          >
            <X size={20} />
          </button>
        </header>

        <div className="settings-modal__body">
          <div className="form-group">
            <label htmlFor="report-title">PDF Banner Title</label>
            <input
              id="report-title"
              type="text"
              value={settings.reportTitle}
              maxLength={40}
              onChange={(e) => onChange({ reportTitle: e.target.value })}
              placeholder="BEFORE & AFTER VIEW"
            />
            <span className="form-hint">Displayed in the top-left navy bar on every PDF page.</span>
          </div>

          <div className="form-group">
            <label htmlFor="pdf-filename">PDF File Name</label>
            <input
              id="pdf-filename"
              type="text"
              value={settings.fileName}
              maxLength={60}
              onChange={(e) => onChange({ fileName: e.target.value })}
              placeholder="before-after-installation-report"
            />
            <span className="form-hint">Date is automatically appended (e.g. .pdf).</span>
          </div>

          <div className="form-group">
            <label>Photo Storage Quality (IndexedDB High-Capacity)</label>
            <div className="quality-options quality-options--4">
              {[
                { id: 'original', title: 'Original', desc: 'Full 5MB+ photo · Zero compression' },
                { id: 'high', title: 'High Quality', desc: '1800px crisp · ~500 KB/photo' },
                { id: 'balanced', title: 'Balanced', desc: '1280px · ~250 KB/photo' },
                { id: 'compact', title: 'Compact', desc: '820px · Archive mode' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`quality-card ${settings.qualityPreset === opt.id ? 'is-selected' : ''}`}
                  onClick={() => onChange({ qualityPreset: opt.id })}
                >
                  <strong>{opt.title}</strong>
                  <span>{opt.desc}</span>
                </button>
              ))}
            </div>
            <span className="form-hint">
              Uses browser <strong>IndexedDB</strong> binary storage (hundreds of MB to GBs on your device) instead of the 5 MB <code>localStorage</code> cap. PDF export automatically optimizes image size for crisp, fast downloads.
            </span>
          </div>

          <div className="toggle-row">
            <div>
              <strong>Show cell borders</strong>
              <span className="form-hint">Subtle light gray box around each set (matches reference)</span>
            </div>
            <input
              type="checkbox"
              checked={settings.showSetBorders !== false}
              onChange={(e) => onChange({ showSetBorders: e.target.checked })}
            />
          </div>

          <div className="toggle-row">
            <div>
              <strong>Show page numbers</strong>
              <span className="form-hint">Adds “Page 1 of N” in top-right of each PDF page</span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.showPageNumbers)}
              onChange={(e) => onChange({ showPageNumbers: e.target.checked })}
            />
          </div>

          <div className="storage-panel">
            <div className="storage-panel__head">
              <div className="storage-panel__title">
                <HardDrive size={16} />
                <span>Device Storage (IndexedDB)</span>
              </div>
              <span
                className={`storage-pct ${storageUsage.percent >= 85 ? 'is-danger' : storageUsage.percent >= 65 ? 'is-warn' : ''}`}
              >
                {storageUsage.percent}%
              </span>
            </div>
            <div className="storage-bar">
              <div
                className={`storage-bar__fill ${storageUsage.percent >= 85 ? 'is-danger' : storageUsage.percent >= 65 ? 'is-warn' : ''}`}
                style={{ width: `${Math.max(2, storageUsage.percent)}%` }}
              />
            </div>
            <p className="storage-panel__detail">
              Stored <strong>{formatBytes(storageUsage.appBytes)}</strong> of photos ({setCount}{' '}
              {setCount === 1 ? 'set' : 'sets'}) · Device quota:{' '}
              <strong>
                {storageUsage.hasExactQuota
                  ? formatBytes(storageUsage.quotaBytes)
                  : 'High-capacity (~1 GB+)'}
              </strong>
              .
            </p>
            <div className="storage-persist-row">
              {storageUsage.persisted ? (
                <span className="persist-badge">
                  <ShieldCheck size={14} />
                  Persistent storage granted (won’t auto-clear)
                </span>
              ) : (
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={onRequestPersist}
                >
                  <ShieldCheck size={14} />
                  <span>Keep Storage Persistent</span>
                </button>
              )}
            </div>
          </div>

          <div className="settings-actions">
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={handleImportFile}
            />
            <button type="button" className="btn btn--secondary" onClick={onExportBackup}>
              <Download size={15} />
              <span>Export Backup (JSON)</span>
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => importRef.current?.click()}
            >
              <Upload size={15} />
              <span>Import Backup (JSON)</span>
            </button>
            <button
              type="button"
              className="btn btn--danger-outline"
              onClick={onClearAll}
              disabled={setCount === 0}
            >
              <Trash2 size={15} />
              <span>Clear All Data</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
