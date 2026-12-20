import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { leesGetal } from '../../core/getal-invoer.js';
import { useTranslation } from '../../i18n/useTranslation.js';
import '../../../styles/batch-sign-preview.css';

// All four values are display points relative to the rotated CropBox.
export function fitsPage(box, width, height) {
  if (!box) return false;
  const { right, bottom, width: w, height: h } = box;
  return [right, bottom, w, h, width, height].every(Number.isFinite)
    && right >= 0 && bottom >= 0 && w > 0 && h > 0
    && right + w <= width && bottom + h <= height;
}

const clamp = (value, max) => Math.max(0, Math.min(value, max));

// Rounding a fractional subtraction can put the sum one ULP past the edge.
function remaining(length, used) {
  const free = length - used;
  return used + free > length ? free - length * Number.EPSILON : free;
}

function move(box, page, right, bottom) {
  return {
    ...box,
    right: clamp(right, remaining(page.width, box.width)),
    bottom: clamp(bottom, remaining(page.height, box.height)),
  };
}

function resize(box, page, width, ratio) {
  const maxWidth = remaining(page.width, box.right);
  const maxHeight = remaining(page.height, box.bottom);
  const w = Math.min(Math.max(1, width), maxWidth, maxHeight * ratio);
  return { ...box, width: w, height: Math.min(maxHeight, w / ratio) };
}

