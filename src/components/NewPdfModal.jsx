import { useEffect, useState } from 'react';
import {
  X,
  FilePlus2,
  Download,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  Save
} from 'lucide-react';

export default function NewPdfModal({
  open,
  currentTitle,
  currentFileName,
  existingSetCount,
  existingImageCount,
  isEditingSavedReport,
  downloadingPdf,
  onDownloadCurrent,
  onCreateNew,
  onClose
}) {
  const [reportTitle, setReportTitle] = useState('BEFORE & AFTER VIEW');
  const [fileName, setFileName] = useState('before-after-installation-report');
  const [saveCurrent, setSaveCurrent] = useState(true);
  const [downloadedCurrent, setDownloadedCurrent] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (open) {
      setReportTitle('BEFORE & AFTER VIEW');
      setFileName('before-after-installation-report');
      setSaveCurrent(true);
      setDownloadedCurrent(false);
      setCreating(false);
    }
  }, [open, currentTitle, currentFileName]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !creating) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, creating, onClose]);

  if (!open) return null;

  const handleDownloadClick = async () => {
    const ok = await onDownloadCurrent();
    if (ok !== false) {
      setDownloadedCurrent(true);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (existingImageCount > 0 && !saveCurrent && !downloadedCurrent) {
      const proceed = window.confirm(
        'You have not downloaded or saved the current PDF report. Discard current photos and start a blank PDF?'
      );
      if (!proceed) return;
    }

    setCreating(true);
    try {
      await onCreateNew({
        reportTitle: reportTitle.trim() || 'BEFORE & AFTER VIEW',
        fileName: fileName.trim() || 'before-after-installation-report',
        saveCurrent: existingImageCount > 0 ? saveCurrent : false
      });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Start New PDF Report"
      onClick={(e) => {
        if (e.target === e.currentTarget && !creating) onClose();
      }}
    >
      <div className="settings-modal compact-modal">
        <header className="settings-modal__header">
          <div className="modal-header-title">
            <FilePlus2 size={18} />
            <h2>Start New PDF</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            disabled={creating}
            onClick={onClose}
            aria-label="Close new PDF dialog"
          >
            <X size={20} />
          </button>
        </header>

        <form className="settings-modal__body" onSubmit={handleSubmit}>
          {existingImageCount > 0 && (
            <div className={`new-pdf-warn ${downloadedCurrent ? 'is-downloaded' : ''}`}>
              <div className="new-pdf-warn__msg">
                {downloadedCurrent ? (
                  <CheckCircle2 size={17} className="new-pdf-warn__ok-icon" />
                ) : (
                  <AlertTriangle size={17} />
                )}
                <span>
                  {downloadedCurrent ? (
                    <>
                      Current PDF downloaded! Your current report (<strong>{existingSetCount}</strong>{' '}
                      {existingSetCount === 1 ? 'set' : 'sets'}, <strong>{existingImageCount}</strong>{' '}
                      {existingImageCount === 1 ? 'photo' : 'photos'}) is ready to archive or replace.
                    </>
                  ) : (
                    <>
                      <strong>Download existing PDF first?</strong> Current report &ldquo;
                      <strong>{currentTitle || 'BEFORE & AFTER VIEW'}</strong>&rdquo; has{' '}
                      <strong>{existingSetCount}</strong> {existingSetCount === 1 ? 'set' : 'sets'} and{' '}
                      <strong>{existingImageCount}</strong>{' '}
                      {existingImageCount === 1 ? 'photo' : 'photos'}.
                    </>
                  )}
                </span>
              </div>
              <button
                type="button"
                className={`btn btn--sm ${downloadedCurrent ? 'btn--ghost' : 'btn--primary'}`}
                disabled={downloadingPdf || creating}
                onClick={handleDownloadClick}
              >
                {downloadingPdf ? (
                  <Loader2 size={14} className="spin" />
                ) : downloadedCurrent ? (
                  <CheckCircle2 size={14} />
                ) : (
                  <Download size={14} />
                )}
                <span>
                  {downloadingPdf
                    ? 'Building…'
                    : downloadedCurrent
                      ? 'Downloaded (Download Again)'
                      : 'Download Existing PDF'}
                </span>
              </button>
            </div>
          )}

          {existingImageCount > 0 && (
            <label className="inline-check-box">
              <input
                type="checkbox"
                checked={saveCurrent}
                disabled={creating}
                onChange={(e) => setSaveCurrent(e.target.checked)}
              />
              <div>
                <strong>
                  <Save size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                  {isEditingSavedReport
                    ? 'Update saved report before creating new PDF'
                    : 'Save current report to Saved PDFs'}
                </strong>
                <span>Store it on this device so you can reopen and edit it anytime later.</span>
              </div>
            </label>
          )}

          <div className="form-group">
            <label htmlFor="new-pdf-title">New PDF Banner Title</label>
            <input
              id="new-pdf-title"
              type="text"
              maxLength={40}
              value={reportTitle}
              onChange={(e) => setReportTitle(e.target.value)}
              placeholder="BEFORE & AFTER VIEW"
            />
            <span className="form-hint">Shown in the top-left navy bar of the new PDF.</span>
          </div>

          <div className="form-group">
            <label htmlFor="new-pdf-filename">New PDF File Name</label>
            <input
              id="new-pdf-filename"
              type="text"
              maxLength={60}
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="before-after-installation-report"
            />
            <span className="form-hint">Today&apos;s date and .pdf extension are added automatically.</span>
          </div>

          <div className="modal-footer-end">
            <button
              type="button"
              className="btn btn--ghost"
              disabled={creating}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`btn ${existingImageCount > 0 && !saveCurrent ? 'btn--danger-outline' : 'btn--accent'}`}
              disabled={creating}
            >
              {creating ? <Loader2 size={16} className="spin" /> : <FilePlus2 size={16} />}
              <span>
                {creating
                  ? 'Creating…'
                  : existingImageCount > 0
                    ? saveCurrent
                      ? 'Save & Create New PDF'
                      : 'Discard & Create New PDF'
                    : 'Create New PDF'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
