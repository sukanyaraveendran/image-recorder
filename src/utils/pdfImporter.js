import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  A4_WIDTH_MM,
  A4_HEIGHT_MM,
  SETS_PER_PAGE,
  getGridMetrics,
  getCellBounds,
  getCellInnerLayout
} from './pdfLayout.js';
import { decodePdfMetadata } from './pdfGenerator.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function getPdfObject(objs, name, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`Timed out reading PDF image resource: ${name}`));
      }
    }, timeoutMs);

    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (val) resolve(val);
      else reject(new Error(`Empty PDF image resource: ${name}`));
    };

    try {
      if (objs.has(name)) {
        finish(objs.get(name));
        return;
      }
      objs.get(name, finish);
    } catch (err) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    }
  });
}

function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.92) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode extracted PDF image.'));
      },
      type,
      quality
    );
  });
}

function rawImageDataToCanvas(imgObj) {
  const { width, height, data, kind } = imgObj;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Direct bitmap / image / canvas source (common in pdfjs-dist v4+)
  if (imgObj.bitmap) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(imgObj.bitmap, 0, 0, width, height);
    return canvas;
  }

  if (typeof HTMLImageElement !== 'undefined' && imgObj instanceof HTMLImageElement) {
    canvas.width = imgObj.naturalWidth || imgObj.width;
    canvas.height = imgObj.naturalHeight || imgObj.height;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imgObj, 0, 0);
    return canvas;
  }

  if (typeof HTMLCanvasElement !== 'undefined' && imgObj instanceof HTMLCanvasElement) {
    return imgObj;
  }

  if (!data || !width || !height) {
    throw new Error('Unsupported PDF image format.');
  }

  const rgba = new Uint8ClampedArray(width * height * 4);
  if (kind === pdfjsLib.ImageKind.RGBA_32BPP || data.length === width * height * 4) {
    rgba.set(data);
  } else if (kind === pdfjsLib.ImageKind.RGB_24BPP || data.length === width * height * 3) {
    let src = 0;
    for (let dst = 0; dst < rgba.length; dst += 4) {
      rgba[dst] = data[src];
      rgba[dst + 1] = data[src + 1];
      rgba[dst + 2] = data[src + 2];
      rgba[dst + 3] = 255;
      src += 3;
    }
  } else if (kind === pdfjsLib.ImageKind.GRAYSCALE_1BPP) {
    const rowBytes = Math.ceil(width / 8);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const byte = data[y * rowBytes + (x >> 3)];
        const bit = (byte >> (7 - (x & 7))) & 1;
        const v = bit ? 255 : 0;
        const dst = (y * width + x) * 4;
        rgba[dst] = v;
        rgba[dst + 1] = v;
        rgba[dst + 2] = v;
        rgba[dst + 3] = 255;
      }
    }
  } else {
    throw new Error(`Unsupported PDF image kind: ${kind}`);
  }

  const imageData = new ImageData(rgba, width, height);
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

async function pdfImageObjToRecord(imgObj, name) {
  const canvas = rawImageDataToCanvas(imgObj);
  const blob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
  return {
    dataUrl: URL.createObjectURL(blob),
    blob,
    width: canvas.width,
    height: canvas.height,
    sizeBytes: blob.size,
    name,
    type: 'image/jpeg',
    isObjectUrl: true
  };
}

