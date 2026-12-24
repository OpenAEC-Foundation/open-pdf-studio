import { createSignal, For, onCleanup, Show } from 'solid-js';
import Dialog from '../Dialog.jsx';
import SignatureAppearance from '../SignatureAppearance.jsx';
import { closeDialog, openDialog, showMessage } from '../../stores/dialogStore.js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { getActiveDocument } from '../../../core/state.js';
import { foutMelding, geldigeTijdstempelUrl } from '../../../pdf/handtekeningen/ondertekenen-regels.js';
import '../../../../styles/batch-sign.css';
import { formatTijd } from '../../../pdf/handtekeningen/weergave.js';
import {
  leesKeuzes, bewaarKeuzes, opgeslagenAfbeeldingen, kiesCertificaatbestand, leesCertificaat, voerOndertekeningUit,
  heeftWindowsCertificaten, leesWindowsCertificaten,
} from '../../../pdf/handtekeningen/ondertekenen.js';

const NAAM = 'digital-sign';

/**
 * "Digitaal ondertekenen" (#374): .p12/.pfx met wachtwoord of Windows-certificaat,
 * zichtbaar of onzichtbaar, reden/plaats/contact, formaat en optioneel een
 * tijdstempeldienst. Windows-stijl via Dialog.jsx: verplaatsbaar, sluit niet
 * bij een klik ernaast. Het wachtwoord wordt nooit bewaard.
 */
