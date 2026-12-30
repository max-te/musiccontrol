<script lang="ts">
  import { getServices } from '../app/context';
  import { resolveEndpoints } from '../lib/connection/endpoints';
  import { probeKodi } from '../lib/connection/probe';
  import {
    chooseLanguage,
    currentLanguageChoice,
    getLocale,
    m,
    type LanguageChoice,
  } from '../lib/i18n';
  import type { VolumeControlStyle } from '../lib/playback/volume-control.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';
  import { mirrorStatusView } from './mirror-status';
  import { formFromOverrides, overridesFromForm } from './settings-form';

  const services = getServices();
  const { connection, maintenance, mirror, mediaSession, volumeControl } = services;
  const mirrorView = $derived(mirrorStatusView(mirror, getLocale()));
  const mirrorBusy = $derived(mirror.status === 'checking' || mirror.status === 'syncing');
  const libraryChanged = $derived(
    mirror.libraryChangedAt !== null
      ? new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(
          mirror.libraryChangedAt,
        )
      : null,
  );

  let form = $state(formFromOverrides(services.overrides));
  let invalidField = $state<'httpPort' | 'wsPort' | null>(null);
  let test = $state<
    | { state: 'idle' }
    | { state: 'testing' }
    | { state: 'ok'; version: string }
    | { state: 'failed'; error: string }
  >({ state: 'idle' });
  let kodiVersion = $state<string | null>(null);
  const language = currentLanguageChoice(localStorage);

  $effect(() => {
    if (connection.status === 'connected') {
      services.describeKodi().then(
        (version) => (kodiVersion = version),
        (error: unknown) => console.warn('Kodi version lookup failed', error),
      );
    }
  });

  function parsed() {
    const result = overridesFromForm(form);
    invalidField = result.ok ? null : result.field;
    return result.ok ? result.value : null;
  }

  async function runTest() {
    const overrides = parsed();
    if (!overrides) return;
    test = { state: 'testing' };
    const { httpRpcUrl } = resolveEndpoints(location, overrides, import.meta.env.DEV);
    try {
      test = { state: 'ok', version: await probeKodi(httpRpcUrl) };
    } catch (error) {
      test = { state: 'failed', error: error instanceof Error ? error.message : String(error) };
    }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    const overrides = parsed();
    if (overrides) services.saveOverrides(overrides);
  }

  function clean() {
    if (confirm(m.settings_clean_confirm())) {
      void withErrorToast(() => maintenance.startClean(), m.toast_action_failed());
    }
  }
</script>

<h1>{m.settings_title()}</h1>

