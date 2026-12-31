import { blobToDataUrl, toDurableBlob } from './dbStorage.js';

const PRESET_CONFIG = {
  // Stores exact untouched uploaded photo (ideal for 5MB+ original photos in IndexedDB)
  original: {
    keepOriginal: true,
    photoMaxDim: null,
    photoQuality: 0.94,
    qrMaxDim: 1800,
    qrQuality: 0.94
  },
  // Sharp print-ready high resolution (~400-800 KB per 5MB photo)
  high: {
    keepOriginal: false,
    photoMaxDim: 1800,
    photoQuality: 0.86,
    qrMaxDim: 1400,
    qrQuality: 0.92
  },
  // Good balance for hundreds of sets (~180-350 KB per photo)
  balanced: {
    keepOriginal: false,
    photoMaxDim: 1280,
    photoQuality: 0.78,
    qrMaxDim: 1000,
    qrQuality: 0.88
  },
  // Smallest size for very large archives
  compact: {
    keepOriginal: false,
    photoMaxDim: 820,
    photoQuality: 0.68,
    qrMaxDim: 760,
    qrQuality: 0.82
  }
};

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('Could not decode image. Please select a valid JPG, PNG, or WebP photo.'));
    img.src = src;
  });
}

function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.88) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode image.'));
      },
      type,
      quality
    );
  });
}

function makeImageResult(blob, width, height, name) {
  return {
    dataUrl: URL.createObjectURL(blob),
    blob,
    width,
    height,
    sizeBytes: blob.size,
    name: name || 'image.jpg',
    type: blob.type || 'image/jpeg',
    isObjectUrl: true
  };
}

/**
 * Processes an uploaded photo into a binary Blob ready for high-capacity IndexedDB storage.
 * When `qualityPreset === 'original'`, stores the full 5MB+ original file untouched.
 */
