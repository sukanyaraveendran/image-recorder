import { jsPDF } from 'jspdf';
import {
  A4_WIDTH_MM,
  A4_HEIGHT_MM,
  PAGE_MARGIN_X,
  PAGE_MARGIN_TOP,
  BANNER_HEIGHT_MM,
  getCellBounds,
  getCellInnerLayout,
  fitRectContain,
  chunkSetsIntoPages,
  resolveQrPlacement
} from './pdfLayout.js';
import { prepareImageForPdf } from './imageProcessor.js';

export const PDF_META_PREFIX = 'BA_PDF_META_V1:';

export function encodePdfMetadata(payload) {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `${PDF_META_PREFIX}${btoa(binary)}`;
}

export function decodePdfMetadata(subject) {
  if (typeof subject !== 'string' || !subject.startsWith(PDF_META_PREFIX)) {
    return null;
  }
  try {
    const base64 = subject.slice(PDF_META_PREFIX.length).trim();
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.s)) return null;
    return {
      version: 1,
      reportTitle: typeof parsed.t === 'string' ? parsed.t : '',
      fileName: typeof parsed.f === 'string' ? parsed.f : '',
      showPageNumbers: Boolean(parsed.pn),
      showSetBorders: parsed.sb !== 0,
      sets: parsed.s.map((entry) => ({
        label: typeof entry?.[0] === 'string' ? entry[0] : '',
        qrPlacement: entry?.[1] === 'middle' || entry?.[1] === 'bottom' ? entry[1] : 'auto',
        resolvedPlacement: entry?.[2] === 'middle' ? 'middle' : 'bottom',
        hasBefore: Boolean((entry?.[3] || 0) & 1),
        hasAfter: Boolean((entry?.[3] || 0) & 2),
        hasQr: Boolean((entry?.[3] || 0) & 4)
      }))
    };
  } catch {
    return null;
  }
}

function getImageFormat(dataUrl) {
  if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png')) return 'PNG';
  if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/webp')) return 'WEBP';
  return 'JPEG';
}

function drawPlaceholderBox(doc, box, label) {
  doc.setDrawColor(214, 220, 228);
  doc.setFillColor(248, 250, 252);
  doc.setLineDashPattern([1.2, 1.2], 0);
  doc.setLineWidth(0.22);
  doc.rect(box.x, box.y, box.w, box.h, 'FD');
  doc.setLineDashPattern([], 0);
  doc.setTextColor(156, 166, 178);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.text(label, box.x + box.w / 2, box.y + box.h / 2 + 0.8, { align: 'center' });
}

async function resolveSetsForPdf(sets) {
  const resolved = [];
  for (const set of sets) {
    const [before, after, qr] = await Promise.all([
      prepareImageForPdf(set.before, 'photo'),
      prepareImageForPdf(set.after, 'photo'),
      prepareImageForPdf(set.qr, 'qr')
    ]);
    resolved.push({
      ...set,
      before,
      after,
      qr
    });
  }
  return resolved;
}

export async function generateBeforeAfterPdf(sets, settings = {}) {
  const preparedSets = await resolveSetsForPdf(sets);
  return buildPdfDocument(preparedSets, settings);
}

/**
 * Synchronous PDF builder for already-prepared dataUrl sets (also used by verification scripts).
 */
