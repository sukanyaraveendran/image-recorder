/**
 * Shared A4 Portrait millimeter geometry matching the attached reference image:
 * - Page size: 210mm x 297mm
 * - Top-left dark navy banner: BEFORE & AFTER VIEW
 * - 2 columns x 5 rows = 10 sets per page
 * - Smart QR / barcode plate placement:
 *     - 'middle': between bottom edges of tall portrait Before & After photos
 *     - 'bottom': centered underneath wide landscape/square Before & After photos
 */

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const COLS_PER_PAGE = 2;
export const ROWS_PER_PAGE = 5;
export const SETS_PER_PAGE = COLS_PER_PAGE * ROWS_PER_PAGE;

export const PAGE_MARGIN_X = 5.5;
export const PAGE_MARGIN_TOP = 5.5;
export const PAGE_MARGIN_BOTTOM = 5.5;

export const BANNER_HEIGHT_MM = 8.2;
export const BANNER_GAP_BOTTOM_MM = 3.2;

export const CELL_GAP_X = 2.6;
export const CELL_GAP_Y = 2.4;

export function getGridMetrics() {
  const gridTop = PAGE_MARGIN_TOP + BANNER_HEIGHT_MM + BANNER_GAP_BOTTOM_MM;
  const gridWidth = A4_WIDTH_MM - PAGE_MARGIN_X * 2;
  const gridHeight = A4_HEIGHT_MM - gridTop - PAGE_MARGIN_BOTTOM;
  const cellWidth = (gridWidth - CELL_GAP_X * (COLS_PER_PAGE - 1)) / COLS_PER_PAGE;
  const cellHeight = (gridHeight - CELL_GAP_Y * (ROWS_PER_PAGE - 1)) / ROWS_PER_PAGE;

  return {
    gridTop,
    gridWidth,
    gridHeight,
    cellWidth,
    cellHeight
  };
}

export function getCellBounds(indexOnPage) {
  const { gridTop, cellWidth, cellHeight } = getGridMetrics();
  const col = indexOnPage % COLS_PER_PAGE;
  const row = Math.floor(indexOnPage / COLS_PER_PAGE);
  return {
    x: PAGE_MARGIN_X + col * (cellWidth + CELL_GAP_X),
    y: gridTop + row * (cellHeight + CELL_GAP_Y),
    w: cellWidth,
    h: cellHeight,
    col,
    row
  };
}

/**
 * Resolves 'auto' QR placement from photo orientations, mirroring the reference image:
 * - Tall upright cooler photos (portrait) -> 'middle' (QR plate tucked between bottom edges)
 * - Wide chest freezer photos (landscape/square) -> 'bottom' (QR plate centered underneath)
 */
export function resolveQrPlacement(set) {
  if (set?.qrPlacement === 'middle' || set?.qrPlacement === 'bottom') {
    return set.qrPlacement;
  }
  const ratios = [];
  if (set?.before?.width && set?.before?.height) {
    ratios.push(set.before.width / set.before.height);
  }
  if (set?.after?.width && set?.after?.height) {
    ratios.push(set.after.width / set.after.height);
  }
  if (ratios.length === 0) {
    return 'bottom';
  }
  const avgRatio = ratios.reduce((sum, r) => sum + r, 0) / ratios.length;
  return avgRatio < 0.88 ? 'middle' : 'bottom';
}

/**
 * Computes object-contain rectangle inside a target box.
 */
export function fitRectContain(srcW, srcH, boxX, boxY, boxW, boxH, alignY = 'center') {
  if (!srcW || !srcH || boxW <= 0 || boxH <= 0) {
    return { x: boxX, y: boxY, w: boxW, h: boxH };
  }
  const srcRatio = srcW / srcH;
  const boxRatio = boxW / boxH;
  let w;
  let h;
  if (srcRatio > boxRatio) {
    w = boxW;
    h = boxW / srcRatio;
  } else {
    h = boxH;
    w = boxH * srcRatio;
  }
  const x = boxX + (boxW - w) / 2;
  let y = boxY + (boxH - h) / 2;
  if (alignY === 'top') y = boxY;
  if (alignY === 'bottom') y = boxY + (boxH - h);
  return { x, y, w, h };
}

/**
 * Computes millimeter layout boxes for BEFORE label, AFTER label, Before photo,
 * After photo, and QR/barcode plate inside one cell.
 */
export function getCellInnerLayout(cell, set) {
  const padX = 2.4;
  const padTop = 1.6;
  const padBottom = 1.6;
  const labelHeight = 5.4;
  const placement = resolveQrPlacement(set);
  const hasQr = Boolean(set?.qr?.dataUrl);

  const innerX = cell.x + padX;
  const innerW = cell.w - padX * 2;
  const mediaTop = cell.y + padTop + labelHeight;
  const mediaBottom = cell.y + cell.h - padBottom;
  const totalMediaH = mediaBottom - mediaTop;

  if (placement === 'middle' && hasQr) {
    // Tall portrait photos left & right, larger QR barcode plate centered between their bottom edges
    const qrColW = Math.min(31, innerW * 0.34);
    const sideGap = 1.4;
    const photoW = (innerW - qrColW - sideGap * 2) / 2;
    const qrMaxH = Math.min(19.5, totalMediaH * 0.45);

    const beforeBox = {
      x: innerX,
      y: mediaTop,
      w: photoW,
      h: totalMediaH
    };
    const afterBox = {
      x: innerX + photoW + sideGap * 2 + qrColW,
      y: mediaTop,
      w: photoW,
      h: totalMediaH
    };
    const qrBox = {
      x: innerX + photoW + sideGap,
      y: mediaBottom - qrMaxH - 0.3,
      w: qrColW,
      h: qrMaxH
    };

    return {
      placement,
      beforeLabelCenterX: beforeBox.x + beforeBox.w / 2,
      afterLabelCenterX: afterBox.x + afterBox.w / 2,
      labelBaselineY: cell.y + padTop + 3.8,
      labelTopY: cell.y + padTop,
      labelHeight,
      beforeBox,
      afterBox,
      qrBox
    };
  }

  // Wide/square photos side by side, larger QR barcode plate centered underneath both
  const photoGap = 2.4;
  const qrReserveH = hasQr ? Math.min(17.5, totalMediaH * 0.40) : 0;
  const qrTopGap = hasQr ? 1.4 : 0;
  const photoH = totalMediaH - qrReserveH - qrTopGap;
  const photoW = (innerW - photoGap) / 2;

  const beforeBox = {
    x: innerX,
    y: mediaTop,
    w: photoW,
    h: photoH
  };
  const afterBox = {
    x: innerX + photoW + photoGap,
    y: mediaTop,
    w: photoW,
    h: photoH
  };

  const qrMaxW = innerW * 0.78;
  const qrBox = {
    x: innerX + (innerW - qrMaxW) / 2,
    y: mediaTop + photoH + qrTopGap,
    w: qrMaxW,
    h: qrReserveH
  };

  return {
    placement,
    beforeLabelCenterX: beforeBox.x + beforeBox.w / 2,
    afterLabelCenterX: afterBox.x + afterBox.w / 2,
    labelBaselineY: cell.y + padTop + 3.8,
    labelTopY: cell.y + padTop,
    labelHeight,
    beforeBox,
    afterBox,
    qrBox
  };
}

export function chunkSetsIntoPages(sets) {
  if (!sets.length) return [[]];
  const pages = [];
  for (let i = 0; i < sets.length; i += SETS_PER_PAGE) {
    pages.push(sets.slice(i, i + SETS_PER_PAGE));
  }
  return pages;
}
