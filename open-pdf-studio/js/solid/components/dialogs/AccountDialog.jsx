import { Show, For, Switch, Match } from 'solid-js';
import Dialog from '../Dialog.jsx';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { openExtern } from '../../../core/extern-openen.js';
import { account, fase, fout, logIn, logUit, annuleer, sluitAccountVenster } from '../../stores/accountStore.js';
import { initialen, omgevingUrl, aanmeldUrl, foutSleutel } from '../../../account/account-model.js';

/** The window "Sign in with your OpenAEC account", the same in every OpenAEC tool. */
export default function AccountDialog() {
  const { t } = useTranslation('common');
  const a = account;

  const footer = (
    <div class="account-footer">
      <Switch>
        <Match when={a().signedIn}>
          <button type="button" id="account-open-cloud" class="pref-btn pref-btn-secondary" onClick={() => openExtern(a().cloud)}>
            {t('account.openCloud')}
          </button>
          <button type="button" id="account-sign-out" class="pref-btn pref-btn-secondary" disabled={fase() === 'busy'} onClick={logUit}>
            {t('account.signOut')}
          </button>
        </Match>
        <Match when={fase() === 'waiting'}>
          <button type="button" id="account-cancel" class="pref-btn pref-btn-secondary" onClick={annuleer}>
            {t('account.cancel')}
          </button>
        </Match>
        <Match when={true}>
          <button type="button" id="account-later" class="pref-btn pref-btn-secondary" onClick={sluitAccountVenster}>
            {t('account.later')}
          </button>
          <button type="button" id="account-sign-in" class="pref-btn pref-btn-primary" onClick={logIn}>
            {t('account.signIn')}
          </button>
        </Match>
      </Switch>
    </div>
  );

  return (
    <Dialog title={t('account.title')} dialogClass="account-dialog" onClose={sluitAccountVenster} footer={footer}>
      <div class="account-content">
        <Switch>
          <Match when={a().signedIn}>
            <div class="account-person">
              <div class="account-avatar account-avatar-large" aria-hidden="true">{initialen(a())}</div>
              <div class="account-person-text">
                <div class="account-name" id="account-name">{a().name || a().email}</div>
                <Show when={a().name && a().email}>
                  <div class="account-email">{a().email}</div>
                </Show>
              </div>
            </div>
            <p class="account-text">{t('account.signedInText')}</p>
            <div class="account-section-label">{t('account.environments')}</div>
            <Show when={a().environments.length > 0} fallback={<p class="account-muted">{t('account.noEnvironments')}</p>}>
              <ul class="account-environments">
                <For each={a().environments}>
                  {(e) => (
                    <li>
                      <button type="button" class="account-environment" onClick={() => openExtern(omgevingUrl(a(), e.host))}>
                        <span class="account-environment-host">{e.host}</span>
                        <Show when={e.soort}><span class="account-environment-kind">{e.soort}</span></Show>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <Show when={fout()}>
              <p class="account-error" role="alert">{t(`account.${foutSleutel(fout())}`)}</p>
            </Show>
          </Match>
          <Match when={fase() === 'waiting'}>
            <div class="account-waiting" role="status">
              <div class="account-name">{t('account.waitingTitle')}</div>
              <p class="account-text">{t('account.waitingText')}</p>
            </div>
          </Match>
          <Match when={true}>
            <div class="account-person">
              <div class="account-avatar account-avatar-large account-avatar-empty" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="12" cy="8" r="4" />
                  <path stroke-linecap="round" d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" />
                </svg>
              </div>
              <div class="account-person-text">
                <div class="account-name">{t('account.signInTitle')}</div>
                <div class="account-email">{t('account.signInSubtitle')}</div>
              </div>
            </div>
            <p class="account-text">{t('account.signInText')}</p>
            <Show when={fout()}>
              <p class="account-error" role="alert" id="account-error">{t(`account.${foutSleutel(fout())}`)}</p>
            </Show>
            <p class="account-muted">
              {t('account.noAccount')}{' '}
              <button type="button" id="account-create" class="account-link" onClick={() => openExtern(aanmeldUrl(a()))}>
                {t('account.createAccount')}
              </button>
            </p>
          </Match>
        </Switch>
      </div>
    </Dialog>
  );
}