export async function processImageFile(file, kind = 'photo', qualityPreset = 'high') {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Please upload an image file (JPG, PNG, WebP, or HEIC).');
  }

  const config = PRESET_CONFIG[qualityPreset] || PRESET_CONFIG.high;

  // Store original full-size binary Blob directly when preset is 'original'
  // Copy File bytes into a durable Blob so iOS Safari never invalidates camera/picker handles
  if (config.keepOriginal && kind === 'photo') {
    const durableBlob = await toDurableBlob(file, file.type || 'image/jpeg');
    const tempUrl = URL.createObjectURL(durableBlob);
    try {
      const img = await loadImage(tempUrl);
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      return makeImageResult(durableBlob, width, height, file.name || 'photo.jpg');
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
  }

  const maxDim = kind === 'qr' ? config.qrMaxDim : config.photoMaxDim;
  const quality = kind === 'qr' ? config.qrQuality : config.photoQuality;

  const tempUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(tempUrl);
    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;

    let targetWidth = srcWidth;
    let targetHeight = srcHeight;
    const largest = Math.max(srcWidth, srcHeight);
    if (maxDim && largest > maxDim) {
      const scale = maxDim / largest;
      targetWidth = Math.max(1, Math.round(srcWidth * scale));
      targetHeight = Math.max(1, Math.round(srcHeight * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    return makeImageResult(blob, targetWidth, targetHeight, file.name || `${kind}.jpg`);
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

/**
 * Rotates an already-stored image object by 90 degrees clockwise and returns a new Blob record.
 */
export async function rotateStoredImage(imageObj, quality = 0.9) {
  if (!imageObj?.dataUrl) return imageObj;
  const img = await loadImage(imageObj.dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalHeight || img.height;
  canvas.height = img.naturalWidth || img.width;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);

  const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
  return makeImageResult(blob, canvas.width, canvas.height, imageObj.name || 'image.jpg');
}

/**
 * Loads a raw image file at crisp working resolution for interactive QR rectangle cropping.
 */
export async function loadImageForCropping(file, maxWorkingDim = 2000) {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Please upload an image file (JPG, PNG, WebP, or HEIC).');
  }
  const tempUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(tempUrl);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;

    let w = srcW;
    let h = srcH;
    const largest = Math.max(srcW, srcH);
    if (largest > maxWorkingDim) {
      const scale = maxWorkingDim / largest;
      w = Math.max(1, Math.round(srcW * scale));
      h = Math.max(1, Math.round(srcH * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);

    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.94);
    return makeImageResult(blob, w, h, file.name || 'qr.jpg');
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

/**
 * Crops an image URL/dataUrl to the exact normalized rectangle { x, y, w, h } in [0..1]
 * and returns a crisp binary Blob optimized for IndexedDB & enlarged PDF printing.
 */
export async function cropImageToRect(
  srcUrl,
  rect,
  qualityPreset = 'high',
  name = 'qr.jpg'
) {
  const config = PRESET_CONFIG[qualityPreset] || PRESET_CONFIG.high;
  const img = await loadImage(srcUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const sx = Math.max(0, Math.min(srcW - 1, Math.round(rect.x * srcW)));
  const sy = Math.max(0, Math.min(srcH - 1, Math.round(rect.y * srcH)));
  const sw = Math.max(1, Math.min(srcW - sx, Math.round(rect.w * srcW)));
  const sh = Math.max(1, Math.min(srcH - sy, Math.round(rect.h * srcH)));

  let outW = sw;
  let outH = sh;
  const largest = Math.max(sw, sh);
  if (config.qrMaxDim && largest > config.qrMaxDim) {
    const scale = config.qrMaxDim / largest;
    outW = Math.max(1, Math.round(sw * scale));
    outH = Math.max(1, Math.round(sh * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  const blob = await canvasToBlob(canvas, 'image/jpeg', config.qrQuality);
  return makeImageResult(blob, outW, outH, name);
}

/**
 * Estimates a tight rectangular bounding box around a QR code or dark equipment
 * barcode plate against its surrounding background.
 */
export async function detectQrRectangle(srcUrl) {
  const img = await loadImage(srcUrl);
  const maxSample = 260;
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const scale = Math.min(1, maxSample / Math.max(srcW, srcH));
  const w = Math.max(20, Math.round(srcW * scale));
  const h = Math.max(20, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  const borderX = Math.max(2, Math.round(w * 0.04));
  const borderY = Math.max(2, Math.round(h * 0.04));
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (x < borderX || x >= w - borderX || y < borderY || y >= h - borderY) {
        const idx = (y * w + x) * 4;
        rSum += data[idx];
        gSum += data[idx + 1];
        bSum += data[idx + 2];
        count += 1;
      }
    }
  }
  const bgR = rSum / count;
  const bgG = gSum / count;
  const bgB = bSum / count;

  const rowHits = new Float32Array(h);
  const colHits = new Float32Array(w);
  const colorThreshold = 34;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      const dist = Math.hypot(data[idx] - bgR, data[idx + 1] - bgG, data[idx + 2] - bgB);
      if (dist > colorThreshold) {
        rowHits[y] += 1;
        colHits[x] += 1;
      }
    }
  }

  const minRow = w * 0.08;
  const minCol = h * 0.08;

  let top = 0;
  while (top < h - 1 && rowHits[top] < minRow) top += 1;
  let bottom = h - 1;
  while (bottom > top && rowHits[bottom] < minRow) bottom -= 1;

  let left = 0;
  while (left < w - 1 && colHits[left] < minCol) left += 1;
  let right = w - 1;
  while (right > left && colHits[right] < minCol) right -= 1;

  const padX = Math.max(2, Math.round((right - left) * 0.02));
  const padY = Math.max(2, Math.round((bottom - top) * 0.025));
  left = Math.max(0, left - padX);
  top = Math.max(0, top - padY);
  right = Math.min(w - 1, right + padX);
  bottom = Math.min(h - 1, bottom + padY);

  const normW = (right - left + 1) / w;
  const normH = (bottom - top + 1) / h;

  if (normW < 0.14 || normH < 0.10 || (normW > 0.96 && normH > 0.96)) {
    return null;
  }

  return {
    x: left / w,
    y: top / h,
    w: normW,
    h: normH
  };
}

/**
 * Converts a stored Blob / objectURL / dataURL image into a crisp print-ready
 * JPEG data URL sized specifically for A4 PDF pages so even 5MB+ original photos
 * export fast without running out of memory on mobile devices.
 */
export async function prepareImageForPdf(imageObj, kind = 'photo') {
  if (!imageObj) return null;
  if (imageObj.dataUrl?.startsWith('data:')) {
    return {
      dataUrl: imageObj.dataUrl,
      width: imageObj.width,
      height: imageObj.height
    };
  }

  const maxDim = kind === 'qr' ? 1200 : 1400;
  const quality = kind === 'qr' ? 0.9 : 0.84;
  const src = imageObj.dataUrl || (imageObj.blob ? await blobToDataUrl(imageObj.blob) : null);
  if (!src) return null;

  const img = await loadImage(src);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  // If the stored JPEG blob is already small and within PDF dimension limits, pass directly
  if (
    imageObj.blob &&
    (imageObj.blob.type === 'image/jpeg' || imageObj.blob.type === 'image/jpg') &&
    Math.max(srcW, srcH) <= maxDim &&
    imageObj.blob.size <= 1.2 * 1024 * 1024
  ) {
    return {
      dataUrl: await blobToDataUrl(imageObj.blob),
      width: srcW,
      height: srcH
    };
  }

  let w = srcW;
  let h = srcH;
  const largest = Math.max(srcW, srcH);
  if (largest > maxDim) {
    const scale = maxDim / largest;
    w = Math.max(1, Math.round(srcW * scale));
    h = Math.max(1, Math.round(srcH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  return {
    dataUrl: canvas.toDataURL('image/jpeg', quality),
    width: w,
    height: h
  };
}

// Keep unused read helper exported if needed by callers
export { readFileAsDataUrl };
