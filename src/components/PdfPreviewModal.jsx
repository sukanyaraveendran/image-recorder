import { useEffect, useState } from 'react';
import { X, Download, ExternalLink, Printer, FileText, Eye, Loader2 } from 'lucide-react';
import { createPdfBlobUrl } from '../utils/pdfGenerator.js';
import PdfPagePreview from './PdfPagePreview.jsx';

export default function PdfPreviewModal({ open, sets, settings, onClose, onDownload }) {
  const [viewMode, setViewMode] = useState('sheet');
  const [isMobile, setIsMobile] = useState(false);
  const [pdfAsset, setPdfAsset] = useState(null); // { blob, url, fileName }
  const [buildingPdf, setBuildingPdf] = useState(false);

  useEffect(() => {
    const check = () => {
      const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
      setIsMobile(mobileUa || window.innerWidth < 768);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    if (!open) {
      setPdfAsset((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return null;
      });
      return;
    }

    let cancelled = false;
    setBuildingPdf(true);
    createPdfBlobUrl(sets, settings)
      .then((asset) => {
        if (cancelled) {
          URL.revokeObjectURL(asset.url);
          return;
        }
        setPdfAsset((prev) => {
          if (prev?.url) URL.revokeObjectURL(prev.url);
          return asset;
        });
      })
      .catch((err) => {
        console.error('Failed to build PDF preview:', err);
      })
      .finally(() => {
        if (!cancelled) setBuildingPdf(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, sets, settings]);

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

  const handleOpenInTab = () => {
    if (!pdfAsset?.url) return;
    window.open(pdfAsset.url, '_blank', 'noopener,noreferrer');
  };

  const handlePrint = () => {
    setViewMode('sheet');
    setTimeout(() => window.print(), 120);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="PDF Preview">
      <div className="pdf-modal">
        <header className="pdf-modal__header">
          <div className="pdf-modal__title-wrap">
            <FileText size={18} />
            <div>
              <h2>PDF Report Preview</h2>
              <p className="pdf-modal__subtitle">
                {buildingPdf ? 'Preparing PDF…' : pdfAsset?.fileName || 'Ready'}
              </p>
            </div>
          </div>

          <div className="pdf-modal__mode-switch" role="tablist" aria-label="Preview mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'sheet'}
              className={`mode-tab ${viewMode === 'sheet' ? 'is-active' : ''}`}
              onClick={() => setViewMode('sheet')}
            >
              <Eye size={14} />
              <span>Pages</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'native'}
              className={`mode-tab ${viewMode === 'native' ? 'is-active' : ''}`}
              onClick={() => setViewMode('native')}
            >
              <FileText size={14} />
              <span>PDF Viewer</span>
            </button>
          </div>

          <div className="pdf-modal__actions">
            {pdfAsset?.url && (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={handleOpenInTab}
                title="Open raw PDF in new tab"
              >
                <ExternalLink size={15} />
                <span className="hide-xs">Open</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn--ghost btn--sm hide-xs"
              onClick={handlePrint}
              title="Print report"
            >
              <Printer size={15} />
              <span>Print</span>
            </button>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={onDownload}
            >
              <Download size={15} />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              className="icon-btn modal-close-btn"
              onClick={onClose}
              aria-label="Close preview"
            >
              <X size={20} />
            </button>
          </div>
        </header>

        <div className="pdf-modal__body">
          {viewMode === 'native' ? (
            buildingPdf ? (
              <div className="mobile-pdf-fallback">
                <Loader2 size={36} className="spin" />
                <h3>Building PDF…</h3>
                <p>Optimizing your photos into a crisp A4 PDF report.</p>
              </div>
            ) : pdfAsset?.url ? (
              isMobile ? (
                <div className="mobile-pdf-fallback">
                  <FileText size={40} />
                  <h3>Open PDF on your device</h3>
                  <p>
                    Mobile browsers preview PDFs best in their built-in PDF viewer or via the Pages tab above.
                  </p>
                  <div className="mobile-pdf-fallback__btns">
                    <button type="button" className="btn btn--primary" onClick={handleOpenInTab}>
                      <ExternalLink size={16} />
                      <span>Open Native PDF</span>
                    </button>
                    <button type="button" className="btn btn--secondary" onClick={onDownload}>
                      <Download size={16} />
                      <span>Download PDF</span>
                    </button>
                  </div>
                </div>
              ) : (
                <iframe
                  src={pdfAsset.url}
                  title="Generated PDF Preview"
                  className="pdf-iframe"
                />
              )
            ) : (
              <div className="mobile-pdf-fallback">
                <p>Could not render PDF viewer. Switch to the Pages tab or click Download PDF.</p>
              </div>
            )
          ) : (
            <div className="pdf-sheet-scroll">
              <PdfPagePreview sets={sets} settings={settings} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
