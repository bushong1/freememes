import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, ClipboardPaste, Copy, Crop, Diamond, Download, Eye, EyeOff, FileImage, Frame, GripVertical, ImagePlus, Layers, LoaderCircle, Minus, Move, Pause, Play, Plus, Redo2, RotateCcw, Type, Undo2, Upload, WandSparkles, RotateCw, X } from 'lucide-react';
import { canvas, cropFromDrag, clamp, exportSchedule, formatTime, loadMedia, objectBounds, positionAt, renderScene, visibleAt, upsertKeyframe, applyTextFormatting, resizeObject, canTrimMedia, exportSize, textLayout, updateObjectProperties, canvasSize, updateCanvasPadding, rotationFromDrag, rotationAt, sizedObjectAt, hasRotation, hasDimensions, stepMediaFrame, snapshotKeyframes, pasteKeyframeSnapshot } from './engine';
import './styles.css';
import NewImageDialog from './NewImageDialog';
import StockMemes from './StockMemes';
import CropOutline from './CropOutline';
import LayerCropDialog from './LayerCropDialog';
import { IconButton } from './editor-controls';
import Inspector from './Inspector';
import ResultActions from './ResultActions';
import usePreview from './usePreview';
import { createExportSource, prepareMediaFrame } from './video-media';
import { loadMemes, recentMemes, saveMeme } from './meme-storage';
import { loadStockCatalog, loadStockImage } from './stock-memes';
import { editorFonts, textPresets } from './text-presets';

const editorFontsLoaded = Promise.allSettled(editorFonts.map(({ family }) => document.fonts.load(`16px "${family}"`)));

const uid = () => crypto.randomUUID();
const makeText = (text = '', y = .5) => ({ id: uid(), type: 'text', text, allCaps: true, x: .5, y, width: .92, size: 59, maxFontSize: 1000, font: 'Anton, Impact, "Arial Black", sans-serif', color: '#ffffff', outlineColor: '#161616', shadowColor: '#000000', outline: 2.5, shadow: 5, bold: true, align: 'center', verticalAlign: 'middle', height: .22, rotation: 0, opacity: 100, keyframes: [], easing: 'linear' });
const initialObjects = [makeText('', .88), makeText('', .16)];
const initialDoc = { name: 'Untitled', crop: { x: 0, y: 0, width: 900, height: 620 }, objects: initialObjects, trim: [0, 3000] };