export default function DigitaalOndertekenenDialog(props) {
  const { t, language } = useTranslation('dialogs');
  const { t: tCommon } = useTranslation('common');
  const v = (sleutel, opties) => t(`digitalSign.${sleutel}`, opties);

  // Na een afgebroken vakkeuze komt de dialoog terug met dezelfde invoer.
  const herstel = props.data?.herstel || null;
  const docId = props.data?.docId ?? null;
  const doc = getActiveDocument();
  const pdf = doc?.pdfDoc;
  const padBijOpenen = doc?.saveTargetPath || doc?.filePath;
  const windowsBeschikbaar = heeftWindowsCertificaten();
  const [windows, setWindows] = createSignal(windowsBeschikbaar && !!herstel?.windows);
  const [lijst, setLijst] = createSignal(herstel?.lijst || []);
  const [keuzes, setKeuzes] = createSignal(herstel?.keuzes || leesKeuzes());
  const [wachtwoord, setWachtwoord] = createSignal(herstel?.wachtwoord || '');
  const [certificaat, setCertificaat] = createSignal(herstel?.certificaat || null);
  const [fout, setFout] = createSignal('');
  const [bezig, setBezig] = createSignal(false);
  const [afbeeldingen, setAfbeeldingen] = createSignal(opgeslagenAfbeeldingen());

  const zet = (veld, waarde) => setKeuzes((k) => ({ ...k, [veld]: waarde }));
  const close = () => closeDialog(NAAM);

  // Een antwoord na sluiten, wisselen van bron of aanpassen van het wachtwoord vervalt.
  let aanvraag = 0;
  onCleanup(() => { aanvraag++; });
  const actief = () => doc && getActiveDocument() === doc && (docId === null || doc.id === docId)
    && doc.pdfDoc === pdf && (doc.saveTargetPath || doc.filePath) === padBijOpenen;
  const vergeetCertificaat = () => {
    aanvraag++;
    setBezig(false);
    setCertificaat(null);
    setFout('');
  };

  function wisselBron(gebruikWindows) {
    vergeetCertificaat();
    setWachtwoord('');
    setLijst([]);
    setWindows(gebruikWindows);
    if (gebruikWindows) lees();
  }

  async function bladeren() {
    const nr = ++aanvraag;
    const pad = await kiesCertificaatbestand();
    if (!pad || nr !== aanvraag || !actief()) return;
    zet('p12', pad);
    vergeetCertificaat();
  }

  async function lees() {
    if (bezig() || !actief()) return null;
    const pad = keuzes().p12;
    if (!windows() && !pad) {
      setFout(v('needCertificate'));
      return null;
    }
    const nr = ++aanvraag;
    setBezig(true);
    setFout('');
    try {
      if (windows()) {
        setCertificaat(null);
        setLijst([]);
        const gevonden = await leesWindowsCertificaten();
        if (nr !== aanvraag || !actief()) return null;
        setLijst(gevonden);
        if (!gevonden.length) setFout(v('windowsEmpty'));
        return null;
      }
      const info = await leesCertificaat(pad, wachtwoord());
      if (nr !== aanvraag || !actief()) return null;
      setCertificaat(info);
      setFout(info.ondersteund ? '' : v('errors.unsupportedKey', { detail: info.sleuteltype }));
      return info;
    } catch (e) {
      if (nr !== aanvraag || !actief()) return null;
      setCertificaat(null);
      if (e?.code === 'afgebroken') return null;
      const { sleutel, opties } = foutMelding(e);
      setFout(t(sleutel, opties));
      return null;
    } finally {
      if (nr === aanvraag) setBezig(false);
    }
  }

  async function onderteken() {
    if (bezig()) return;
    if (windows() && !certificaat()) return;
    const info = certificaat() || (await lees());
    if (!info || keuzes().loadingArt) return;
    if (!info.ondersteund) return;
    if (info.sleutelgebruikOndertekenen === false) {
      setFout(v('errors.keyUsage'));
      return;
    }
    if (!geldigeTijdstempelUrl(keuzes().tijdstempelUrl)) {
      setFout(v('timestampUrlInvalid'));
      return;
    }
    if (!actief()) {
      close();
      return;
    }
    const k = { ...keuzes(), tijdstempelUrl: (keuzes().tijdstempelUrl || '').trim() };
    bewaarKeuzes(k);
    const bron = windows() ? { windows: true } : { wachtwoord: wachtwoord() };
    // Het wachtwoord niet langer in de dialoog laten staan dan nodig.
    setWachtwoord('');
    close();
    const r = await voerOndertekeningUit({ doc, keuzes: k, ...bron, certificaat: info });
    if (r.ok) return;
    if (r.reden === 'vak-afgebroken' && actief()) {
      openDialog(NAAM, { docId, herstel: { keuzes: k, ...bron, certificaat: info, lijst: lijst() } });
      return;
    }
    if (r.reden === 'fout' && r.tekst) showMessage(r.tekst);
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (windows()) return;
      if (certificaat()) onderteken();
      else lees();
    }
  };

  const geldigheid = () => {
    const c = certificaat();
    if (!c) return '';
    return v('validity', {
      from: formatTijd(c.geldigVanUnix, language()) || '',
      to: formatTijd(c.geldigTotUnix, language()) || '',
    });
  };

  function batchSign() {
    const certificate = certificaat();
    const options = keuzes();
    if (bezig() || options.loadingArt || !certificate?.ondersteund || !options.zichtbaar) return;
    if (certificate.sleutelgebruikOndertekenen === false) return setFout(v('errors.keyUsage'));
    if (!geldigeTijdstempelUrl(options.tijdstempelUrl)) return setFout(v('timestampUrlInvalid'));
    const imageUrl = afbeeldingen()[options.afbeelding]?.dataUrl;
    bewaarKeuzes(options);
    const password = certificate.vingerafdruk ? undefined : wachtwoord();
    setWachtwoord('');
    close();
    openDialog('batch-sign', { certificate, options, password, imageUrl });
  }

  const footer = (
    <>
      <button type="button" class="pref-btn pref-btn-secondary" id="open-batch-sign"
        disabled={bezig() || !keuzes().zichtbaar || keuzes().loadingArt || !certificaat()?.ondersteund}
        title={t('batchSign.needCert', 'Read a certificate and choose Visible signature to sign multiple PDFs.')}
        onClick={batchSign}>{t('batchSign.title', 'Batch Sign & Seal')}</button>
      <div class="crop-margins-footer-right">
        <button class="pref-btn pref-btn-primary" id="digital-sign-apply"
          disabled={bezig() || (windows() && !certificaat()) || (certificaat() && !certificaat().ondersteund)}
          onClick={onderteken}>{v('sign')}</button>
        <button class="pref-btn pref-btn-secondary" onClick={close}>{tCommon('cancel')}</button>
      </div>
    </>
  );

  const tekstRij = (label, veld) => (
    <div class="crop-margins-row">
      <label class="crop-margins-label digital-sign-label">{v(label)}</label>
      <input type="text" class="crop-margins-input-wide" spellcheck={false} value={keuzes()[veld]}
        onInput={(e) => zet(veld, e.target.value)} onKeyDown={onKeyDown} />
    </div>
  );

  return (
    <Dialog
      title={v('title')}
      overlayClass="crop-margins-overlay"
      dialogClass="crop-margins-dialog digital-sign-dialog"
      headerClass="crop-margins-header"
      bodyClass="crop-margins-content"
      footerClass="crop-margins-footer"
      onClose={close}
      footer={footer}
    >
      <div class="crop-margins-form">
        <div class="crop-margins-info">{v('info')}</div>

        <fieldset class="pref-fieldset">
          <legend>{v('certificateGroup')}</legend>
          <Show when={windowsBeschikbaar}>
            <label class="pref-checkbox-label">
              <input type="checkbox" autocomplete="off" checked={windows()} onChange={(e) => wisselBron(e.currentTarget.checked)} />
              <span>{v('windowsSource')}</span>
            </label>
          </Show>
          <Show when={windows()} fallback={
            <>
              <div class="crop-margins-row">
                <label class="crop-margins-label digital-sign-label" for="digital-sign-file">{v('certificate')}</label>
                <input id="digital-sign-file" type="text" class="crop-margins-input-wide" readOnly value={keuzes().p12} title={keuzes().p12} />
                <button class="pref-btn pref-btn-secondary digital-sign-knop" disabled={bezig()} onClick={bladeren}>{v('browse')}</button>
              </div>
              <div class="crop-margins-row">
                <label class="crop-margins-label digital-sign-label" for="digital-sign-password">{v('password')}</label>
                <input id="digital-sign-password" type="password" class="crop-margins-input-wide" autocomplete="off" spellcheck={false}
                  value={wachtwoord()} onInput={(e) => { setWachtwoord(e.target.value); vergeetCertificaat(); }} onKeyDown={onKeyDown} />
                <button class="pref-btn pref-btn-secondary digital-sign-knop" disabled={bezig()} onClick={lees}>{v('readCertificate')}</button>
              </div>
            </>
          }>
            <div class="crop-margins-row" aria-busy={bezig()}>
              <select class="crop-margins-input-wide digital-sign-windows" aria-label={v('windowsChoose')} autocomplete="off"
                disabled={bezig() || !lijst().length} value={certificaat()?.vingerafdruk || ''}
                onChange={(e) => {
                  const id = e.currentTarget.value;
                  setCertificaat(lijst().find((c) => c.vingerafdruk === id) || null);
                  setFout('');
                }}>
                <option value="">{bezig() ? tCommon('loading') : v('windowsChoose')}</option>
                <For each={lijst()}>
                  {(c) => <option value={c.vingerafdruk}>
                    {c.naam} · {c.vingerafdruk.slice(0, 12)} · {c.uitgever} · {formatTijd(c.geldigTotUnix, language())}
                  </option>}
                </For>
              </select>
              <button class="pref-btn pref-btn-secondary digital-sign-knop" disabled={bezig()} onClick={lees}>{v('readCertificate')}</button>
            </div>
          </Show>
          <Show when={certificaat()}>
            <div class="digital-sign-cert" aria-live="polite">
              <div><span class="digital-sign-cert-label">{v('signer')}</span> {certificaat().naam}</div>
              <div><span class="digital-sign-cert-label">{v('issuer')}</span> {certificaat().uitgever}</div>
              <div class="protect-pdf-hint">{geldigheid()}</div>
              <Show when={windows()}>
                <div dir="ltr" translate="no" class="protect-pdf-hint">SHA-256: {certificaat().vingerafdruk}</div>
              </Show>
              <Show when={certificaat().sleutelgebruikOndertekenen === false}>
                <div class="protect-pdf-fout">{v('errors.keyUsage')}</div>
              </Show>
            </div>
          </Show>
        </fieldset>

        <fieldset class="pref-fieldset">
          <legend>{v('appearance')}</legend>
          <label class="pref-checkbox-label">
            <input type="radio" name="digital-sign-zichtbaar" checked={!keuzes().zichtbaar} onChange={() => zet('zichtbaar', false)} />
            <span>{v('invisible')}</span>
          </label>
          <label class="pref-checkbox-label">
            <input type="radio" name="digital-sign-zichtbaar" checked={keuzes().zichtbaar} onChange={() => zet('zichtbaar', true)} />
            <span>{v('visible')}</span>
          </label>
          <Show when={keuzes().zichtbaar}>
            <SignatureAppearance value={keuzes()} images={afbeeldingen()} disabled={bezig()}
              onImages={setAfbeeldingen} onChange={(patch) => setKeuzes((k) => ({ ...k, ...patch }))} />
            <div class="protect-pdf-hint">{v('visibleHint')}</div>
          </Show>
        </fieldset>

        <fieldset class="pref-fieldset">
          <legend>{v('details')}</legend>
          {tekstRij('reason', 'reden')}
          {tekstRij('location', 'plaats')}
          {tekstRij('contact', 'contact')}
          <div class="crop-margins-row">
            <label class="crop-margins-label digital-sign-label">{v('format')}</label>
            <select class="crop-margins-input-wide" value={keuzes().subfilter} onChange={(e) => zet('subfilter', e.target.value)}>
              <option value="ETSI.CAdES.detached">{v('formatPades')}</option>
              <option value="adbe.pkcs7.detached">{v('formatPkcs7')}</option>
            </select>
          </div>
          {tekstRij('timestampUrl', 'tijdstempelUrl')}
          <div class="protect-pdf-hint">{v('timestampHint')}</div>
        </fieldset>

        <div class="protect-pdf-hint">{v('afterSigning')}</div>
        {fout() && <div class="protect-pdf-fout" role="alert">{fout()}</div>}
      </div>
    </Dialog>
  );
}
