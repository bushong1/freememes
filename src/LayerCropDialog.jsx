import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { clamp, cropFromDrag } from './engine';
import { Field, IconButton } from './editor-controls';
import CropOutline from './CropOutline';

export default function LayerCropDialog({ source, initialCrop, onApply, onClose }) {
  const preview = useRef(null);
  const surface = useRef(null);
  const drag = useRef(null);
  const { width, height } = source;
  const full = { x: 0, y: 0, width, height };
  const minWidth = Math.min(16, width), minHeight = Math.min(16, height);
  const [crop, setCrop] = useState(initialCrop ?? full);
  const [fieldDraft, setFieldDraft] = useState(null);
  const fields = [
    ['x', 'Left', 0, width - crop.width],
    ['y', 'Top', 0, height - crop.height],
    ['width', 'Width', minWidth, width - crop.x],
    ['height', 'Height', minHeight, height - crop.y],
  ];
  useEffect(() => {
    const previousFocus = document.activeElement;
    preview.current.getContext('2d').drawImage(source, 0, 0, preview.current.width, preview.current.height);
    surface.current.focus({ preventScroll: true });
    return () => previousFocus?.focus({ preventScroll: true });
  }, [source]);

  function start(e, handle) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setFieldDraft(null);
    const target = surface.current;
    const rect = target.getBoundingClientRect();
    target.setPointerCapture(e.pointerId);
    drag.current = { handle, crop, id: e.pointerId, x: e.clientX, y: e.clientY, scaleX: width / rect.width, scaleY: height / rect.height };
  }

  function move(e) {
    const held = drag.current;
    if (!held || held.id !== e.pointerId) return;
    setCrop(cropFromDrag(held.crop, full, held.handle, (e.clientX - held.x) * held.scaleX, (e.clientY - held.y) * held.scaleY));
  }

  function end(e) {
    if (drag.current?.id === e.pointerId) drag.current = null;
  }

  function editField(key, value, min, max, done = false) {
    const number = Math.round(Number(value));
    if (value !== '' && Number.isFinite(number) && (done || (number >= min && number <= max))) {
      setCrop(current => ({ ...current, [key]: clamp(number, min, max) }));
    }
    setFieldDraft(done ? null : { key, value });
  }

  const previewScale = Math.min(1, 1000 / Math.max(width, height));
  const displayWidth = Math.min(100, width / height * 78);
  return <div className="modal-backdrop" onClick={onClose}>
    <section className="modal layer-crop-modal" role="dialog" aria-modal="true" aria-labelledby="layer-crop-title"
      onClick={e => e.stopPropagation()}>
      <IconButton icon={X} label="Close dialog" className="modal-close" onClick={onClose} />
      <h2 id="layer-crop-title">Crop image layer</h2>
      <p>Drag the handles or enter crop dimensions in pixels.</p>
      <div className="layer-crop-stage">
        <div className="layer-crop-surface" ref={surface} tabIndex={-1} style={{ width: `${displayWidth}%`, aspectRatio: `${width} / ${height}` }}
          onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
          <canvas ref={preview} width={Math.max(1, Math.round(width * previewScale))} height={Math.max(1, Math.round(height * previewScale))} aria-label="Layer crop preview" />
          <CropOutline crop={crop} source={source} onDrag={start} />
        </div>
      </div>
      <div className="layer-crop-fields">
        {fields.map(([key, label, min, max]) => <Field key={key} label={label}>
          <input aria-label={`Layer crop ${label.toLowerCase()}`} type="number" min={min} max={max}
            value={fieldDraft?.key === key ? fieldDraft.value : crop[key]}
            onChange={e => editField(key, e.target.value, min, max)}
            onBlur={e => editField(key, e.target.value, min, max, true)} />
        </Field>)}
      </div>
      <div className="layer-crop-actions">
        <button className="button" onClick={() => { setFieldDraft(null); setCrop(full); }}>Reset crop</button>
        <button className="button primary" onClick={() => onApply(crop.width === width && crop.height === height ? undefined : crop)}>Apply crop</button>
      </div>
    </section>
  </div>;
}