function useMemeUrl(blob) {
  const [url, setUrl] = useState();
  useEffect(() => {
    if (!blob) {
      setUrl(undefined);
      return;
    }
    const nextUrl = URL.createObjectURL(blob);
    setUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [blob]);
  return url;
}

function GalleryMeme({ meme, loading, open, edit }) {
  const url = useMemeUrl(meme.blob);
  return <div className="gallery-item">
    <button onClick={open}><img src={url} alt={meme.name} /><span>{meme.name}<b>{meme.format.toUpperCase()}</b></span></button>
    <button className="button full-width" disabled={loading || !meme.project} onClick={edit}>Edit meme</button>
  </div>;
}

function App() {
  const [media, setMedia] = useState(null);
  const [doc, setDoc] = useState(initialDoc);
  const [selectedId, setSelectedId] = useState(initialObjects[1].id);
  const [tool, setTool] = useState('text');
  const [inspector, setInspectorState] = useState('object');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [page, setPage] = useState('editor');
  const [modal, setModal] = useState(null);
  const [output, setOutput] = useState(null);
  const outputUrl = useMemeUrl(modal === 'result' ? output?.blob : null);
  const [creations, setCreations] = useState([]);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [exportFormat, setExportFormat] = useState('png');
  const [exportWidth, setExportWidth] = useState('original');
  const [exportFps,setExportFps]=useState('auto');
  const [keyframeClipboard,setKeyframeClipboard]=useState(null);
  const [keyframeAction, setKeyframeAction] = useState('transform');
  const [zoom, setZoom] = useState(100);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [cropDraft, setCropDraft] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [layerDrop,setLayerDrop]=useState(null);
  const [editorFontsReady, setEditorFontsReady] = useState(false);
  const layerDrag=useRef(null);
  const images = useRef(new Map());
  const layerFiles = useRef(new Map());
  const mediaSource = useRef(null);
  const history = useRef({ past: [], future: [] });
  const docRef = useRef(doc); docRef.current = doc;
  const canvasRef = useRef(null), surfaceRef = useRef(null);
  const viewportRef = useRef(null);
  const textInputRef = useRef(null);
  const baseInput = useRef(null), layerInput = useRef(null);
  const drag = useRef(null), trimDrag = useRef(null), toastTimer = useRef(null);
  const workerRef = useRef(null);
  const importGeneration = useRef(0);
  const cropSource=cropDraft && media ? {x:0,y:0,width:media.width,height:media.height} : doc.crop;
  const previewDoc=cropDraft && media ? {...doc,crop:cropSource,objects:[]} : doc;
  const geometry=canvasSize(previewDoc);
  const selected = doc.objects.find(o => o.id === selectedId);
  const hasMotion = doc.objects.some(o => o.keyframes.length > 0);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    viewport.scrollLeft = Math.max(0, (viewport.scrollWidth - viewport.clientWidth) / 2);
  }, [zoom]);

  function setInspector(value) {
    setInspectorState(value);
    if (value !== 'canvas') setCropDraft(null);
  }
  useEffect(() => {
    if ((inspector === 'gif' && !canTrimMedia(media)) || (inspector === 'animation' && !media?.isAnimated)) setInspector('object');
  },[media,inspector]);
  const notify = useCallback(message => { setToast(message); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(null), 4200); }, []);
  const {time,setTime,timeRef,playing,setPlaying}=usePreview({media,doc:previewDoc,images,canvasRef,surfaceRef,onError:notify});
  const checkpoint = useCallback(() => {
    history.current.past = [...history.current.past.slice(-49), docRef.current];
    history.current.future = [];
    setHistoryVersion(v => v + 1);
  }, []);
  const commit = useCallback((change, record = true) => {
    if (record) checkpoint();
    const next = typeof change === 'function' ? change(docRef.current) : change;
    docRef.current = next; setDoc(next);
  }, [checkpoint]);
  const updateObject = (patch, id = selectedId, record = true) => commit(d => ({ ...d, objects: d.objects.map(o => o.id === id ? updateObjectProperties(o,patch,canvasSize(d)) : o) }), record);
  const undo = useCallback(() => {
    const prev = history.current.past.pop(); if (!prev) return;
    history.current.future.push(docRef.current); docRef.current = prev; setDoc(prev); setHistoryVersion(v => v + 1);
  }, []);
  const redo = useCallback(() => {
    const next = history.current.future.pop(); if (!next) return;
    history.current.past.push(docRef.current); docRef.current = next; setDoc(next); setHistoryVersion(v => v + 1);
  }, []);
  const addText = useCallback(() => {
    const object = makeText(); commit(d => ({ ...d, objects: [...d.objects, object] }));
    setSelectedId(object.id); setTool('text');
  }, [commit]);
  const deleteObject = useCallback(() => {
    if (!selectedId) return;
    commit(d => ({ ...d, objects: d.objects.filter(o => o.id !== selectedId) })); setSelectedId(null);
  }, [commit, selectedId]);

  const applyBackground = useCallback((file, next, { sourceType, videoSize, template, starter = false } = {}) => {
    const crop = { x: 0, y: 0, width: next.width, height: next.height };
    const boxes = template?.textBoxes;
    const templateObjects = template && (boxes?.length
      ? boxes.map(({ text, x, y, width, height, rotation, align, verticalAlign }) => {
        const object = makeText(text ?? '');
        return updateObjectProperties(object, {
          x: x ?? object.x, y: y ?? object.y, width: width ?? object.width, height: height ?? object.height,
          rotation: rotation ?? object.rotation, align: align ?? object.align, verticalAlign: verticalAlign ?? object.verticalAlign,
        }, crop);
      })
      : [makeText('', .16), makeText('', .88)]);
    next.sourceType = sourceType || next.format;
    mediaSource.current = { file, sourceType, videoSize };
    setMedia(next); setTime(0); setExportFormat(next.isAnimated ? 'gif' : 'png'); setExportWidth('original'); setExportFps('auto'); setKeyframeClipboard(null);
    commit(d => ({
      ...d, crop, trim: [0, next.duration], padding: undefined,
      name: starter ? d.name : template?.name ?? d.name,
      objects: templateObjects ?? d.objects.map(o => ({ ...o, ...(o.type === 'text' ? { text: '' } : {}), keyframes: [] })),
    }), false);
    history.current = { past: [], future: [] }; setHistoryVersion(v => v + 1); setCropDraft(null);
    if (templateObjects) {
      images.current = new Map();
      layerFiles.current = new Map();
      setSelectedId(templateObjects[0].id);
    }
  }, [commit, setTime]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const canOpenStarter = () => !signal.aborted && importGeneration.current === 0;
    async function openStarter() {
      try {
        const [templates] = await Promise.all([loadStockCatalog(signal), document.fonts.load('59px Anton')]);
        if (!canOpenStarter() || !templates.length) return;
        const template = templates[Math.floor(Math.random() * templates.length)];
        const file = await loadStockImage(template, signal);
        if (!canOpenStarter()) return;
        const next = await loadMedia(file);
        if (canOpenStarter()) applyBackground(file, next, { template, starter: true });
        else next.dispose?.();
      } catch {
        if (canOpenStarter()) notify('Upload an image or GIF to get started.');
      }
    }
    openStarter();
    return () => controller.abort();
  }, [applyBackground, notify]);
  useEffect(() => () => { workerRef.current?.terminate(); clearTimeout(toastTimer.current); }, []);
  useEffect(() => {
    let cancelled = false;
    editorFontsLoaded.then(() => { if (!cancelled) setEditorFontsReady(true); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    loadMemes().then(memes => {
      if (!cancelled) setCreations(current => recentMemes([...memes, ...current]));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    const handler = e => {
      if (e.defaultPrevented) return;
      if (modal) { if (e.key === 'Escape') setModal(null); return; }
      if (page !== 'editor' || e.target.closest('input, textarea, select, [contenteditable]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key === 'y') { e.preventDefault(); redo(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteObject(); }
      else if (e.code === 'Space') { e.preventDefault(); setPlaying(p => !p); }
      else if ((e.ctrlKey || e.metaKey) && inspector === 'animation' && e.key.toLowerCase() === 'c' && selected?.keyframes.length && !window.getSelection()?.toString()) { e.preventDefault();copyKeyframes(); }
      else if ((e.ctrlKey || e.metaKey) && inspector === 'animation' && e.key.toLowerCase() === 'v' && keyframeClipboard && selected) { e.preventDefault();pasteKeyframes(); }
      else if (e.key.toLowerCase() === 't') addText();
      else if (e.key === 'Escape') { setSelectedId(null); setModal(null); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [undo, redo, addText, deleteObject, modal,page,inspector,selected,keyframeClipboard]);

  function showEditor() {
    setPage('editor');
    setModal(null);
  }

  async function upload(file, asLayer = false, sourceType, videoSize, template) {
    if (!file && !template) return;
    const generation = asLayer ? importGeneration.current : ++importGeneration.current;
    setLoading(true); setPlaying(false);
    try {
      if (template) file = await loadStockImage(template);
      const next = await loadMedia(file,{sourceType,videoSize});
      if (!asLayer && generation !== importGeneration.current) { next.dispose?.(); return { ok: false, error: 'A newer image was opened.' }; }
      if (asLayer) {
        if (next.isAnimated) notify('Animated image layers use their first frame. Open it as your background to keep the animation.');
        const imageId = uid(); images.current.set(imageId, next.frames[0].image);
        layerFiles.current.set(imageId, file);
        const object = { id: uid(), imageId, type: 'image', name: file.name, x: .5, y: .5, width: .38, aspect: next.width / next.height, rotation: 0, opacity: 100, keyframes: [], easing: 'linear' };
        commit(d => ({ ...d, objects: [...d.objects, object] })); setSelectedId(object.id);
        notify('Image added. Drag it into place.');
      } else {
        applyBackground(file, next, { sourceType, videoSize, template });
        if (template) {
          setInspector('object');
          showEditor();
        } else notify(`${sourceType === 'youtube' ? 'YouTube animation' : next.format.toUpperCase()} ready. Make it yours.`);
      }
      return { ok: true };
    } catch (error) { notify(error.message); return { ok: false, error: error.message }; }
    finally { if (generation === importGeneration.current) setLoading(false); if (baseInput.current) baseInput.current.value = ''; if (layerInput.current) layerInput.current.value = ''; }
  }

  useEffect(() => {
    if (page !== 'editor' || inspector !== 'add' || tool !== 'images' || modal || loading) return;
    const paste = event => {
      if (event.target.closest?.('input,textarea,select,[contenteditable]')) return;
      const file = [...(event.clipboardData?.items || [])].find(item => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile();
      if (file) { event.preventDefault(); upload(file, true); }
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [inspector, tool, modal, page, loading]);

  async function pasteImageLayer() {
    if (!navigator.clipboard?.read) { notify('Press Ctrl+V (⌘V on Mac) to paste an image.'); return; }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find(type => type.startsWith('image/'));
        if (type) {
          const blob = await item.getType(type);
          await upload(new File([blob], `pasted-image.${type.split('/')[1]}`, { type }), true);
          return;
        }
      }
      notify('Copy an image, then paste it here.');
    } catch { notify('Clipboard access unavailable. Press Ctrl+V (⌘V on Mac) to paste an image.'); }
  }

  function typeOnCanvas(e) {
    if (e.target !== e.currentTarget || selected?.type !== 'text' || modal || cropDraft || loading || playing) return;
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey || [...e.key].length !== 1) return;

    e.preventDefault();
    flushSync(() => {
      setInspector('object');
      updateObject({ text: selected.text + e.key });
    });
    const input = textInputRef.current;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  function pointerDown(e, forcedId, mode = 'move') {
    if (!media || e.button !== 0) return;
    const rect = surfaceRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width, y = (e.clientY - rect.top) / rect.height;
    if (inspector === 'canvas' && cropDraft) {
      e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId);
      setPlaying(false);
      drag.current = { mode:mode.startsWith('crop-') ? mode : 'crop-draw', startX:clamp(x*geometry.width,0,cropSource.width), startY:clamp(y*geometry.height-(doc.padding?.top || 0),0,cropSource.height), crop:{...cropDraft}, bounds:cropSource };
      return;
    }
    let object = doc.objects.find(o => o.id === forcedId);
    if (!object) object = [...doc.objects].reverse().find(o => {
      if (!visibleAt(o,time)) return false;
      const b = objectBounds(o, geometry, time);
      const px = (x * geometry.width - b.x - b.width / 2), py = (y * geometry.height - b.y - b.height / 2);
      const angle = -rotationAt(o, time) * Math.PI / 180;
      const rx = px * Math.cos(angle) - py * Math.sin(angle), ry = px * Math.sin(angle) + py * Math.cos(angle);
      return Math.abs(rx) <= b.width / 2 && Math.abs(ry) <= b.height / 2;
    });
    if (!object) { setSelectedId(null); return; }
    e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId);
    if (object.type === 'text' && mode === 'move') surfaceRef.current.focus({ preventScroll: true });
    setPlaying(false); setSelectedId(object.id); checkpoint();
    const position = positionAt(object, time);
    drag.current = { id: object.id, time, startX: x, startY: y, position, object, bounds: objectBounds(object,geometry,time), rotation: rotationAt(object,time), mode, startAngle:Math.atan2((y-position.y)*geometry.height,(x-position.x)*geometry.width) };
  }
  function pointerMove(e) {
    if (!drag.current) return;
    const rect = surfaceRef.current.getBoundingClientRect(), d = drag.current;
    const x = (e.clientX - rect.left) / rect.width, y = (e.clientY - rect.top) / rect.height;
    if (d.mode.startsWith('crop-')) {
      const px=clamp(x*geometry.width,0,d.bounds.width),py=clamp(y*geometry.height-(docRef.current.padding?.top || 0),0,d.bounds.height);
      if(d.mode==='crop-draw'){
        const width=Math.min(d.bounds.width,Math.max(Math.min(16,d.bounds.width),Math.abs(px-d.startX)));
        const height=Math.min(d.bounds.height,Math.max(Math.min(16,d.bounds.height),Math.abs(py-d.startY)));
        setCropDraft({x:Math.round(Math.min(Math.min(px,d.startX),d.bounds.width-width)),y:Math.round(Math.min(Math.min(py,d.startY),d.bounds.height-height)),width:Math.round(width),height:Math.round(height)});
      } else setCropDraft(cropFromDrag(d.crop,d.bounds,d.mode.slice(5),px-d.startX,py-d.startY));
      return;
    }
    const object = docRef.current.objects.find(o => o.id === d.id);
    if (!object) return;
    if(d.mode==='rotate'){
      const angle=Math.atan2((y-d.position.y)*geometry.height,(x-d.position.x)*geometry.width);
      const rotation = rotationFromDrag(d.rotation,d.startAngle,angle,e.shiftKey,object.type === 'text' ? 45 : 15,object.type === 'text' ? 5 : 0);
      editTransform(object, d.time, { rotation }, hasRotation, false);
    } else if (d.mode.startsWith('resize')) {
      const handle = d.mode.slice(7), angle = -d.rotation * Math.PI / 180;
      const dx = (x-d.startX)*geometry.width, dy = (y-d.startY)*geometry.height;
      const localX = dx*Math.cos(angle)-dy*Math.sin(angle), localY = dx*Math.sin(angle)+dy*Math.cos(angle);
      const horizontal = handle.includes('l') ? -1 : handle.includes('r') ? 1 : 0;
      const vertical = handle.includes('t') ? -1 : handle.includes('b') ? 1 : 0;
      const fx = horizontal ? Math.max(.05,(d.bounds.width+localX*2*horizontal)/d.bounds.width) : undefined;
      const fy = vertical ? Math.max(.05,(d.bounds.height+localY*2*vertical)/d.bounds.height) : undefined;
      editTransform(object, d.time, resizeObject(d.object,geometry,d.bounds,fx,fy), hasDimensions, false);
    } else {
      const pos = { x: clamp(d.position.x+x-d.startX,-.2,1.2), y: clamp(d.position.y+y-d.startY,-.2,1.2) };
      if (object.keyframes.length) updateObject({ keyframes: upsertKeyframe(object,d.time,pos) },d.id,false);
      else updateObject(pos,d.id,false);
    }
  }
  const stopDrag = () => { drag.current = null; };
  function editTransform(object, at, patch, matches, record = true) {
    updateObject(object.keyframes.some(matches) ? { keyframes: upsertKeyframe(object, at, patch) } : patch, object.id, record);
  }

  function dimensionsAt(object, at, dimensions = geometry) {
    const bounds = objectBounds(object, dimensions, at);
    const size = object.type === 'text' ? { size: sizedObjectAt(object, at).size ?? 59 } : {};
    return { width: bounds.width / dimensions.width, height: bounds.height / dimensions.height, ...size };
  }

  function addKeyframe() {
    if (!selected) return;
    const transform = keyframeAction === 'transform';
    const { x, y } = positionAt(selected, time);
    const patch = {
      ...(transform || keyframeAction === 'move' ? { x, y } : {}),
      ...(transform || keyframeAction === 'rotate' ? { rotation: rotationAt(selected, time) } : {}),
      ...(transform || keyframeAction === 'resize' ? dimensionsAt(selected, time) : {}),
      ...(['show', 'hide'].includes(keyframeAction) ? { visible: keyframeAction === 'show' } : {}),
    };
    updateObject({ keyframes: upsertKeyframe(selected,time,patch) });
    const labels = { transform: 'Transform', move: 'Position', rotate: 'Rotation', resize: 'Resize', show: 'Show', hide: 'Hide' };
    notify(`${labels[keyframeAction]} keyframe added at ${formatTime(time-doc.trim[0])}.`);
  }
  function copyKeyframes() {
    if(!selected?.keyframes.length)return;
    const snapshot=snapshotKeyframes(selected);setKeyframeClipboard(snapshot);
    notify(`${snapshot.keyframes.length} keyframes copied.`);
  }
  function pasteKeyframes() {
    if(!selected || !keyframeClipboard)return;
    commit(d=>({...d,objects:d.objects.map(object=>object.id===selectedId ? pasteKeyframeSnapshot(object,keyframeClipboard) : object)}));
    notify('Keyframes pasted at their original times.');
  }
  function changeFontSize(delta) {
    const object = docRef.current.objects.find(o => o.id === selectedId);
    if (object?.type !== 'text') return;
    const dimensions = canvasSize(docRef.current);
    const size = textLayout(sizedObjectAt(object, time), dimensions).size;
    setFontSize(size + delta, object, false, dimensions);
  }
  function setFontSize(value, object = selected, record = true, dimensions = geometry) {
    const size = clamp(value, 1, object.maxFontSize ?? 1000);
    if (object.keyframes.some(hasDimensions)) {
      const patch = { ...dimensionsAt(object, time, dimensions), size };
      updateObject({ keyframes: upsertKeyframe(object, time, patch) }, object.id, record);
    } else updateObject({ size }, object.id, record);
  }
  function applyFormatting() {
    if (selected?.type !== 'text') return;
    commit(d => ({ ...d, objects: applyTextFormatting(d.objects,selected) }));
    notify('Formatting applied to all text boxes.');
  }
  function setPosition(axis,value) {
    if (!selected) return;
    const pos = { ...positionAt(selected,time), [axis]: clamp(value/100,-.2,1.2) };
    updateObject(selected.keyframes.length ? { keyframes: upsertKeyframe(selected,time,{ x:pos.x,y:pos.y }) } : { [axis]:pos[axis] });
  }
  function scaleSelected(axis,value) {
    if (!selected) return;
    const b = objectBounds(selected,geometry,time);
    const target = value/100*(axis === 'x' ? geometry.width : geometry.height);
    editTransform(selected, time, resizeObject(selected,geometry,b,axis === 'x' ? target/b.width : undefined,axis === 'y' ? target/b.height : undefined), hasDimensions);
  }
  function setRotation(rotation) {
    if (selected) editTransform(selected, time, { rotation: clamp(rotation, -180, 180) }, hasRotation);
  }
  function duplicate() {
    if (!selected) return;
    const copy = { ...selected, id: uid(), x: selected.x + .035, y: selected.y + .035, keyframes: selected.keyframes.map(k => ({ ...k, ...(Number.isFinite(k.x) ? { x:k.x+.035,y:k.y+.035 } : {}) })) };
    commit(d => ({ ...d, objects: [...d.objects, copy] })); setSelectedId(copy.id);
  }
  function reorder(delta) {
    const list = [...doc.objects], index = list.findIndex(o => o.id === selectedId), next = index + delta;
    if (index < 0 || next < 0 || next >= list.length) return;
    [list[index], list[next]] = [list[next], list[index]]; commit({ ...doc, objects: list });
  }
  function startLayerDrag(event,id) {
    if(event.button!==0)return;
    event.preventDefault();event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    layerDrag.current={id,pointerId:event.pointerId};setSelectedId(id);
  }
  function moveLayerDrag(event) {
    const active=layerDrag.current;
    if(!active || active.pointerId!==event.pointerId)return;
    event.preventDefault();
    const row=document.elementFromPoint(event.clientX,event.clientY)?.closest('.layer-row');
    if(!row || row.dataset.layerId===active.id){active.drop=null;setLayerDrop(null);return;}
    const rect=row.getBoundingClientRect();
    active.drop={id:active.id,target:row.dataset.layerId,before:event.clientY<rect.top+rect.height/2};
    setLayerDrop(active.drop);
    const panel=row.closest('.inspector-scroll'),box=panel?.getBoundingClientRect();
    if(box && event.clientY<box.top+35)panel.scrollTop-=12;
    else if(box && event.clientY>box.bottom-35)panel.scrollTop+=12;
  }
  function finishLayerDrag(event,cancel=false) {
    const active=layerDrag.current;
    if(!active || active.pointerId!==event.pointerId)return;
    layerDrag.current=null;setLayerDrop(null);
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
    if(cancel || !active.drop)return;
    const list=[...docRef.current.objects].reverse();
    const from=list.findIndex(object=>object.id===active.id);
    if(from<0)return;
    const [object]=list.splice(from,1);
    const to=list.findIndex(object=>object.id===active.drop.target);
    if(to<0)return;
    list.splice(to+(active.drop.before ? 0 : 1),0,object);list.reverse();
    if(list.some((object,index)=>object.id!==docRef.current.objects[index]?.id))commit(d=>({...d,objects:list}));
  }
  function keyboardLayerReorder(event,id) {
    if(!['ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();
    const list=[...docRef.current.objects],from=list.findIndex(object=>object.id===id),to=from+(event.key==='ArrowUp' ? 1 : -1);
    if(from<0 || to<0 || to>=list.length)return;
    [list[from],list[to]]=[list[to],list[from]];commit(d=>({...d,objects:list}));
  }
  function openCrop() { if (!media) return; setInspector('canvas'); setCropDraft({ ...doc.crop }); }
  function openLayerCrop() {
    if (selected?.type !== 'image' || !images.current.has(selected.imageId)) return;
    setPlaying(false);
    setModal('layer-crop');
  }
  function applyLayerCrop(crop) {
    if (crop !== selected.crop) {
      const source = images.current.get(selected.imageId);
      const before = selected.crop ?? source;
      const after = crop ?? source;
      const scaleX = after.width / before.width;
      const scaleY = after.height / before.height;
      updateObject({
        crop, width: selected.width * scaleX,
        keyframes: selected.keyframes.map(key => hasDimensions(key)
          ? { ...key, width: key.width * scaleX, height: key.height * scaleY }
          : key),
      });
    }
    setModal(null);
  }
  function cropRatio(ratio) {
    const base = cropDraft || doc.crop;
    let w = base.width, h = w / ratio;
    if (h > base.height) { h = base.height; w = h * ratio; }
    setCropDraft({ x: Math.round(base.x + (base.width - w) / 2), y: Math.round(base.y + (base.height - h) / 2), width: Math.round(w), height: Math.round(h) });
  }
  function applyCrop() {
    const crop = cropDraft;
    if (!crop || crop.width < 16 || crop.height < 16) { notify('Crop dimensions must be at least 16 pixels.'); return; }
    commit({ ...doc, crop });
    if (exportWidth !== 'original' && exportWidth > crop.width) setExportWidth('original');
    setCropDraft(null); notify('Crop applied to every frame.');
  }
  function setPadding(patch) { commit(d => updateCanvasPadding(d,patch)); }
  function setTrim(index, value) {
    if (!canTrimMedia(media)) return;
    const trim = [...doc.trim];
    trim[index] = index === 0 ? clamp(value, 0, trim[1] - 100) : clamp(value, trim[0] + 100, media.duration);
    commit({ ...doc, trim }); setTime(t => clamp(t, trim[0], trim[1] - 1));
  }
  function stepFrame(direction) {
    if (!media) return;
    setPlaying(false);
    setTime(current => stepMediaFrame(media,current,direction,doc.trim));
  }

  function dragTrim(e, index, start = false) {
    e.preventDefault(); e.stopPropagation();
    if(['pointerup','pointercancel','lostpointercapture'].includes(e.type)){
      trimDrag.current=null;
      if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }
    if(!canTrimMedia(media))return;
    if(start){
      checkpoint();setPlaying(false);e.currentTarget.setPointerCapture(e.pointerId);
      const track=e.currentTarget.parentElement.querySelector('.thumbnail-row');
      const rect=track.getBoundingClientRect();
      trimDrag.current={index,pointerId:e.pointerId,startX:e.clientX,value:docRef.current.trim[index],width:Math.max(1,rect.width)};
      return;
    }
    const held=trimDrag.current;
    if(!held || held.index!==index || held.pointerId!==e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId))return;
    const trim = [...docRef.current.trim];
    const value=Math.round((held.value+(e.clientX-held.startX)/held.width*media.duration)/10)*10;
    trim[index] = index === 0 ? clamp(value,0,trim[1]-100) : clamp(value,trim[0]+100,media.duration);
    commit(d => ({ ...d, trim }),false); setTime(t => clamp(t,trim[0],trim[1]-1));
  }

  async function generate() {
    if (!media || exporting) return;
    const renderImages = images.current;
    const imageIds = new Set(doc.objects.filter(object => object.type === 'image').map(object => object.imageId));
    const project = mediaSource.current ? {
      source: mediaSource.current, doc: structuredClone(doc), selectedId, exportWidth, exportFps,
      layerFiles: new Map([...imageIds].map(id => [id, layerFiles.current.get(id)])),
    } : null;
    setPlaying(false); setExporting(true); setProgress(0);
    const exportTime=timeRef.current;
    let exportSource;
    try {
      exportSource=await createExportSource(media);
      const exportMedia=exportSource.media;
      const {width,height} = exportSize(geometry,exportWidth);
      const target = canvas(width,height);
      let blob,gifStats;
      if (exportFormat === 'png') {
        await prepareMediaFrame(exportMedia,exportTime);
        renderScene(target, exportMedia, doc, exportTime, renderImages, width);
        blob = await new Promise((resolve, reject) => target.toBlob(b => b ? resolve(b) : reject(new Error('The image could not be generated.')), 'image/png'));
      } else {
        const schedule = exportSchedule(media, doc.trim[0], doc.trim[1], hasMotion, doc.objects.flatMap(o => o.keyframes),exportFps);
        const worker = new Worker(new URL('./gif.worker.js', import.meta.url), { type: 'module' }); workerRef.current = worker;
        const request = (data, transfer = []) => new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Export took too long. Try a smaller output size.')), 60000);
          worker.onmessage = e => { clearTimeout(timeout); e.data.type === 'error' ? reject(new Error(e.data.message)) : resolve(e.data); };
          worker.onerror = e => { clearTimeout(timeout); reject(new Error(e.message || 'GIF export failed.')); };
          worker.postMessage(data, transfer);
        });
        try {
          await request({ type: 'start', width: target.width, height: target.height });
          for (let i = 0; i < schedule.length; i++) {
            await prepareMediaFrame(exportMedia,schedule[i].time);
            renderScene(target, exportMedia, doc, schedule[i].time, renderImages, width, true);
            const pixels = target.getContext('2d').getImageData(0, 0, target.width, target.height).data.buffer;
            await request({ type: 'frame', pixels, delay: schedule[i].delay }, [pixels]);
            setProgress(Math.round((i + 1) / schedule.length * 100));
          }
          const result = await request({ type: 'finish' }); blob = new Blob([result.bytes], { type: 'image/gif' });
          const duration=schedule.reduce((sum,frame)=>sum+frame.delay,0);
          gifStats={frames:schedule.length,duration,fps:Math.round(schedule.length*1000/duration*1000)/1000};
        } finally { worker.terminate(); workerRef.current = null; }
      }
      const result = { blob, name: doc.name, format: exportFormat, width: target.width, height: target.height, id: uid(), createdAt: Date.now(), project, ...gifStats };
      try {
        await saveMeme(result);
      } catch {
        notify('Couldn’t save this meme in the browser. Download it to keep a copy.');
      }
      setOutput(result); setCreations(prev => recentMemes([result, ...prev])); setModal('result');
    } catch (error) { notify(`Export failed: ${error.message}`); }
    finally { exportSource?.dispose(); setExporting(false); }
  }
  async function editCreation(creation) {
    if (!creation.project || loading) return;
    const generation=++importGeneration.current;
    setLoading(true);setPlaying(false);
    try {
      const saved=creation.project;
      const restoredImages = new Map();
      for (const [id, file] of saved.layerFiles) {
        const layer = await loadMedia(file);
        restoredImages.set(id, layer.frames[0].image);
      }
      const [restored] = await Promise.all([loadMedia(saved.source.file,saved.source), editorFontsLoaded]);
      if(generation!==importGeneration.current){restored.dispose?.();return;}
      restored.sourceType=saved.source.sourceType || restored.format;
      mediaSource.current=saved.source;
      images.current=restoredImages;
      layerFiles.current=new Map(saved.layerFiles);
      setMedia(restored);commit(structuredClone(saved.doc),false);
      setSelectedId(saved.selectedId);setExportFormat(creation.format);setExportWidth(saved.exportWidth);setExportFps(saved.exportFps);
      history.current={past:[],future:[]};setHistoryVersion(v=>v+1);
      setCropDraft(null);setKeyframeClipboard(null);setTime(saved.doc.trim[0]);showEditor();
    } catch(error){notify(`Could not reopen creation: ${error.message}`);}
    finally{setLoading(false);}
  }

  function applyPreset(value) {
    const formatting={outlineColor:'#161616',shadowColor:'#000000',...textPresets[value].style};
    if(selected?.type==='text')updateObject(formatting);
    else {const object={...makeText(),...formatting};commit(d=>({...d,objects:[...d.objects,object]}));setSelectedId(object.id);}
  }
  const bounds = !playing && selected && visibleAt(selected,time) && media ? objectBounds(selected, geometry, time) : null;
  const draft = cropDraft || doc.crop;
  const tools = [{ id:'text',icon:Type,label:'Text' },{ id:'images',icon:ImagePlus,label:'Images' }];

  const addObjects=<div className="add-objects">            <div className="panel-heading">Add Objects</div>
            <div className="tool-grid">{tools.map(({ id, icon: Icon, label }) => <button key={id} className={`tool-button ${tool === id ? 'active' : ''}`} onClick={() => setTool(id)}><Icon size={20} /><span>{label}</span>{tool === id && <span className="tool-dot" />}</button>)}</div>

            <div className="tool-content">
              {tool === 'text' && <><button className="button add-text-button" onClick={addText}><Plus size={17} />Add text <kbd>T</kbd></button></>}
              {tool === 'images' && <><button className="upload-zone" disabled={loading} onClick={() => layerInput.current.click()}><ImagePlus size={26} /><strong>Add an image layer</strong><span>PNG, JPG, WebP, or GIF’s first frame</span></button><button className="button full-width" disabled={loading} onClick={pasteImageLayer}><ClipboardPaste size={15} />Paste image</button><p className="muted-text">Ctrl+V / ⌘V to paste an image.</p></>}

            </div>

</div>;
  const layers=<div className="layers-panel"><div className="layers-heading"><span><Layers size={14} /> Layers <b>{doc.objects.length}</b></span><IconButton icon={Plus} label="Add text layer" onClick={addText} /></div><div className="layer-list">{[...doc.objects].reverse().map((o, i) => <div key={o.id} data-layer-id={o.id} className={`layer-row ${selectedId === o.id ? 'selected' : ''} ${layerDrop?.target===o.id ? layerDrop.before ? 'drop-before' : 'drop-after' : ''}`}><button className="layer-drag-handle" aria-label={`Reorder layer ${i+1}`} title="Drag to reorder · Arrow keys to move" onPointerDown={e=>startLayerDrag(e,o.id)} onPointerMove={moveLayerDrag} onPointerUp={e=>finishLayerDrag(e)} onPointerCancel={e=>finishLayerDrag(e,true)} onLostPointerCapture={e=>finishLayerDrag(e,true)} onKeyDown={e=>keyboardLayerReorder(e,o.id)}><GripVertical size={16}/></button><button className="layer-select" onClick={() => setSelectedId(o.id)}><span className="layer-type">{o.type === 'text' ? <Type size={14} /> : <FileImage size={14} />}</span><span>{o.type === 'text' ? o.text.replaceAll('\n', ' ') || 'Empty text' : o.name}</span>{o.keyframes.length > 0 && <Diamond size={10} className="purple" />}</button><IconButton icon={o.hidden ? EyeOff : Eye} label={o.hidden ? 'Show layer' : 'Hide layer'} onClick={() => updateObject({ hidden: !o.hidden }, o.id)} /></div>)}</div><div className="base-layer"><FileImage size={13} /><span>Background</span><span>{media?.sourceType === 'youtube' ? 'YOUTUBE' : media?.format?.toUpperCase() || 'IMAGE'}</span></div></div>;
  return <div className="app-shell" onDragOver={e => { e.preventDefault(); if (page === 'editor' && e.dataTransfer.types.includes('Files')) setDragOver(true); }} onDrop={e => { e.preventDefault(); setDragOver(false); if (page === 'editor') upload(e.dataTransfer.files[0]); }}>
    <input ref={baseInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" hidden onChange={e => upload(e.target.files[0])} />
    <input ref={layerInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" hidden onChange={e => upload(e.target.files[0], true)} />
    <header className="topbar">
      <a className="brand" href="/" aria-label="FreeMemes home"><span className="brand-icon"><img src="/tuxedo-pooh.svg" alt="" /></span>Free<span className="brand-light">Memes</span></a>
      <nav aria-label="Main navigation">
        <button className={page === 'stock' && modal !== 'creations' ? 'nav-active' : ''} aria-current={page === 'stock' && modal !== 'creations' ? 'page' : undefined}
          onClick={() => { setPlaying(false); setModal(null); setPage('stock'); }}>Stock memes</button>
        <button className={page === 'editor' && modal !== 'creations' ? 'nav-active' : ''} aria-current={page === 'editor' && modal !== 'creations' ? 'page' : undefined} onClick={showEditor}>Editor</button>
        <button className={modal === 'creations' ? 'nav-active' : ''} onClick={() => setModal('creations')}>My memes <span className="nav-count">{creations.length}</span></button>
      </nav>
    </header>

    <main>

      {page === 'stock' && <StockMemes loading={loading || exporting} onOpen={template => upload(null, false, undefined, undefined, template)} />}
      <section className="workspace" hidden={page !== 'editor'}>
        <div className="project-bar"><div className="project-name"><span className="project-icon"><FileImage size={16} /></span><input aria-label="Project name" value={doc.name} onChange={e => commit({ ...doc, name: e.target.value })} /></div><div className="project-actions"><div className="canvas-controls"><IconButton icon={Undo2} label="Undo (⌘Z)" disabled={!history.current.past.length} onClick={undo} /><IconButton icon={Redo2} label="Redo (⌘⇧Z)" disabled={!history.current.future.length} onClick={redo} /><span className="divider" /><IconButton icon={Minus} label="Zoom out" disabled={zoom === 25} onClick={() => setZoom(value => Math.max(25, value - 25))} /><span className="zoom-level" aria-live="polite">{zoom}%</span><IconButton icon={Plus} label="Zoom in" disabled={zoom === 200} onClick={() => setZoom(value => Math.min(200, value + 25))} /><IconButton icon={RotateCcw} label="Reset zoom" onClick={() => setZoom(100)} /></div><button className="button upload-button" disabled={loading} onClick={() => { setPlaying(false); setModal('new'); }}>{loading ? <LoaderCircle className="spin" size={15} /> : <ImagePlus size={15} />} New image</button><button className="button primary" disabled={!media || exporting} onClick={generate}>{exporting ? <LoaderCircle className="spin" size={15} /> : <WandSparkles size={15} />}{exporting ? `Generating ${progress}%` : 'Generate'}{!exporting && <ArrowRight size={15} />}</button></div></div>

        <div className="editor-grid">


          <section className="canvas-column">

            <div className="canvas-workarea">
              <div className="canvas-dimensions">{Math.round(geometry.width)} <span>×</span> {Math.round(geometry.height)} px</div>
              <div ref={viewportRef} className={zoom > 100 ? 'canvas-viewport zoomed' : 'canvas-viewport'} role="region" aria-label="Canvas viewport" tabIndex={zoom > 100 ? 0 : undefined}>
              <div className="canvas-fit" style={{ width: `${zoom}%`, '--canvas-zoom': zoom / 100 }}><div ref={surfaceRef} className="canvas-surface" tabIndex={-1} style={{ aspectRatio: `${geometry.width} / ${geometry.height}` }} onKeyDown={typeOnCanvas} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={stopDrag} onPointerCancel={stopDrag}>
                <canvas ref={canvasRef} aria-label="Image and GIF editing canvas" />
                {!media && <button className="empty-canvas" onClick={() => { setPlaying(false); setModal('new'); }}><ImagePlus size={40} /><strong>Your next great idea starts here.</strong><span>Upload an image or GIF</span></button>}
                {media && !playing && !cropDraft && doc.objects.filter(object => object.type === 'text' && object.id !== selectedId && visibleAt(object,time)).map(object => {
                  const box = objectBounds(object,geometry,time);
                  return <div key={object.id} className="text-box-outline" aria-hidden="true" style={{left:`${box.x/geometry.width*100}%`,top:`${box.y/geometry.height*100}%`,width:`${box.width/geometry.width*100}%`,height:`${box.height/geometry.height*100}%`,transform:`rotate(${rotationAt(object,time)}deg)`}} />;
                })}
                {bounds && !cropDraft && <div className="selection-box" style={{ left: `${bounds.x / geometry.width * 100}%`, top: `${bounds.y / geometry.height * 100}%`, width: `${bounds.width / geometry.width * 100}%`, height: `${bounds.height / geometry.height * 100}%`, transform: `rotate(${rotationAt(selected,time)}deg)` }} onPointerDown={e => pointerDown(e, selectedId)}><div className="selection-label"><Move size={10} />{selected.type === 'text' ? 'Text' : 'Image'}</div><span className="selection-rotation-stem" /><button className="selection-rotate" aria-label="Rotate object" title={selected.type === 'text' ? 'Drag to rotate · Snaps near 45° intervals · Shift locks to 45°' : 'Drag to rotate · Shift snaps to 15°'} onPointerDown={e => pointerDown(e,selectedId,'rotate')}><RotateCw size={12} /></button>{['tl','t','tr','r','br','b','bl','l'].map(c => <span key={c} className={`selection-handle ${c}`} onPointerDown={e => pointerDown(e, selectedId, `resize-${c}`)} />)}</div>}
                {inspector === 'canvas' && cropDraft && <CropOutline crop={{ ...draft, y: draft.y + (doc.padding?.top || 0) }} source={geometry} onDrag={(e, handle) => pointerDown(e,null,`crop-${handle}`)} />}

              </div></div>
              </div>
              {cropDraft && <div className="crop-actions"><button className="button primary" onClick={applyCrop}><Check size={15} />Apply crop</button></div>}
              {loading && <div className="loading-overlay"><LoaderCircle size={28} className="spin" /><span>Opening your file…</span></div>}
            </div>

            {(media?.isAnimated || hasMotion) && <div className="preview-playback"><IconButton icon={ChevronLeft} label="Previous frame" onClick={() => stepFrame(-1)} /><button className="play-button" aria-label={playing ? 'Pause preview' : 'Play preview'} onClick={() => setPlaying(p => !p)}>{playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}</button><IconButton icon={ChevronRight} label="Next frame" onClick={() => stepFrame(1)} /><span className="time-display">{formatTime(clamp(time-doc.trim[0],0,doc.trim[1]-doc.trim[0]))} / {formatTime(doc.trim[1]-doc.trim[0])}</span>{media?.isAnimated && <button className="text-button" onClick={() => setInspector(canTrimMedia(media) ? 'gif' : 'animation')}>{canTrimMedia(media) ? 'Edit GIF timeline' : 'Edit animation'}<ArrowRight size={12} /></button>}</div>}

          </section>

          <Inspector textInputRef={textInputRef} {...{ inspector,setInspector,addObjects,layers,media,doc,selected,time,setTime,playing,setPlaying,stepFrame,hasMotion,updateObject,addText,checkpoint,changeFontSize,setFontSize,applyFormatting,applyPreset,editorFontsReady,setPosition,scaleSelected,setRotation,duplicate,reorder,deleteObject,cropDraft,setCropDraft,openCrop,openLayerCrop,cropRatio,applyCrop,setPadding,setTrim,dragTrim,commit,keyframeAction,setKeyframeAction,addKeyframe,copyKeyframes,pasteKeyframes,keyframeClipboard,exportFormat,setExportFormat,exportWidth,setExportWidth,exportFps,setExportFps }} />

        </div>
      </section>
    </main>


    {toast && <div className="toast" role="status"><Check size={16} /><span>{toast}</span><button aria-label="Dismiss notification" onClick={() => setToast(null)}><X size={14} /></button></div>}
    {dragOver && <div className="drop-overlay" onDragLeave={e => { if (e.target === e.currentTarget) setDragOver(false); }}><div><Upload size={44} /><h2>Drop a little inspiration.</h2><p>Your image or GIF is about to become something great.</p></div></div>}
    {modal === 'new' && <NewImageDialog onImport={(file,sourceType,videoSize) => upload(file,false,sourceType,videoSize)} onClose={() => setModal(null)} />}
    {modal === 'layer-crop' && selected?.type === 'image' && <LayerCropDialog source={images.current.get(selected.imageId)}
      initialCrop={selected.crop} onClose={() => setModal(null)} onApply={applyLayerCrop} />}
    {['result', 'creations'].includes(modal) && <div className="modal-backdrop" onClick={() => setModal(null)}><section className={`modal ${modal === 'result' ? 'result-modal' : ''}`} role="dialog" aria-modal="true" aria-label={modal === 'result' ? 'Your generated creation' : 'My memes'} onClick={e => e.stopPropagation()}><IconButton icon={X} label="Close dialog" className="modal-close" onClick={() => setModal(null)} />
      {modal === 'result' && output && outputUrl && <><div className="result-image-wrap"><img src={outputUrl} alt={output.name || 'Your generated creation'} /></div><div className="result-meta"><span>{output.width} × {output.height} · {output.format.toUpperCase()} · {(output.blob.size/1024).toFixed(0)} KB{output.format==='gif' && Number.isFinite(output.fps) && ` · ${output.fps} FPS · ${(output.duration/1000).toFixed(2)}s`}</span></div><button className="button full-width" disabled={loading || !output.project} onClick={()=>editCreation(output)}>Edit meme</button><ResultActions output={{ ...output, url: outputUrl }} onNotify={notify} /><button className="text-button full-width" onClick={showEditor}><ArrowLeft size={13} /> Back to the canvas</button></>}
      {modal === 'creations' && <>
        <h2>My memes</h2><p>This browser keeps your 3 latest GIFs and 10 latest pictures.</p>
        {!creations.length ? <div className="gallery-empty"><FileImage size={40} /><h3>No saved memes yet</h3><p>Generate a meme to add it here.</p><button className="button primary" onClick={showEditor}>Back to the canvas <ArrowRight size={14} /></button></div>
          : <div className="gallery-grid">{creations.map(meme => <GalleryMeme key={meme.id} meme={meme} loading={loading} open={() => { setOutput(meme); setModal('result'); }} edit={() => editCreation(meme)} />)}</div>}
      </>}
    </section></div>}
  </div>;
}

export const editorRoot = createRoot(document.getElementById('root'));
editorRoot.render(<App />);
