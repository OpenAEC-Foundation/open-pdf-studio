import { Show, onMount } from 'solid-js';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { account, heeftAccount, openAccountVenster, startAccount } from '../../stores/accountStore.js';
import { initialen, korteNaam } from '../../../account/account-model.js';

const profielIcoon = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
    <circle cx="12" cy="8" r="4" />
    <path stroke-linecap="round" d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" />
  </svg>
);

/** Title bar button for the OpenAEC account: "Sign in" or the initials. The same in every OpenAEC tool. */
export default function AccountButton() {
  const { t } = useTranslation('common');
  onMount(startAccount);

  const titel = () => (account().signedIn
    ? t('account.signedInAs', { name: account().name || account().email || '' })
    : t('account.signInTitle'));

  return (
    <Show when={heeftAccount()}>
      <button id="account-button" class="account-titlebar-btn" tabIndex={-1}
        title={titel()} aria-label={titel()} onClick={openAccountVenster}>
        <span class="account-avatar" classList={{ 'account-avatar-empty': !account().signedIn }} aria-hidden="true">
          {account().signedIn ? initialen(account()) : profielIcoon}
        </span>
        <span>{account().signedIn ? korteNaam(account()) : t('account.signIn')}</span>
      </button>
    </Show>
  );
}
