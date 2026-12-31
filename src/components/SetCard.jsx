import { ArrowUp, ArrowDown, Copy, Trash2, CheckCircle2, AlertCircle } from 'lucide-react';
import UploadSlot from './UploadSlot.jsx';
import { resolveQrPlacement } from '../utils/pdfLayout.js';

export default function SetCard({
  set,
  index,
  total,
  busyField,
  onUploadField,
  onCropField,
  onRotateField,
  onClearField,
  onUpdateMeta,
  onMove,
  onDuplicate,
  onDelete,
  onPreviewImage
}) {
  const isComplete = Boolean(set.before?.dataUrl && set.after?.dataUrl && set.qr?.dataUrl);
  const effectivePlacement = resolveQrPlacement(set);
  const pageNumber = Math.floor(index / 10) + 1;
  const slotOnPage = (index % 10) + 1;

  return (
    <article className={`set-card ${isComplete ? 'is-complete' : ''}`}>
      <div className="set-card__top">
        <div className="set-card__identity">
          <span className="set-card__number">Set #{index + 1}</span>
          <span className="set-card__page-tag">
            Page {pageNumber} · Box {slotOnPage}
          </span>
          {isComplete ? (
            <span className="status-pill status-pill--done">
              <CheckCircle2 size={13} />
              Ready
            </span>
          ) : (
            <span className="status-pill status-pill--pending">
              <AlertCircle size={13} />
              Incomplete
            </span>
          )}
        </div>

        <div className="set-card__controls">
          <button
            type="button"
            className="icon-btn"
            disabled={index === 0}
            onClick={() => onMove(set.id, -1)}
            title="Move earlier"
            aria-label={`Move set ${index + 1} up`}
          >
            <ArrowUp size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={index === total - 1}
            onClick={() => onMove(set.id, 1)}
            title="Move later"
            aria-label={`Move set ${index + 1} down`}
          >
            <ArrowDown size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onDuplicate(set.id)}
            title="Duplicate set"
            aria-label={`Duplicate set ${index + 1}`}
          >
            <Copy size={15} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn--danger"
            onClick={() => onDelete(set.id)}
            title="Delete set"
            aria-label={`Delete set ${index + 1}`}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      {/* The 3 required upload fields */}
      <div className="set-card__fields">
        <div className="set-card__pair">
          <UploadSlot
            label="Before Photo"
            hint="Snap or upload before view"
            kind="photo"
            value={set.before}
            busy={busyField === 'before'}
            onUploadFile={(file) => onUploadField(set.id, 'before', file)}
            onRotate={() => onRotateField(set.id, 'before')}
            onClear={() => onClearField(set.id, 'before')}
            onPreview={onPreviewImage}
          />
          <UploadSlot
            label="After Photo"
            hint="Snap or upload after view"
            kind="photo"
            value={set.after}
            busy={busyField === 'after'}
            onUploadFile={(file) => onUploadField(set.id, 'after', file)}
            onRotate={() => onRotateField(set.id, 'after')}
            onClear={() => onClearField(set.id, 'after')}
            onPreview={onPreviewImage}
          />
        </div>

        <UploadSlot
          label="QR Code / Equipment Tag"
          hint="Upload barcode plate or QR code image (auto-opens exact rectangle crop)"
          kind="qr"
          value={set.qr}
          busy={busyField === 'qr'}
          onUploadFile={(file) => onUploadField(set.id, 'qr', file)}
          onCrop={() => onCropField(set.id, 'qr')}
          onRotate={() => onRotateField(set.id, 'qr')}
          onClear={() => onClearField(set.id, 'qr')}
          onPreview={onPreviewImage}
        />
      </div>

      {/* Optional compact controls mirroring PDF layout */}
      <div className="set-card__footer">
        <div className="placement-control">
          <span className="placement-control__label">QR Position in PDF:</span>
          <div className="segmented" role="group" aria-label="QR code position in PDF">
            {[
              { id: 'auto', text: `Auto (${effectivePlacement === 'middle' ? 'Middle' : 'Below'})` },
              { id: 'middle', text: 'Middle' },
              { id: 'bottom', text: 'Below' }
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`segmented__btn ${(set.qrPlacement || 'auto') === opt.id ? 'is-active' : ''}`}
                onClick={() => onUpdateMeta(set.id, { qrPlacement: opt.id })}
              >
                {opt.text}
              </button>
            ))}
          </div>
        </div>

        <input
          type="text"
          className="set-label-input"
          value={set.label || ''}
          maxLength={32}
          placeholder="Optional note / ID (e.g. EQ-01)"
          onChange={(e) => onUpdateMeta(set.id, { label: e.target.value })}
          aria-label={`Optional label for set ${index + 1}`}
        />
      </div>
    </article>
  );
}
