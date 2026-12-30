<script lang="ts">
  import { untrack } from 'svelte';
  import { getServices } from '../app/context';
  import { isInsideMusicSource } from '../lib/files/paths';
  import type { TagReport } from '../lib/files/tag-inspector.svelte';
  import type { FolderFile } from '../lib/files/types';
  import { m } from '../lib/i18n';
  import Sheet from '../ui/Sheet.svelte';

  let {
    file,
    onclose,
  }: { file: Pick<FolderFile, 'path' | 'filename' | 'songId'> | null; onclose: () => void } =
    $props();

  const { musicSources, tagInspector } = getServices();

  const report = $derived(file ? tagInspector.reportFor(file.path) : undefined);
  const outsideSource = $derived(
    file !== null &&
      file.songId === null &&
      (musicSources.value?.length ?? 0) > 0 &&
      !isInsideMusicSource(file.path, musicSources.value ?? []),
  );
  const isInspecting = $derived(file ? tagInspector.isInspecting(file.path) : false);
  const showLoading = $derived(file !== null && report === undefined && isInspecting);
  const showLoadError = $derived(
    file !== null && report === undefined && !isInspecting && tagInspector.available,
  );
  const banner = $derived(report ? statusBanner(report) : null);

  $effect(() => (file ? musicSources.watch() : undefined));
  $effect(() => {
    if (!file || !tagInspector.available) return;
    const path = file.path;
    untrack(() => {
      if (tagInspector.reportFor(path) !== undefined) return;
      if (tagInspector.isInspecting(path)) return;
      void tagInspector.inspect([path]);
    });
  });

  function statusBanner(current: TagReport): string | null {
    if (current.status === 'unreadable') return m.tag_details_unreadable();
    if (current.status === 'unsupported') return m.tag_details_unsupported();
    if (current.status === 'error') return m.tag_details_read_error();
    if (current.issues.includes('no_tags')) return m.tag_details_no_tags();
    return null;
  }

  const fields = $derived(
    report
      ? [
          {
            key: 'title',
            label: m.tag_details_field_title(),
            value: report.tags.title,
            requiredByKodi: true,
          },
          {
            key: 'artist',
            label: m.tag_details_field_artist(),
            value: report.tags.artist,
            requiredByKodi: false,
          },
          {
            key: 'albumArtist',
            label: m.tag_details_field_album_artist(),
            value: report.tags.albumArtist,
            requiredByKodi: false,
          },
          {
            key: 'album',
            label: m.tag_details_field_album(),
            value: report.tags.album,
            requiredByKodi: false,
          },
          {
            key: 'track',
            label: m.tag_details_field_track(),
            value: report.tags.track,
            requiredByKodi: false,
          },
          {
            key: 'disc',
            label: m.tag_details_field_disc(),
            value: report.tags.disc,
            requiredByKodi: false,
          },
          {
            key: 'year',
            label: m.tag_details_field_year(),
            value: report.tags.year,
            requiredByKodi: false,
          },
          {
            key: 'genre',
            label: m.tag_details_field_genre(),
            value: report.tags.genre,
            requiredByKodi: false,
          },
        ]
      : [],
  );

  function reinspect() {
    if (!file || !tagInspector.available) return;
    void tagInspector.inspect([file.path], { force: true });
  }
</script>

