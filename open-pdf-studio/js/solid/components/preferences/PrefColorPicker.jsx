import { useTranslation } from '../../../i18n/useTranslation.js';
import { createSignal, onCleanup, Show } from 'solid-js';

import { PALETTE_COLUMNS } from '../../../core/kleurpalet.js';
import FavorieteKleuren from '../FavorieteKleuren.jsx';

export default function PrefColorPicker(props) {
  const { t } = useTranslation('properties');
  const [dropdownOpen, setDropdownOpen] = createSignal(false);
  let colorInputRef;
  let wrapperRef;

  function handleDocClick(e) {
    if (wrapperRef && !wrapperRef.contains(e.target)) {
      setDropdownOpen(false);
    }
  }

  document.addEventListener('mousedown', handleDocClick);
  onCleanup(() => document.removeEventListener('mousedown', handleDocClick));

  const isNone = () => props.noneChecked?.() || false;

  function selectColor(color) {
    props.setValue(color);
    if (props.setNoneChecked) props.setNoneChecked(false);
    setDropdownOpen(false);
  }

  function selectNone() {
    if (props.setNoneChecked) props.setNoneChecked(true);
    setDropdownOpen(false);
  }

  function handleCustomColor() {
    colorInputRef?.click();
  }

  function handleColorInput(e) {
    props.setValue(e.target.value);
    if (props.setNoneChecked) props.setNoneChecked(false);
  }

  function toggleDropdown(e) {
    e.stopPropagation();
    setDropdownOpen(v => !v);
  }

  const colorPreviewStyle = () => {
    if (isNone()) {
      const surfaceColor = getComputedStyle(document.documentElement)
        .getPropertyValue('--theme-surface').trim() || '#fff';
      return {
        background: `linear-gradient(135deg, ${surfaceColor} 45%, #ff0000 45%, #ff0000 55%, ${surfaceColor} 55%)`
      };
    }
    return { 'background-color': props.value() };
  };

  const hexDisplay = () => {
    if (isNone()) return 'None';
    return props.value().toUpperCase();
  };

  return (
    <div class="pref-color-wrapper" ref={wrapperRef}>
      <button
        type="button"
        class="color-picker-button"
        onClick={toggleDropdown}
      >
        <div class="color-preview" style={colorPreviewStyle()} />
        <span class="color-hex">{hexDisplay()}</span>
        <svg class="dropdown-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M6 9l6 6 6-6"/>
        </svg>
      </button>
      <div class="color-palette-dropdown" classList={{ show: dropdownOpen() }}>
        <Show when={props.setNoneChecked}>
          <button type="button" class="color-none-btn" onClick={selectNone}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"/>
              <line x1="4" y1="4" x2="20" y2="20"/>
            </svg>
            None
          </button>
        </Show>
        <div class="color-palette" style="display:flex;gap:2px;padding:2px;">
          {PALETTE_COLUMNS.map(col => (
            <div class="color-column" style="display:flex;flex-direction:column;gap:1px;padding:1px;background:var(--theme-border);border-radius:2px;">
              {col.map(color => (
                <div
                  class="color-swatch"
                  style={{
                    width: '20px',
                    height: '20px',
                    'background-color': color,
                    border: '1px solid rgba(0,0,0,0.15)',
                    cursor: 'pointer',
                    'border-radius': '2px',
                  }}
                  title={color}
                  onClick={() => selectColor(color)}
                  onMouseEnter={(e) => { e.target.style.transform = 'scale(1.2)'; e.target.style.zIndex = '1'; }}
                  onMouseLeave={(e) => { e.target.style.transform = 'scale(1)'; e.target.style.zIndex = '0'; }}
                />
              ))}
            </div>
          ))}
        </div>
        <FavorieteKleuren current={() => (isNone() ? null : props.value())} onPick={selectColor} />
        <button type="button" class="color-custom-btn" onClick={handleCustomColor}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"/>
            <path d="M12 2a10 10 0 0 1 0 20"/>
          </svg>
          {t('moreColors')}
        </button>
      </div>
      <input
        type="color"
        ref={colorInputRef}
        value={props.value()}
        onInput={handleColorInput}
        style="position:absolute;width:0;height:0;opacity:0;pointer-events:none;"
      />
    </div>
  );
}
