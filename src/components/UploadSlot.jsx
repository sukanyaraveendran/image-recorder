import { useRef, useState } from 'react';
import { Camera, Upload, RotateCw, Trash2, ZoomIn, Loader2, Crop } from 'lucide-react';
import { formatBytes } from '../utils/storage.js';

export default function UploadSlot({
  label,
  hint,
  kind = 'photo',
  value,
  busy = false,
  onUploadFile,
  onCrop,
  onRotate,
  onClear,
  onPreview
}) {
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (fileList) => {
    const file = fileList?.[0];
    if (file) {
      onUploadFile(file);
    }
  };

  const onDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    handleFiles(e.dataTransfer?.files);
  };

  const onDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const onDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  return (
    <div
      className={`upload-slot ${kind === 'qr' ? 'upload-slot--qr' : ''} ${value ? 'has-image' : ''} ${isDragging ? 'is-dragging' : ''}`}
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
    >
      <div className="upload-slot__header">
        <span className="upload-slot__label">{label}</span>
        {value?.sizeBytes ? (
          <span className="upload-slot__meta">{formatBytes(value.sizeBytes)}</span>
        ) : (
          <span className="upload-slot__meta upload-slot__meta--muted">Required</span>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {busy ? (
        <div className="upload-slot__empty upload-slot__empty--busy">
          <Loader2 className="spin" size={22} />
          <span>Optimizing image…</span>
        </div>
      ) : value?.dataUrl ? (
        <div className="upload-slot__preview-wrap">
          <button
            type="button"
            className="upload-slot__image-btn"
            onClick={() => onPreview?.(value, label)}
            title="Tap to view full size"
          >
            <img src={value.dataUrl} alt={label} className="upload-slot__img" />
            <span className="upload-slot__zoom-badge">
              <ZoomIn size={13} />
            </span>
          </button>

          <div className="upload-slot__actions">
            <button
              type="button"
              className="slot-action-btn"
              onClick={() => cameraInputRef.current?.click()}
              title="Retake with camera"
              aria-label={`Retake ${label} with camera`}
            >
              <Camera size={14} />
              <span>Camera</span>
            </button>
            <button
              type="button"
              className="slot-action-btn"
              onClick={() => fileInputRef.current?.click()}
              title="Replace from device"
              aria-label={`Replace ${label} from device`}
            >
              <Upload size={14} />
              <span>Replace</span>
            </button>
            {onCrop && (
              <button
                type="button"
                className="slot-action-btn slot-action-btn--crop"
                onClick={onCrop}
                title="Crop to exact rectangle"
                aria-label={`Crop ${label} to exact rectangle`}
              >
                <Crop size={14} />
                <span>Crop</span>
              </button>
            )}
            <button
              type="button"
              className="slot-action-btn slot-action-btn--icon"
              onClick={onRotate}
              title="Rotate 90°"
              aria-label={`Rotate ${label} 90 degrees`}
            >
              <RotateCw size={14} />
            </button>
            <button
              type="button"
              className="slot-action-btn slot-action-btn--icon slot-action-btn--danger"
              onClick={onClear}
              title="Remove image"
              aria-label={`Remove ${label}`}
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      ) : (
        <div className="upload-slot__empty">
          <p className="upload-slot__hint">{hint}</p>
          <div className="upload-slot__btn-row">
            <button
              type="button"
              className="btn-slot btn-slot--primary"
              onClick={() => cameraInputRef.current?.click()}
            >
              <Camera size={15} />
              <span>Camera</span>
            </button>
            <button
              type="button"
              className="btn-slot"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} />
              <span>Upload</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