export function buildPdfDocument(sets, settings = {}) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  const reportTitle = (settings.reportTitle || 'BEFORE & AFTER VIEW').trim().toUpperCase();
  const showPageNumbers = Boolean(settings.showPageNumbers);
  const showSetBorders = settings.showSetBorders !== false;
  const pages = chunkSetsIntoPages(sets);

  // Embed lightweight ASCII metadata so re-uploading restores exact title, labels & settings
  const metaPayload = {
    v: 1,
    t: reportTitle,
    f: (settings.fileName || '').trim(),
    pn: showPageNumbers ? 1 : 0,
    sb: showSetBorders ? 1 : 0,
    s: sets.map((set) => [
      (set.label || '').trim().slice(0, 32),
      set.qrPlacement || 'auto',
      resolveQrPlacement(set),
      (set.before?.dataUrl ? 1 : 0) |
        (set.after?.dataUrl ? 2 : 0) |
        (set.qr?.dataUrl ? 4 : 0)
    ])
  };
  const encodedMeta = encodePdfMetadata(metaPayload);
  doc.setProperties({
    title: reportTitle,
    subject: encodedMeta.length < 30000 ? encodedMeta : '',
    creator: 'Before & After PDF Recorder'
  });

  pages.forEach((pageSets, pageIdx) => {
    if (pageIdx > 0) {
      doc.addPage('a4', 'portrait');
    }

    // White page background
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, 'F');

    // Top-left dark navy banner (matching attached image)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    const titleWidth = doc.getTextWidth(reportTitle);
    const bannerW = Math.min(A4_WIDTH_MM - PAGE_MARGIN_X * 2, Math.max(58, titleWidth + 8));

    doc.setFillColor(20, 38, 59); // #14263b
    doc.rect(PAGE_MARGIN_X, PAGE_MARGIN_TOP, bannerW, BANNER_HEIGHT_MM, 'F');

    doc.setTextColor(255, 255, 255);
    doc.text(
      reportTitle,
      PAGE_MARGIN_X + 4,
      PAGE_MARGIN_TOP + BANNER_HEIGHT_MM / 2 + 1.5
    );

    if (showPageNumbers && pages.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Page ${pageIdx + 1} of ${pages.length}`,
        A4_WIDTH_MM - PAGE_MARGIN_X,
        PAGE_MARGIN_TOP + BANNER_HEIGHT_MM / 2 + 1.1,
        { align: 'right' }
      );
    }

    pageSets.forEach((set, idxOnPage) => {
      const cell = getCellBounds(idxOnPage);
      const layout = getCellInnerLayout(cell, set);

      if (showSetBorders) {
        doc.setDrawColor(216, 222, 230);
        doc.setLineWidth(0.28);
        doc.rect(cell.x, cell.y, cell.w, cell.h, 'S');
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(15, 23, 42);
      doc.text('BEFORE', layout.beforeLabelCenterX, layout.labelBaselineY, { align: 'center' });
      doc.text('AFTER', layout.afterLabelCenterX, layout.labelBaselineY, { align: 'center' });

      if (set.label?.trim()) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          set.label.trim().slice(0, 26),
          cell.x + cell.w - 2.2,
          cell.y + 3.0,
          { align: 'right' }
        );
      }

      if (set.before?.dataUrl) {
        const fit = fitRectContain(
          set.before.width,
          set.before.height,
          layout.beforeBox.x,
          layout.beforeBox.y,
          layout.beforeBox.w,
          layout.beforeBox.h,
          'center'
        );
        try {
          doc.addImage(
            set.before.dataUrl,
            getImageFormat(set.before.dataUrl),
            fit.x,
            fit.y,
            fit.w,
            fit.h,
            undefined,
            'FAST'
          );
        } catch (err) {
          console.error('Failed to add before image to PDF:', err);
          drawPlaceholderBox(doc, layout.beforeBox, 'Image error');
        }
      } else {
        drawPlaceholderBox(doc, layout.beforeBox, 'No before photo');
      }

      if (set.after?.dataUrl) {
        const fit = fitRectContain(
          set.after.width,
          set.after.height,
          layout.afterBox.x,
          layout.afterBox.y,
          layout.afterBox.w,
          layout.afterBox.h,
          'center'
        );
        try {
          doc.addImage(
            set.after.dataUrl,
            getImageFormat(set.after.dataUrl),
            fit.x,
            fit.y,
            fit.w,
            fit.h,
            undefined,
            'FAST'
          );
        } catch (err) {
          console.error('Failed to add after image to PDF:', err);
          drawPlaceholderBox(doc, layout.afterBox, 'Image error');
        }
      } else {
        drawPlaceholderBox(doc, layout.afterBox, 'No after photo');
      }

      if (set.qr?.dataUrl) {
        const fit = fitRectContain(
          set.qr.width,
          set.qr.height,
          layout.qrBox.x,
          layout.qrBox.y,
          layout.qrBox.w,
          layout.qrBox.h,
          layout.placement === 'middle' ? 'bottom' : 'center'
        );
        try {
          doc.addImage(
            set.qr.dataUrl,
            getImageFormat(set.qr.dataUrl),
            fit.x,
            fit.y,
            fit.w,
            fit.h,
            undefined,
            'NONE'
          );
        } catch (err) {
          console.error('Failed to add QR image to PDF:', err);
          drawPlaceholderBox(doc, layout.qrBox, 'QR error');
        }
      }
    });
  });

  return doc;
}

export function buildPdfFileName(settings = {}) {
  const base = (settings.fileName || 'before-after-installation-report')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'before-after-report';
  const dateStr = new Date().toISOString().slice(0, 10);
  return `${base}-${dateStr}.pdf`;
}

export async function createPdfBlobUrl(sets, settings = {}) {
  const doc = await generateBeforeAfterPdf(sets, settings);
  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  const fileName = buildPdfFileName(settings);
  return { blob, url, fileName };
}

export async function downloadPdf(sets, settings = {}) {
  const { blob, url, fileName } = await createPdfBlobUrl(sets, settings);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { blob, fileName };
}
