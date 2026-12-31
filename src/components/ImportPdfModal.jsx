import { useEffect, useState } from 'react';
import { X, FileUp, Replace, ListPlus, Sparkles, LayoutGrid, Loader2 } from 'lucide-react';

export default function ImportPdfModal({
  open,
  pendingImport,
  existingSetCount,
  existingImageCount,
  applying,
  onConfirm,
  onCancel
}) {
  const [applySettings, setApplySettings] = useState(true);

  useEffect(() => {
    if (open) {
      setApplySettings(true);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !applying) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, applying, onCancel]);

  if (!open || !pendingImport) return null;

  const { meta, fileName: sourceFileName } = pendingImport;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Import PDF Options"
      onClick={(e) => {
        if (e.target === e.currentTarget && !applying) onCancel();
      }}
    >
      <div className="settings-modal compact-modal">
        <header className="settings-modal__header">
          <div className="modal-header-title">
            <FileUp size={18} />
            <h2>Import PDF Report</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            disabled={applying}
            onClick={onCancel}
            aria-label="Cancel PDF import"
          >
            <X size={20} />
          </button>
        </header>

        <div className="settings-modal__body">
          <div className="import-summary">
            <div className="import-summary__top">
              <strong className="import-summary__file" title={sourceFileName}>
                {sourceFileName}
              </strong>
              <span
                className={`meta-badge ${meta.source === 'embedded' ? 'meta-badge--exact' : 'meta-badge--layout'}`}
              >
                {meta.source === 'embedded' ? (
                  <>
                    <Sparkles size={12} />
                    Metadata found
                  </>
                ) : (
                  <>
                    <LayoutGrid size={12} />
                    Layout detected
                  </>
                )}
              </span>
            </div>

            <div className="import-summary__stats">
              <div>
                <strong>{meta.setCount}</strong>
                <span>{meta.setCount === 1 ? 'Set' : 'Sets'}</span>
              </div>
              <div>
                <strong>{meta.imageCount}</strong>
                <span>{meta.imageCount === 1 ? 'Image' : 'Images'}</span>
              </div>
              <div>
                <strong>{meta.pageCount}</strong>
                <span>{meta.pageCount === 1 ? 'Page' : 'Pages'}</span>
              </div>
            </div>

            {meta.reportTitle && (
              <p className="import-summary__title">
                Title: <strong>{meta.reportTitle}</strong>
              </p>
            )}
          </div>

          <p className="modal-prompt-text">
            You currently have <strong>{existingSetCount}</strong>{' '}
            {existingSetCount === 1 ? 'set' : 'sets'}
            {existingImageCount > 0 ? ` (${existingImageCount} photos)` : ''} in your workspace.
            How would you like to import this PDF?
          </p>

          <label className="inline-check-row">
            <input
              type="checkbox"
              checked={applySettings}
              disabled={applying}
              onChange={(e) => setApplySettings(e.target.checked)}
            />
            <span>Also apply the PDF&apos;s banner title &amp; layout settings</span>
          </label>

          <div className="choice-stack">
            <button
              type="button"
              className="choice-card choice-card--replace"
              disabled={applying}
              onClick={() => onConfirm('replace', applySettings)}
            >
              <div className="choice-card__icon">
                {applying ? <Loader2 size={18} className="spin" /> : <Replace size={18} />}
              </div>
              <div className="choice-card__text">
                <strong>Replace current sets</strong>
                <span>Remove current workspace sets and load only this PDF</span>
              </div>
            </button>

            <button
              type="button"
              className="choice-card choice-card--append"
              disabled={applying}
              onClick={() => onConfirm('append', applySettings)}
            >
              <div className="choice-card__icon">
                {applying ? <Loader2 size={18} className="spin" /> : <ListPlus size={18} />}
              </div>
              <div className="choice-card__text">
                <strong>Append to current sets</strong>
                <span>Keep your existing sets and add these {meta.setCount} sets at the end</span>
              </div>
            </button>
          </div>

          <div className="modal-footer-end">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={applying}
              onClick={onCancel}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