<Sheet open={file !== null} label={m.tag_details_title()} {onclose}>
  <div class="content">
    <header class="header">
      <div class="heading">
        <h2>{m.tag_details_title()}</h2>
        {#if file}
          <p class="filename">{file.filename}</p>
        {/if}
      </div>
      <div class="header-actions">
        <button
          type="button"
          class="button"
          disabled={!file || !tagInspector.available || isInspecting}
          onclick={reinspect}
        >
          {m.tag_details_reinspect()}
        </button>
        <button type="button" class="button" onclick={onclose}>
          {m.tag_details_close()}
        </button>
      </div>
    </header>

    {#if outsideSource}
      <p class="banner" role="status">{m.tag_details_outside_source()}</p>
    {/if}
    {#if showLoading}
      <p class="loading">{m.tag_details_loading()}</p>
    {:else if showLoadError}
      <p class="banner error" role="status">{m.tag_details_read_error()}</p>
    {/if}

    {#if report}
      {#if report.issues.includes('excluded_from_scan')}
        <p class="banner" role="status">{m.tag_details_excluded()}</p>
      {/if}
      {#if report.issues.includes('nomedia')}
        <p class="banner" role="status">{m.tag_details_nomedia()}</p>
      {/if}
      {#if report.issues.includes('not_in_library_path')}
        <p class="banner" role="status">{m.tag_details_not_in_library_path()}</p>
      {/if}
      {#if banner}
        <p class={['banner', { error: report.status !== 'ok' }]} role="status">{banner}</p>
      {/if}
      {#if report.truncated}
        <p class="banner" role="status">{m.tag_details_truncated_warning()}</p>
      {/if}

      <dl class="summary">
        <div class="row">
          <dt>{m.tag_details_container()}</dt>
          <dd>{report.container}</dd>
        </div>
        <div class="row">
          <dt>{m.tag_details_formats()}</dt>
          <dd>
            {report.tagFormats.length > 0 ? report.tagFormats.join(', ') : m.tag_details_none()}
          </dd>
        </div>
        <div class="row">
          <dt>{m.tag_details_artwork()}</dt>
          <dd>{report.hasArtwork ? m.tag_details_yes() : m.tag_details_no()}</dd>
        </div>
      </dl>

      {#if report.status === 'ok'}
        <dl class="fields">
          {#each fields as field (field.key)}
            <div
              class={[
                'row',
                {
                  'missing-title':
                    (field.value === null || field.value === '') && field.requiredByKodi,
                },
              ]}
            >
              <dt>{field.label}</dt>
              <dd>
                {#if field.value === null || field.value === ''}
                  <span class="missing">{m.tag_details_missing()}</span>
                  {#if field.requiredByKodi}
                    <span class="hint">{m.tag_details_required_by_kodi()}</span>
                  {/if}
                {:else}
                  {field.value}
                {/if}
              </dd>
            </div>
          {/each}
        </dl>
      {/if}

      {#if report.presentKeys.length > 0}
        <section class="raw-keys">
          <h3>{m.tag_details_raw_keys()}</h3>
          <ul class="key-list">
            {#each report.presentKeys as key, index (`${key}-${index}`)}
              <li class="key-chip">{key}</li>
            {/each}
          </ul>
        </section>
      {/if}
    {/if}
  </div>
</Sheet>

<style>
  .content {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    width: 100%;
    max-width: 680px;
    margin: 0 auto;
    padding: 0 var(--page-gutter) var(--space-6);
  }
  .header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .heading {
    min-width: 0;
  }
  .heading h2 {
    margin: 0;
    font-size: var(--text-l);
  }
  .filename {
    margin: var(--space-1) 0 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
    overflow-wrap: anywhere;
  }
  .header-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .loading {
    margin: 0;
    color: var(--color-text-muted);
  }
  .banner {
    margin: 0;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-m);
    background: var(--color-surface);
    color: var(--color-text);
    font-size: var(--text-s);
  }
  .banner.error {
    border-color: color-mix(in srgb, var(--color-danger) 45%, transparent);
    background: color-mix(in srgb, var(--color-danger) 8%, var(--color-surface));
    color: var(--color-danger);
  }
  .summary,
  .fields {
    display: flex;
    flex-direction: column;
    margin: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-m);
    background: var(--color-surface);
    overflow: hidden;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(120px, 38%) 1fr;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border-top: 1px solid var(--color-border);
  }
  .row:first-child {
    border-top: 0;
  }
  .row.missing-title {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
  }
  dt {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  dd {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
    margin: 0;
    overflow-wrap: anywhere;
  }
  .missing {
    color: var(--color-text-muted);
    font-style: italic;
  }
  .missing-title .missing {
    color: var(--color-accent);
    font-weight: 600;
    font-style: normal;
  }
  .hint {
    color: var(--color-accent);
    font-size: var(--text-s);
  }
  .raw-keys h3 {
    margin: 0 0 var(--space-2);
    color: var(--color-text-muted);
    font-size: var(--text-s);
    font-weight: 600;
  }
  .key-list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .key-chip {
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-s);
    background: var(--color-surface-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: var(--text-s);
  }
</style>