async function cropRectFromRenderedPage(renderedCanvas, rectMm, name) {
  const scaleX = renderedCanvas.width / A4_WIDTH_MM;
  const scaleY = renderedCanvas.height / A4_HEIGHT_MM;
  const sx = Math.max(0, Math.round(rectMm.x * scaleX));
  const sy = Math.max(0, Math.round(rectMm.y * scaleY));
  const sw = Math.max(1, Math.min(renderedCanvas.width - sx, Math.round(rectMm.w * scaleX)));
  const sh = Math.max(1, Math.min(renderedCanvas.height - sy, Math.round(rectMm.h * scaleY)));

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(renderedCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  const blob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
  return {
    dataUrl: URL.createObjectURL(blob),
    blob,
    width: sw,
    height: sh,
    sizeBytes: blob.size,
    name,
    type: 'image/jpeg',
    isObjectUrl: true
  };
}

function getRectMmFromCtm(ctm, viewport) {
  const m = pdfjsLib.Util.transform(viewport.transform, ctm);
  const xs = [m[4], m[0] + m[4], m[2] + m[4], m[0] + m[2] + m[4]];
  const ys = [m[5], m[1] + m[5], m[3] + m[5], m[1] + m[3] + m[5]];

  const pxToMmX = A4_WIDTH_MM / viewport.width;
  const pxToMmY = A4_HEIGHT_MM / viewport.height;

  const minX = Math.min(...xs) * pxToMmX;
  const maxX = Math.max(...xs) * pxToMmX;
  const minY = Math.min(...ys) * pxToMmY;
  const maxY = Math.max(...ys) * pxToMmY;

  return {
    x: minX,
    y: minY,
    w: maxX - minX,
    h: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2
  };
}

function findCellIndexForPoint(cx, cy, toleranceMm = 2.0) {
  for (let i = 0; i < SETS_PER_PAGE; i += 1) {
    const cell = getCellBounds(i);
    if (
      cx >= cell.x - toleranceMm &&
      cx <= cell.x + cell.w + toleranceMm &&
      cy >= cell.y - toleranceMm &&
      cy <= cell.y + cell.h + toleranceMm
    ) {
      return i;
    }
  }
  return -1;
}

function extractTextItemsMm(textContent, viewport) {
  const pxToMmX = A4_WIDTH_MM / viewport.width;
  const pxToMmY = A4_HEIGHT_MM / viewport.height;

  return (textContent.items || [])
    .filter((item) => typeof item?.str === 'string' && item.str.trim().length > 0)
    .map((item) => {
      const m = pdfjsLib.Util.transform(viewport.transform, item.transform);
      return {
        str: item.str.trim(),
        x: m[4] * pxToMmX,
        y: m[5] * pxToMmY
      };
    });
}

function joinSortedTexts(items) {
  return items
    .slice()
    .sort((a, b) => (Math.abs(a.y - b.y) > 1.5 ? a.y - b.y : a.x - b.x))
    .map((t) => t.str)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/**
 * Maps images inside a single cell to { before, after, qr, qrPlacement }.
 */
function assignCellImages(cell, items, cellMeta = null) {
  const result = {
    before: null,
    after: null,
    qr: null,
    qrPlacement: cellMeta?.qrPlacement || 'auto'
  };

  if (!items.length) return result;

  // When embedded metadata tells us exact placement & which slots existed,
  // match each image to the closest expected box center from pdfLayout.js.
  if (cellMeta) {
    const expectedSlots = [];
    const layout = getCellInnerLayout(cell, {
      qrPlacement: cellMeta.resolvedPlacement,
      qr: cellMeta.hasQr ? { dataUrl: '1' } : null
    });
    if (cellMeta.hasBefore) {
      expectedSlots.push({
        field: 'before',
        cx: layout.beforeBox.x + layout.beforeBox.w / 2,
        cy: layout.beforeBox.y + layout.beforeBox.h / 2
      });
    }
    if (cellMeta.hasAfter) {
      expectedSlots.push({
        field: 'after',
        cx: layout.afterBox.x + layout.afterBox.w / 2,
        cy: layout.afterBox.y + layout.afterBox.h / 2
      });
    }
    if (cellMeta.hasQr) {
      expectedSlots.push({
        field: 'qr',
        cx: layout.qrBox.x + layout.qrBox.w / 2,
        cy: layout.qrBox.y + layout.qrBox.h / 2
      });
    }

    if (expectedSlots.length > 0 && expectedSlots.length >= items.length) {
      const usedSlots = new Set();
      const pairs = [];
      items.forEach((item, itemIdx) => {
        expectedSlots.forEach((slot) => {
          pairs.push({
            itemIdx,
            field: slot.field,
            dist: distance(item.rect.cx, item.rect.cy, slot.cx, slot.cy)
          });
        });
      });
      pairs.sort((a, b) => a.dist - b.dist);
      const usedItems = new Set();
      for (const p of pairs) {
        if (usedItems.has(p.itemIdx) || usedSlots.has(p.field)) continue;
        result[p.field] = items[p.itemIdx].record;
        usedItems.add(p.itemIdx);
        usedSlots.add(p.field);
      }
      return result;
    }
  }

  // Geometric fallback for older PDFs (without embedded metadata)
  const withRel = items.map((item) => ({
    ...item,
    rx: (item.rect.cx - cell.x) / cell.w,
    ry: (item.rect.cy - cell.y) / cell.h,
    distFromCenterX: Math.abs((item.rect.cx - cell.x) / cell.w - 0.5)
  }));

  if (withRel.length >= 3) {
    // Take the 3 largest images in case of stray artifacts
    const top3 = withRel
      .slice()
      .sort((a, b) => b.rect.w * b.rect.h - a.rect.w * a.rect.h)
      .slice(0, 3);

    // QR plate is always centered horizontally around rx = 0.5
    top3.sort((a, b) => a.distFromCenterX - b.distFromCenterX);
    const qrItem = top3[0];
    const photos = top3.slice(1).sort((a, b) => a.rect.cx - b.rect.cx);

    result.qr = qrItem.record;
    result.before = photos[0].record;
    result.after = photos[1].record;

    // Detect 'middle' vs 'bottom' QR placement from vertical overlap with photos
    const photoBottom = Math.max(
      photos[0].rect.y + photos[0].rect.h,
      photos[1].rect.y + photos[1].rect.h
    );
    const overlap = Math.max(0, Math.min(photoBottom, qrItem.rect.y + qrItem.rect.h) - qrItem.rect.y);
    const overlapRatio = qrItem.rect.h > 0 ? overlap / qrItem.rect.h : 0;
    result.qrPlacement = overlapRatio > 0.2 ? 'middle' : 'bottom';
    return result;
  }

  if (withRel.length === 2) {
    const [a, b] = withRel.slice().sort((p, q) => p.rect.cx - q.rect.cx);
    const aIsQr = a.distFromCenterX < 0.1 && a.ry > 0.6;
    const bIsQr = b.distFromCenterX < 0.1 && b.ry > 0.6;

    if (aIsQr && !bIsQr) {
      result.qr = a.record;
      result.after = b.record;
    } else if (bIsQr && !aIsQr) {
      result.qr = b.record;
      result.before = a.record;
    } else {
      result.before = a.record;
      result.after = b.record;
    }
    return result;
  }

  // Single image in cell
  const single = withRel[0];
  if (single.distFromCenterX < 0.1 && single.ry > 0.6) {
    result.qr = single.record;
  } else if (single.rx < 0.5) {
    result.before = single.record;
  } else {
    result.after = single.record;
  }
  return result;
}

/**
 * Parses a previously generated Before & After PDF file in the browser,
 * extracting embedded images (before / after / QR), labels, title, and layout settings.
 */
export async function importBeforeAfterPdf(file) {
  if (!file) {
    throw new Error('No PDF file selected.');
  }
  const isPdf =
    file.type === 'application/pdf' ||
    file.name?.toLowerCase().endsWith('.pdf');
  if (!isPdf) {
    throw new Error('Please select a valid .pdf file.');
  }

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useSystemFonts: true
  });
  const pdfDoc = await loadingTask.promise;

  const createdRecords = [];
  const cleanupOnError = () => {
    createdRecords.forEach((rec) => {
      if (rec?.isObjectUrl && rec?.dataUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(rec.dataUrl);
      }
    });
  };

  try {
    // 1. Check embedded lightweight metadata first (for PDFs generated by this app)
    let embeddedMeta = null;
    try {
      const pdfMeta = await pdfDoc.getMetadata();
      const subject = pdfMeta?.info?.Subject || '';
      embeddedMeta = decodePdfMetadata(subject);
      if (!embeddedMeta && pdfMeta?.metadata?.get) {
        const desc = pdfMeta.metadata.get('dc:description');
        if (typeof desc === 'string') {
          embeddedMeta = decodePdfMetadata(desc);
        }
      }
    } catch {
      embeddedMeta = null;
    }

    const { gridTop } = getGridMetrics();
    let detectedTitle = embeddedMeta?.reportTitle || '';
    let detectedPageNumbers = embeddedMeta ? embeddedMeta.showPageNumbers : false;
    const detectedBorders = embeddedMeta ? embeddedMeta.showSetBorders : true;
    const defaultFileName =
      embeddedMeta?.fileName ||
      file.name.replace(/\.pdf$/i, '').replace(/-\d{4}-\d{2}-\d{2}$/, '') ||
      'before-after-installation-report';

    const allSets = [];
    let totalImageCount = 0;

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });

      // Read text items for title / page numbers / per-cell label fallback
      const textContent = await page.getTextContent();
      const textItems = extractTextItemsMm(textContent, viewport);

      if (pageNum === 1 && !detectedTitle) {
        const bannerTexts = textItems.filter((t) => t.y < gridTop && t.x < 180);
        if (bannerTexts.length > 0) {
          detectedTitle = joinSortedTexts(bannerTexts);
        }
      }

      if (!embeddedMeta && !detectedPageNumbers) {
        const hasPageNumText = textItems.some(
          (t) => t.y < gridTop && t.x > 135 && /^page\s+\d+\s+of\s+\d+$/i.test(t.str)
        );
        if (hasPageNumText) detectedPageNumbers = true;
      }

      // Extract image draw operations and their exact millimeter bounding boxes
      const opList = await page.getOperatorList();
      const { OPS } = pdfjsLib;
      const ctmStack = [];
      let ctm = [1, 0, 0, 1, 0, 0];

      const imageDrawCalls = [];
      for (let i = 0; i < opList.fnArray.length; i += 1) {
        const fn = opList.fnArray[i];
        const args = opList.argsArray[i];

        if (fn === OPS.save) {
          ctmStack.push(ctm.slice());
        } else if (fn === OPS.restore) {
          ctm = ctmStack.pop() || [1, 0, 0, 1, 0, 0];
        } else if (fn === OPS.transform) {
          ctm = pdfjsLib.Util.transform(ctm, args);
        } else if (
          fn === OPS.paintImageXObject ||
          fn === OPS.paintImageXObjectRepeat ||
          fn === OPS.paintInlineImageXObject
        ) {
          const rect = getRectMmFromCtm(ctm, viewport);
          // Skip tiny decorative marks or full-page background images
          if (rect.w < 4 || rect.h < 4) continue;
          if (rect.w > 202 && rect.h > 285) continue;

          const cellIdx = findCellIndexForPoint(rect.cx, rect.cy);
          if (cellIdx < 0) continue;

          imageDrawCalls.push({
            fn,
            arg: args?.[0],
            rect,
            cellIdx
          });
        }
      }

      // Lazily render page only if an image XObject fails direct extraction
      let fallbackRenderedCanvas = null;
      const ensureFallbackCanvas = async () => {
        if (fallbackRenderedCanvas) return fallbackRenderedCanvas;
        const scale = 3.0;
        const renderViewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(renderViewport.width);
        canvas.height = Math.round(renderViewport.height);
        const ctx = canvas.getContext('2d');
        await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;
        fallbackRenderedCanvas = canvas;
        return canvas;
      };

      const cellImageBuckets = Array.from({ length: SETS_PER_PAGE }, () => []);

      for (let idx = 0; idx < imageDrawCalls.length; idx += 1) {
        const call = imageDrawCalls[idx];
        const imgName = `pdf-p${pageNum}-c${call.cellIdx + 1}-${idx + 1}.jpg`;
        let record = null;

        try {
          if (call.fn === OPS.paintInlineImageXObject && call.arg) {
            record = await pdfImageObjToRecord(call.arg, imgName);
          } else if (typeof call.arg === 'string') {
            const store = call.arg.startsWith('g_') ? page.commonObjs : page.objs;
            const imgObj = await getPdfObject(store, call.arg);
            record = await pdfImageObjToRecord(imgObj, imgName);
          }
        } catch {
          // Fall back to crisp region crop from rendered page
          const rendered = await ensureFallbackCanvas();
          record = await cropRectFromRenderedPage(rendered, call.rect, imgName);
        }

        if (record) {
          createdRecords.push(record);
          cellImageBuckets[call.cellIdx].push({
            rect: call.rect,
            record
          });
          totalImageCount += 1;
        }
      }

      // Build sets for this page
      for (let cellIdx = 0; cellIdx < SETS_PER_PAGE; cellIdx += 1) {
        const globalIdx = (pageNum - 1) * SETS_PER_PAGE + cellIdx;
        const cellMeta = embeddedMeta?.sets?.[globalIdx] || null;
        const cell = getCellBounds(cellIdx);

        // Extract label from embedded metadata or top-right cell text
        let label = cellMeta?.label || '';
        if (!label) {
          const labelItems = textItems.filter(
            (t) =>
              t.x >= cell.x + cell.w * 0.45 &&
              t.x <= cell.x + cell.w + 1 &&
              t.y >= cell.y - 1 &&
              t.y <= cell.y + 6.5 &&
              !/^(before|after)$/i.test(t.str)
          );
          if (labelItems.length > 0) {
            label = joinSortedTexts(labelItems).slice(0, 32);
          }
        }

        const assigned = assignCellImages(cell, cellImageBuckets[cellIdx], cellMeta);

        allSets.push({
          id: `set_imp_${Date.now()}_${globalIdx}_${Math.random().toString(36).slice(2, 7)}`,
          label,
          qrPlacement: assigned.qrPlacement,
          before: assigned.before,
          after: assigned.after,
          qr: assigned.qr,
          createdAt: Date.now() + globalIdx
        });
      }

      page.cleanup();
    }

    // Trim trailing completely empty sets (respecting embedded count when present)
    let trimmedSets;
    if (embeddedMeta && embeddedMeta.sets.length > 0) {
      trimmedSets = allSets.slice(0, embeddedMeta.sets.length);
    } else {
      let lastNonEmpty = -1;
      for (let i = allSets.length - 1; i >= 0; i -= 1) {
        const s = allSets[i];
        if (s.before || s.after || s.qr || s.label?.trim()) {
          lastNonEmpty = i;
          break;
        }
      }
      trimmedSets = lastNonEmpty >= 0 ? allSets.slice(0, lastNonEmpty + 1) : [];
    }

    if (trimmedSets.length === 0 || (totalImageCount === 0 && !embeddedMeta)) {
      cleanupOnError();
      throw new Error(
        'Could not find any Before & After sets in this PDF. Make sure you upload a PDF generated by this app.'
      );
    }

    return {
      sets: trimmedSets,
      meta: {
        source: embeddedMeta ? 'embedded' : 'layout',
        reportTitle: detectedTitle || 'BEFORE & AFTER VIEW',
        fileName: defaultFileName,
        showPageNumbers: detectedPageNumbers,
        showSetBorders: detectedBorders,
        pageCount: pdfDoc.numPages,
        setCount: trimmedSets.length,
        imageCount: totalImageCount
      }
    };
  } catch (err) {
    cleanupOnError();
    throw err;
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}
