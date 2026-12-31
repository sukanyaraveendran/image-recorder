import {
  A4_WIDTH_MM,
  A4_HEIGHT_MM,
  PAGE_MARGIN_X,
  PAGE_MARGIN_TOP,
  BANNER_HEIGHT_MM,
  getCellBounds,
  getCellInnerLayout,
  chunkSetsIntoPages
} from '../utils/pdfLayout.js';

function pctX(mm) {
  return `${(mm / A4_WIDTH_MM) * 100}%`;
}

function pctY(mm) {
  return `${(mm / A4_HEIGHT_MM) * 100}%`;
}

/**
 * Exact visual replica of the generated A4 PDF pages.
 * Uses the exact same millimeter coordinates as jsPDF so mobile & desktop
 * previews match the downloaded PDF layout accurately.
 */
export default function PdfPagePreview({ sets, settings = {}, onSelectSet }) {
  const reportTitle = (settings.reportTitle || 'BEFORE & AFTER VIEW').trim().toUpperCase();
  const showPageNumbers = Boolean(settings.showPageNumbers);
  const showSetBorders = settings.showSetBorders !== false;
  const pages = chunkSetsIntoPages(sets);

  return (
    <div className="sheet-stack">
      {pages.map((pageSets, pageIdx) => (
        <div key={pageIdx} className="sheet-page-wrap">
          <div className="sheet-page-meta">
            <span>Page {pageIdx + 1} of {pages.length}</span>
            <span>A4 Portrait · 210 × 297 mm · {pageSets.length}/10 sets</span>
          </div>
          <div className="a4-sheet" aria-label={`PDF Page ${pageIdx + 1}`}>
            {/* Top-left navy banner */}
            <div
              className="a4-banner"
              style={{
                left: pctX(PAGE_MARGIN_X),
                top: pctY(PAGE_MARGIN_TOP),
                height: pctY(BANNER_HEIGHT_MM)
              }}
            >
              <span>{reportTitle}</span>
            </div>

            {showPageNumbers && (
              <div
                className="a4-page-num"
                style={{
                  right: pctX(PAGE_MARGIN_X),
                  top: pctY(PAGE_MARGIN_TOP),
                  height: pctY(BANNER_HEIGHT_MM)
                }}
              >
                Page {pageIdx + 1} of {pages.length}
              </div>
            )}

            {/* 2 x 5 grid cells */}
            {pageSets.map((set, idxOnPage) => {
              const cell = getCellBounds(idxOnPage);
              const layout = getCellInnerLayout(cell, set);
              const hasQr = Boolean(set.qr?.dataUrl);
              const globalIndex = pageIdx * 10 + idxOnPage;

              return (
                <div
                  key={set.id}
                  className={`a4-cell ${showSetBorders ? 'has-border' : ''} ${onSelectSet ? 'is-clickable' : ''}`}
                  style={{
                    left: pctX(cell.x),
                    top: pctY(cell.y),
                    width: pctX(cell.w),
                    height: pctY(cell.h)
                  }}
                  onClick={() => onSelectSet?.(set.id, globalIndex)}
                  title={onSelectSet ? `Click to edit Set #${globalIndex + 1}` : undefined}
                >
                  {/* BEFORE label */}
                  <div
                    className="a4-cell-label"
                    style={{
                      left: `${((layout.beforeLabelCenterX - cell.x) / cell.w) * 100}%`,
                      top: `${((layout.labelTopY - cell.y) / cell.h) * 100}%`,
                      height: `${(layout.labelHeight / cell.h) * 100}%`
                    }}
                  >
                    BEFORE
                  </div>

                  {/* AFTER label */}
                  <div
                    className="a4-cell-label"
                    style={{
                      left: `${((layout.afterLabelCenterX - cell.x) / cell.w) * 100}%`,
                      top: `${((layout.labelTopY - cell.y) / cell.h) * 100}%`,
                      height: `${(layout.labelHeight / cell.h) * 100}%`
                    }}
                  >
                    AFTER
                  </div>

                  {set.label?.trim() && (
                    <div className="a4-cell-note">{set.label.trim()}</div>
                  )}

                  {/* Before photo box */}
                  <div
                    className={`a4-media-box ${set.before?.dataUrl ? '' : 'is-empty'}`}
                    style={{
                      left: `${((layout.beforeBox.x - cell.x) / cell.w) * 100}%`,
                      top: `${((layout.beforeBox.y - cell.y) / cell.h) * 100}%`,
                      width: `${(layout.beforeBox.w / cell.w) * 100}%`,
                      height: `${(layout.beforeBox.h / cell.h) * 100}%`
                    }}
                  >
                    {set.before?.dataUrl ? (
                      <img src={set.before.dataUrl} alt={`Set ${globalIndex + 1} before`} />
                    ) : (
                      <span>No before</span>
                    )}
                  </div>

                  {/* After photo box */}
                  <div
                    className={`a4-media-box ${set.after?.dataUrl ? '' : 'is-empty'}`}
                    style={{
                      left: `${((layout.afterBox.x - cell.x) / cell.w) * 100}%`,
                      top: `${((layout.afterBox.y - cell.y) / cell.h) * 100}%`,
                      width: `${(layout.afterBox.w / cell.w) * 100}%`,
                      height: `${(layout.afterBox.h / cell.h) * 100}%`
                    }}
                  >
                    {set.after?.dataUrl ? (
                      <img src={set.after.dataUrl} alt={`Set ${globalIndex + 1} after`} />
                    ) : (
                      <span>No after</span>
                    )}
                  </div>

                  {/* QR code / asset tag box */}
                  {hasQr && (
                    <div
                      className={`a4-media-box a4-qr-box ${layout.placement === 'middle' ? 'is-middle' : ''}`}
                      style={{
                        left: `${((layout.qrBox.x - cell.x) / cell.w) * 100}%`,
                        top: `${((layout.qrBox.y - cell.y) / cell.h) * 100}%`,
                        width: `${(layout.qrBox.w / cell.w) * 100}%`,
                        height: `${(layout.qrBox.h / cell.h) * 100}%`
                      }}
                    >
                      <img src={set.qr.dataUrl} alt={`Set ${globalIndex + 1} QR code`} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
