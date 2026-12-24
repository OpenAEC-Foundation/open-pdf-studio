import { createSignal, onMount, Show } from 'solid-js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { activeHouseStyle, canChooseFolder, chooseHouseStyle, clearHouseStyle, houseStyleLogo } from '../../../core/house-style-app.js';
import { showMessage } from '../../stores/dialogStore.js';

// The house style in a dialog (#1628): its name, a button to use it and, on
// the desktop, the choice of the folder. Nothing where there is no house style
// and none can be chosen. props.onApply(style, logo); props.onStyle(style)
// tells the dialog which house style there is.
export default function HouseStyleRow(props) {
  const { t } = useTranslation('dialogs');
  const { t: tc } = useTranslation('common');
  const [style, setStyle] = createSignal(null);
  const take = (s) => { setStyle(s); props.onStyle?.(s); };
  onMount(async () => take(await activeHouseStyle()));

  const choose = async () => {
    try {
      const s = await chooseHouseStyle(t('houseStyle.label'));
      if (s) take(s);
    } catch (e) {
      showMessage(e?.message === 'NO_HOUSE_STYLE' ? t('houseStyle.noFolder') : String(e?.message ?? e), t('houseStyle.label'));
    }
  };
  const clear = async () => { await clearHouseStyle(); take(null); };
  const apply = async () => { const s = style(); props.onApply(s, await houseStyleLogo(s)); };

  return <Show when={style() || canChooseFolder()}>
    <div class="house-style-row">
      <span class="house-style-label">{t('houseStyle.label')}</span>
      <Show when={style()}>
        <span class="house-style-name" title={style().folder || ''}>{style().name}</span>
        <Show when={props.onApply}>
          <button class="pref-btn" disabled={props.disabled} onClick={apply}>{tc('apply')}</button>
        </Show>
      </Show>
      <Show when={canChooseFolder()}>
        <button class="pref-btn" onClick={choose}>{t('workflows.choose')}</button>
        <Show when={style()}><button class="pref-btn" onClick={clear}>{tc('clear')}</button></Show>
      </Show>
    </div>
  </Show>;
}
