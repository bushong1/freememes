import React from 'react';

export default function CropOutline({ crop, source, onDrag }) {
  return <div className="crop-preview" aria-label="Move crop"
    style={{
      left: `${crop.x / source.width * 100}%`,
      top: `${crop.y / source.height * 100}%`,
      width: `${crop.width / source.width * 100}%`,
      height: `${crop.height / source.height * 100}%`,
    }} onPointerDown={e => onDrag(e, 'move')}>
    <span /><span /><span /><span />
    <div className="crop-size">{crop.width} × {crop.height}</div>
    {['tl', 't', 'tr', 'r', 'br', 'b', 'bl', 'l'].map(handle =>
      <button type="button" key={handle} className={`crop-handle ${handle}`} aria-label={`Resize crop ${handle}`} onPointerDown={e => onDrag(e, handle)} />)}
  </div>;
}
