import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Crop, Sparkles, RotateCw, RotateCcw, Check, Maximize2 } from 'lucide-react';
import {
  cropImageToRect,
  detectQrRectangle,
  rotateStoredImage
} from '../utils/imageProcessor.js';

const MIN_SIZE = 0.06;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Interactive touch- and mouse-friendly exact rectangle cropper for QR codes
 * and equipment barcode plates. Works seamlessly on iPhone, Android, tablet, and desktop.
 */
export default function QrCropModal({
  open,
  sourceImage, // { dataUrl, width, height, name }
  qualityPreset = 'balanced',
  onApply,
  onCancel
}) {
  const [workingImg, setWorkingImg] = useState(sourceImage);
  const [rect, setRect] = useState({ x: 0.06, y: 0.12, w: 0.88, h: 0.76 });
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('Drag the corners or edges to fit the exact QR/barcode rectangle.');

  const stageRef = useRef(null);
  const dragRef = useRef(null);

  useEffect(() => {
    if (!open || !sourceImage?.dataUrl) return;
    setWorkingImg(sourceImage);
    setRect({ x: 0, y: 0, w: 1, h: 1 });
    setHint('Drag the corners or edges to fit the exact QR/barcode rectangle.');

    // Automatically run rectangle detection once on open to give the user a smart starting crop
    let cancelled = false;
    detectQrRectangle(sourceImage.dataUrl)
      .then((detected) => {
        if (!cancelled && detected) {
          setRect(detected);
          setHint('Auto-detected rectangle. Adjust corners or edges for an exact fit.');
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [open, sourceImage]);

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onCancel]);

  const startDrag = useCallback((mode, e) => {
    if (!stageRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const bounds = stageRef.current.getBoundingClientRect();
    dragRef.current = {
      mode,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startRect: { ...rect },
      stageW: bounds.width,
      stageH: bounds.height
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }, [rect]);

  const onPointerMove = useCallback((e) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    e.preventDefault();

    const dx = (e.clientX - drag.startX) / drag.stageW;
    const dy = (e.clientY - drag.startY) / drag.stageH;
    const s = drag.startRect;
    let { x, y, w, h } = s;

    if (drag.mode === 'move') {
      x = clamp(s.x + dx, 0, 1 - s.w);
      y = clamp(s.y + dy, 0, 1 - s.h);
    } else {
      const hasW = drag.mode.includes('w');
      const hasE = drag.mode.includes('e');
      const hasN = drag.mode.includes('n');
      const hasS = drag.mode.includes('s');

      if (hasW) {
        const nextX = clamp(s.x + dx, 0, s.x + s.w - MIN_SIZE);
        w = s.w + (s.x - nextX);
        x = nextX;
      }
      if (hasE) {
        w = clamp(s.w + dx, MIN_SIZE, 1 - s.x);
      }
      if (hasN) {
        const nextY = clamp(s.y + dy, 0, s.y + s.h - MIN_SIZE);
        h = s.h + (s.y - nextY);
        y = nextY;
      }
      if (hasS) {
        h = clamp(s.h + dy, MIN_SIZE, 1 - s.y);
      }
    }

    setRect({ x, y, w, h });
  }, []);

  const endDrag = useCallback((e) => {
    if (dragRef.current && e.pointerId === dragRef.current.pointerId) {
      dragRef.current = null;
    }
  }, []);

  const handleAutoDetect = async () => {
    if (!workingImg?.dataUrl) return;
    setBusy(true);
    try {
      const detected = await detectQrRectangle(workingImg.dataUrl);
      if (detected) {
        setRect(detected);
        setHint('Auto-trimmed to detected plate. Fine-tune any edge if needed.');
      } else {
        setHint('Could not auto-detect edges clearly — drag corners manually to crop.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRotate = async () => {
    if (!workingImg?.dataUrl) return;
    setBusy(true);
    try {
      const rotated = await rotateStoredImage(workingImg, 0.92);
      setWorkingImg(rotated);
      setRect({ x: 0, y: 0, w: 1, h: 1 });
      setHint('Rotated 90°. Adjust rectangle to fit the QR/barcode plate.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = () => {
    setRect({ x: 0, y: 0, w: 1, h: 1 });
    setHint('Showing full image. Drag corners or edges to crop.');
  };

  const handleApplyCrop = async (useFull = false) => {
    if (!workingImg?.dataUrl) return;
    setBusy(true);
    try {
      const targetRect = useFull ? { x: 0, y: 0, w: 1, h: 1 } : rect;
      const cropped = await cropImageToRect(
        workingImg.dataUrl,
        targetRect,
        qualityPreset,
        workingImg.name || 'qr.jpg'
      );
      onApply(cropped);
    } finally {
      setBusy(false);
    }
  };

  if (!open || !workingImg?.dataUrl) return null;

  const cropPxW = Math.max(1, Math.round(rect.w * (workingImg.width || 0)));
  const cropPxH = Math.max(1, Math.round(rect.h * (workingImg.height || 0)));

  return (
    <div
      className="modal-backdrop crop-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Crop QR Code to Exact Rectangle"
    >
      <div className="crop-modal">
        <header className="crop-modal__header">
          <div className="crop-modal__title">
            <Crop size={18} />
            <div>
              <h2>Crop QR / Barcode Rectangle</h2>
              <p>{hint}</p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onCancel}
            aria-label="Cancel crop"
          >
            <X size={20} />
          </button>
        </header>

        <div className="crop-modal__toolbar">
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={busy}
            onClick={handleAutoDetect}
          >
            <Sparkles size={14} />
            <span>Auto-Trim</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={busy}
            onClick={handleRotate}
          >
            <RotateCw size={14} />
            <span>Rotate 90°</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={busy}
            onClick={handleReset}
          >
            <RotateCcw size={14} />
            <span>Reset</span>
          </button>
          <span className="crop-dims-badge">
            {cropPxW} × {cropPxH} px
          </span>
        </div>

        <div
          className="crop-modal__workspace"
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <div className="crop-stage" ref={stageRef}>
            <img
              src={workingImg.dataUrl}
              alt="QR code to crop"
              className="crop-stage__img"
              draggable={false}
            />

            {/* Dimmed outside masks */}
            <div
              className="crop-mask"
              style={{ left: 0, top: 0, width: '100%', height: `${rect.y * 100}%` }}
            />
            <div
              className="crop-mask"
              style={{
                left: 0,
                top: `${(rect.y + rect.h) * 100}%`,
                width: '100%',
                height: `${(1 - rect.y - rect.h) * 100}%`
              }}
            />
            <div
              className="crop-mask"
              style={{
                left: 0,
                top: `${rect.y * 100}%`,
                width: `${rect.x * 100}%`,
                height: `${rect.h * 100}%`
              }}
            />
            <div
              className="crop-mask"
              style={{
                left: `${(rect.x + rect.w) * 100}%`,
                top: `${rect.y * 100}%`,
                width: `${(1 - rect.x - rect.w) * 100}%`,
                height: `${rect.h * 100}%`
              }}
            />

            {/* Active draggable rectangle */}
            <div
              className="crop-box"
              style={{
                left: `${rect.x * 100}%`,
                top: `${rect.y * 100}%`,
                width: `${rect.w * 100}%`,
                height: `${rect.h * 100}%`
              }}
              onPointerDown={(e) => startDrag('move', e)}
            >
              {/* Subtle thirds grid */}
              <div className="crop-grid crop-grid--h1" />
              <div className="crop-grid crop-grid--h2" />
              <div className="crop-grid crop-grid--v1" />
              <div className="crop-grid crop-grid--v2" />

              {/* 4 corner handles */}
              <button
                type="button"
                className="crop-handle crop-handle--nw"
                aria-label="Drag top-left corner"
                onPointerDown={(e) => startDrag('nw', e)}
              />
              <button
                type="button"
                className="crop-handle crop-handle--ne"
                aria-label="Drag top-right corner"
                onPointerDown={(e) => startDrag('ne', e)}
              />
              <button
                type="button"
                className="crop-handle crop-handle--sw"
                aria-label="Drag bottom-left corner"
                onPointerDown={(e) => startDrag('sw', e)}
              />
              <button
                type="button"
                className="crop-handle crop-handle--se"
                aria-label="Drag bottom-right corner"
                onPointerDown={(e) => startDrag('se', e)}
              />

              {/* 4 edge handles for exact straight-side trimming */}
              <button
                type="button"
                className="crop-edge crop-edge--n"
                aria-label="Adjust top edge"
                onPointerDown={(e) => startDrag('n', e)}
              />
              <button
                type="button"
                className="crop-edge crop-edge--s"
                aria-label="Adjust bottom edge"
                onPointerDown={(e) => startDrag('s', e)}
              />
              <button
                type="button"
                className="crop-edge crop-edge--w"
                aria-label="Adjust left edge"
                onPointerDown={(e) => startDrag('w', e)}
              />
              <button
                type="button"
                className="crop-edge crop-edge--e"
                aria-label="Adjust right edge"
                onPointerDown={(e) => startDrag('e', e)}
              />
            </div>
          </div>
        </div>

        <footer className="crop-modal__footer">
          <button
            type="button"
            className="btn btn--ghost"
            disabled={busy}
            onClick={() => handleApplyCrop(true)}
          >
            <Maximize2 size={15} />
            <span>Use Full Image</span>
          </button>
          <div className="crop-modal__footer-right">
            <button
              type="button"
              className="btn btn--secondary"
              disabled={busy}
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={() => handleApplyCrop(false)}
            >
              <Check size={16} />
              <span>{busy ? 'Cropping…' : 'Apply Crop'}</span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
