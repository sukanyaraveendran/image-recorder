import { useEffect } from 'react';
import {
  X,
  FolderOpen,
  Save,
  Pencil,
  Download,
  Trash2,
  FileImage,
  CheckCircle2,
  Loader2,
  Clock
} from 'lucide-react';
import { formatBytes } from '../utils/storage.js';

function formatRelativeDate(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

export default function SavedReportsModal({
  open,
  reports,
  loading,
  activeReportId,
  hasActiveImages,
  currentTitle,
  savingCurrent,
  busyReportId,
  onSaveCurrent,
  onSaveAsNew,
  onOpenReport,
  onDownloadReport,
  onDeleteReport,
  onClose
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const isEditingSaved = Boolean(activeReportId && reports.some((r) => r.id === activeReportId));

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Saved PDF Reports"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="settings-modal saved-modal">
        <header className="settings-modal__header">
          <div className="modal-header-title">
            <FolderOpen size={18} />
            <h2>Saved PDF Reports ({reports.length})</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close saved reports"
          >
            <X size={20} />
          </button>
        </header>

        <div className="settings-modal__body">
          <div className="saved-save-bar">
            <div className="saved-save-bar__info">
              <strong>{currentTitle || 'Current Report'}</strong>
              <span>
                {isEditingSaved
                  ? 'Linked to a saved report — save updates it in place.'
                  : 'Save your current workspace so you can switch back and edit it anytime.'}
              </span>
            </div>
            <div className="saved-save-bar__btns">
              <button
                type="button"
                className="btn btn--accent btn--sm"
                disabled={savingCurrent || !hasActiveImages}
                onClick={onSaveCurrent}
                title={
                  !hasActiveImages
                    ? 'Add at least one photo before saving'
                    : isEditingSaved
                      ? 'Update saved report with latest edits'
                      : 'Save current report to library'
                }
              >
                {savingCurrent ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                <span>
                  {savingCurrent
                    ? 'Saving…'
                    : isEditingSaved
                      ? 'Update Saved'
                      : 'Save Current'}
                </span>
              </button>
              {isEditingSaved && hasActiveImages && (
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  disabled={savingCurrent}
                  onClick={onSaveAsNew}
                  title="Store another copy under a new saved entry"
                >
                  <span>Save Copy</span>
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="saved-empty">
              <Loader2 size={22} className="spin" />
              <span>Loading saved reports…</span>
            </div>
          ) : reports.length === 0 ? (
            <div className="saved-empty">
              <FolderOpen size={30} />
              <strong>No saved PDF reports yet</strong>
              <p>
                Click <strong>Save Current</strong> above or use <strong>New PDF</strong> in the
                toolbar to archive your current report and edit it later.
              </p>
            </div>
          ) : (
            <div className="saved-list">
              {reports.map((rep) => {
                const isActive = rep.id === activeReportId;
                const isBusy = busyReportId === rep.id;
                return (
                  <article
                    key={rep.id}
                    className={`saved-card ${isActive ? 'is-active' : ''}`}
                  >
                    <div className="saved-card__thumb">
                      {rep.thumbUrl ? (
                        <img src={rep.thumbUrl} alt={rep.reportTitle} />
                      ) : (
                        <FileImage size={20} />
                      )}
                    </div>

                    <div className="saved-card__info">
                      <div className="saved-card__title-row">
                        <strong title={rep.reportTitle}>{rep.reportTitle}</strong>
                        {isActive && (
                          <span className="meta-badge meta-badge--exact">
                            <CheckCircle2 size={11} />
                            Editing
                          </span>
                        )}
                      </div>
                      <div className="saved-card__meta">
                        <span>
                          {rep.setCount} {rep.setCount === 1 ? 'set' : 'sets'}
                        </span>
                        <span>·</span>
                        <span>
                          {rep.imageCount} {rep.imageCount === 1 ? 'photo' : 'photos'}
                        </span>
                        <span>·</span>
                        <span>{formatBytes(rep.totalBytes)}</span>
                      </div>
                      <div className="saved-card__time">
                        <Clock size={11} />
                        <span>{formatRelativeDate(rep.updatedAt)}</span>
                      </div>
                    </div>

                    <div className="saved-card__actions">
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        disabled={isBusy || isActive}
                        onClick={() => onOpenReport(rep.id)}
                        title={
                          isActive
                            ? 'Already open in editor'
                            : 'Open this saved report to edit or replace photos'
                        }
                      >
                        {isBusy ? <Loader2 size={14} className="spin" /> : <Pencil size={14} />}
                        <span>{isActive ? 'Open' : 'Edit'}</span>
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={isBusy || rep.imageCount === 0}
                        onClick={() => onDownloadReport(rep.id)}
                        title="Download PDF"
                        aria-label={`Download PDF for ${rep.reportTitle}`}
                      >
                        <Download size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger"
                        disabled={isBusy}
                        onClick={() => onDeleteReport(rep.id)}
                        title="Delete saved report"
                        aria-label={`Delete saved report ${rep.reportTitle}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