<section>
  <h2>{m.settings_library()}</h2>
  {#if libraryChanged !== null}
    <p class="hint">{m.settings_library_last_changed({ when: libraryChanged })}</p>
  {/if}
  <div class="row">
    <button
      type="button"
      class="button"
      disabled={maintenance.busy || connection.status !== 'connected'}
      onclick={() => void withErrorToast(() => maintenance.startScan(), m.toast_action_failed())}
    >
      {m.settings_scan()}
    </button>
    <button
      type="button"
      class="button"
      disabled={maintenance.busy || connection.status !== 'connected'}
      onclick={clean}
    >
      {m.settings_clean()}
    </button>
  </div>
  {#if maintenance.status !== 'idle'}
    <p class="status" role="status">
      <span class="spinner" aria-hidden="true"></span>
      {maintenance.status === 'scanning' ? m.settings_scanning() : m.settings_cleaning()}
    </p>
  {/if}
</section>

<section>
  <h2>{m.settings_mirror()}</h2>
  <p class="status" role="status">
    {#if mirrorView.kind === 'syncing'}
      <span class="spinner" aria-hidden="true"></span>
      {m.settings_mirror_syncing({ done: mirrorView.done, total: mirrorView.total })}
    {:else if mirrorView.kind === 'failed'}
      {#if mirrorView.count !== undefined && mirrorView.when !== undefined}
        {m.settings_mirror_ready({ count: mirrorView.count, when: mirrorView.when })}<br />
      {/if}
      <span class="error">
        {#if mirrorView.reason === 'storage'}
          {m.settings_mirror_failed_storage()}
        {:else if mirrorView.reason === 'kodi'}
          {m.settings_mirror_failed_kodi()}
        {:else}
          {m.settings_mirror_failed_connection()}
        {/if}
      </span>
    {:else if mirrorView.kind === 'unavailable'}
      {m.settings_mirror_unavailable()}
    {:else if mirrorView.kind === 'ready'}
      {m.settings_mirror_ready({ count: mirrorView.count, when: mirrorView.when })}
    {:else}
      {m.settings_mirror_none()}
    {/if}
  </p>
  <div class="row">
    <button
      type="button"
      class="button"
      disabled={mirrorBusy ||
        maintenance.busy ||
        !mirror.available ||
        connection.status !== 'connected'}
      onclick={() => void mirror.check({ force: true })}
    >
      {m.settings_mirror_reload()}
    </button>
  </div>
</section>

<section>
  <h2>{m.settings_connection()}</h2>
  <dl>
    <dt>{m.settings_mode()}</dt>
    <dd>
      {connection.mode === 'websocket'
        ? m.settings_mode_websocket()
        : connection.mode === 'http'
          ? m.settings_mode_http()
          : m.settings_mode_none()}
    </dd>
  </dl>
  {#if connection.mode === 'http'}
    <p class="hint">{m.settings_mode_http_hint()}</p>
  {/if}

  <form onsubmit={save}>
    <label>
      <span>{m.settings_host()}</span>
      <input
        type="text"
        inputmode="url"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        placeholder={location.hostname}
        bind:value={form.host}
      />
      <small>{m.settings_host_hint()}</small>
    </label>
    <div class="ports">
      <label>
        <span>{m.settings_http_port()}</span>
        <input
          type="text"
          inputmode="numeric"
          placeholder="8080"
          aria-invalid={invalidField === 'httpPort'}
          bind:value={form.httpPort}
        />
      </label>
      <label>
        <span>{m.settings_ws_port()}</span>
        <input
          type="text"
          inputmode="numeric"
          placeholder="9090"
          aria-invalid={invalidField === 'wsPort'}
          bind:value={form.wsPort}
        />
      </label>
    </div>
    {#if invalidField}
      <p class="error" role="alert">{m.settings_invalid_port()}</p>
    {/if}
    <div class="row">
      <button
        type="button"
        class="button"
        onclick={() => void runTest()}
        disabled={test.state === 'testing'}
      >
        {test.state === 'testing' ? m.settings_testing() : m.settings_test()}
      </button>
      <button type="submit" class="button primary">{m.settings_save()}</button>
    </div>
    {#if test.state === 'ok'}
      <p class="ok" role="status">{m.settings_test_ok({ version: test.version })}</p>
    {:else if test.state === 'failed'}
      <p class="error" role="alert">{m.settings_test_failed({ error: test.error })}</p>
    {/if}
  </form>
</section>

<section>
  <h2>{m.settings_media_keys()}</h2>
  {#if mediaSession.available}
    <label class="toggle">
      <input
        type="checkbox"
        checked={mediaSession.enabled}
        onchange={(event) => mediaSession.setEnabled(event.currentTarget.checked)}
      />
      {m.settings_media_keys_toggle()}
    </label>
    <p class="hint">{m.settings_media_keys_hint()}</p>
  {:else}
    <p class="hint">{m.settings_media_keys_unavailable()}</p>
  {/if}
</section>

<section>
  <h2>{m.settings_volume()}</h2>
  <select
    aria-label={m.settings_volume()}
    value={volumeControl.style}
    onchange={(event) => volumeControl.setStyle(event.currentTarget.value as VolumeControlStyle)}
  >
    <option value="slider">{m.settings_volume_slider()}</option>
    <option value="buttons">{m.settings_volume_buttons()}</option>
  </select>
  <p class="hint">{m.settings_volume_hint()}</p>
</section>

<section>
  <h2>{m.settings_language()}</h2>
  <select
    aria-label={m.settings_language()}
    value={language}
    onchange={(event) => chooseLanguage(event.currentTarget.value as LanguageChoice)}
  >
    <option value="auto">{m.settings_language_auto()}</option>
    <option value="de">Deutsch</option>
    <option value="en">English</option>
  </select>
</section>

<section>
  <h2>{m.settings_about()}</h2>
  <dl>
    <dt>{m.settings_app_version()}</dt>
    <dd>{__APP_VERSION__}</dd>
    <dt>{m.settings_kodi_version()}</dt>
    <dd>{kodiVersion ?? '–'}</dd>
  </dl>
</section>

<style>
  h1 {
    margin: 0 0 var(--space-4);
    font-size: var(--text-xl);
  }
  section {
    display: grid;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
    padding: var(--space-4);
    border-radius: var(--radius-l);
    background: var(--color-surface);
  }
  h2 {
    margin: 0;
    font-size: var(--text-m);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  form {
    display: grid;
    gap: var(--space-3);
  }
  label {
    display: grid;
    gap: var(--space-1);
  }
  label span {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  input,
  select {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-m);
    background: var(--color-surface-2);
    font-size: 1rem; /* ≥16px prevents iOS zoom on focus */
  }
  .toggle {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch);
  }
  .toggle input {
    flex: none;
    width: 22px;
    min-width: 22px;
    height: 22px;
    min-height: 0;
    padding: 0;
    accent-color: var(--color-accent);
  }
  input[aria-invalid='true'] {
    border-color: var(--color-danger);
  }
  small,
  .hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .ports {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-2) var(--space-4);
    margin: 0;
  }
  dt {
    color: var(--color-text-muted);
  }
  dd {
    margin: 0;
  }
  .status {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
  }
  .spinner {
    width: 16px;
    height: 16px;
    border: 2px solid var(--color-text-muted);
    border-top-color: transparent;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .ok {
    margin: 0;
    color: var(--color-accent);
  }
  .error {
    margin: 0;
    color: var(--color-danger);
  }
</style>