export default function BatchSignPreview(props) {
  const { t } = useTranslation('dialogs');
  const [size, setSize] = createSignal();
  const [preview, setPreview] = createSignal();
  let stage, image, drag;

  onMount(() => {
    let resolution;
    const measure = () => {
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      if (!resolution?.matches) {
        resolution?.removeEventListener('change', measure);
        resolution = window.matchMedia(`(resolution: ${dpr}dppx)`);
        resolution.addEventListener('change', measure);
      }
      setSize(old => old?.width === width && old.height === height && old.dpr === dpr
        ? old : { width, height, dpr });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    window.addEventListener('resize', measure);
    measure();
    onCleanup(() => {
      observer.disconnect();
      resolution.removeEventListener('change', measure);
      window.removeEventListener('resize', measure);
    });
  });

  createEffect(() => {
    const page = props.page;
    const area = size();
    setPreview(undefined);
    props.onReady?.(false);
    if (!page || !area?.width || !area.height) return;

    // A cancelled PDF.js task can still own its canvas. Publish only the
    // finished canvas for the current page and fit, never a partial render.
    let task, cancelled = false;
    onCleanup(() => {
      cancelled = true;
      task?.cancel();
    });
    async function render() {
      const { width, height } = page.getViewport({ scale: 1 });
      if (!(width > 0 && height > 0 && Number.isFinite(width + height))) {
        throw new Error(t('batchSign.invalidSize', 'Invalid PDF page dimensions.'));
      }
      const fit = Math.min(area.width / width, area.height / height);
      const viewport = page.getViewport({ scale: fit * area.dpr });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      task = page.render({
        canvas, canvasContext: canvas.getContext('2d'), viewport,
        transform: [canvas.width / viewport.width, 0, 0, canvas.height / viewport.height, 0, 0],
      });
      await task.promise;
      task = null;
      if (!cancelled) {
        setPreview({ canvas, width, height, fit });
        props.onReady?.(true);
      }
    }
    render().catch(error => {
      if (!cancelled) props.onError?.(error);
    });
  });

  const fits = () => fitsPage(props.box, preview()?.width, preview()?.height);
  const disabled = () => props.disabled || !props.image || !fits();
  createEffect(() => {
    if (disabled() || drag?.image !== props.image) drag = null;
  });

  // PDF thumbnails round to whole pixels. Prefer the source box ratio when
  // it matches the raster within that rounding, otherwise use the image.
  function aspect(box) {
    const ratio = box.width / box.height;
    const w = image?.naturalWidth, h = image?.naturalHeight;
    return w && h && Math.abs(w - h * ratio) > Math.max(1, ratio) ? w / h : ratio;
  }

  function start(event) {
    if (disabled() || event.button !== 0 || drag) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      image: props.image, box: { ...props.box }, ratio: aspect(props.box),
      resizing: event.target.classList.contains('batch-sign-handle'),
    };
  }

  function update(event) {
    if (disabled() || drag?.id !== event.pointerId) return;
    const { box, ratio, x, y, resizing } = drag;
    const page = preview();
    const dx = (x - event.clientX) / page.fit;
    const dy = (y - event.clientY) / page.fit;
    // Project the top-left handle's motion onto the image diagonal.
    props.onChange(resizing
      ? resize(box, page, box.width + (dx * ratio + dy) * ratio / (ratio * ratio + 1), ratio)
      : move(box, page, box.right + dx, box.bottom + dy));
  }

  function end(event) {
    if (drag?.id === event.pointerId) drag = null;
  }

  function fitSignature() {
    const box = props.box, page = preview();
    const scale = Math.min(1, page.width / box.width, page.height / box.height);
    const width = Math.min(page.width, box.width * scale);
    const height = Math.min(page.height, box.height * scale);
    const next = move({ width, height }, page, box.right, box.bottom);
    if (fitsPage(next, page.width, page.height)) props.onChange(next);
  }

  function edit(key, value) {
    if (disabled() || !Number.isFinite(value)) return;
    const box = props.box;
    if (key === 'right' || key === 'bottom') {
      const next = { ...box, [key]: value };
      props.onChange(move(box, preview(), next.right, next.bottom));
    } else if (value > 0) {
      const ratio = aspect(box);
      props.onChange(resize(box, preview(), key === 'width' ? value : value * ratio, ratio));
    }
  }

  function field(key, label) {
    const [draft, setDraft] = createSignal();
    const value = () => Number.isFinite(props.box?.[key]) ? Number(props.box[key].toFixed(3)) : '';
    return <label>
      {label()}
      <input class="crop-margins-input" type="text" inputmode="decimal" data-getal step="any" min="0" name={key} autocomplete="off"
        disabled={disabled()} value={draft() ?? value()}
        onInput={e => {
          setDraft(e.currentTarget.value);
          edit(key, leesGetal(e.currentTarget.value));
        }}
        onBlur={() => setDraft(undefined)}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.blur();
          }
        }} />
    </label>;
  }

  return <div class="batch-sign-preview">
    <div class="batch-sign-stage" ref={stage}>
      <Show when={preview()} keyed>{page =>
        <div class="batch-sign-page" style={{ width: page.width * page.fit + 'px', height: page.height * page.fit + 'px' }}>
          {page.canvas}
          <Show when={props.image && fits()}>
            <div class="batch-sign-overlay" aria-disabled={!!props.disabled}
              style={{
                right: props.box.right * page.fit + 'px', bottom: props.box.bottom * page.fit + 'px',
                width: props.box.width * page.fit + 'px', height: props.box.height * page.fit + 'px',
              }}
              onPointerDown={start} onPointerMove={update} onPointerUp={end}
              onPointerCancel={end} onLostPointerCapture={end}>
              <img ref={image} src={props.image} draggable={false} alt={t('batchSign.signature', 'Signature')} />
              <span class="batch-sign-handle" title={t('batchSign.resize', 'Resize signature')} />
            </div>
          </Show>
        </div>
      }</Show>
      <Show when={preview() && props.image && props.box && !fits()}>
        <div role="alert" class="batch-sign-warning">
          {t('batchSign.outsidePage', 'The signature does not fit on this page.')}
          <button type="button" class="pref-btn pref-btn-secondary" disabled={props.disabled}
            onClick={fitSignature}>{t('batchSign.fit', 'Fit signature')}</button>
        </div>
      </Show>
    </div>
    <div class="batch-sign-fields">
      {field('right', () => t('batchSign.right', 'Right (pt)'))}
      {field('bottom', () => t('batchSign.bottom', 'Bottom (pt)'))}
      {field('width', () => t('batchSign.width', 'Width (pt)'))}
      {field('height', () => t('batchSign.height', 'Height (pt)'))}
    </div>
  </div>;
}
