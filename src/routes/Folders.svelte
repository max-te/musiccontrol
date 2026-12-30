<script lang="ts">
  import AlertCircle from '@lucide/svelte/icons/alert-circle';
  import Check from '@lucide/svelte/icons/check';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import Folder from '@lucide/svelte/icons/folder';
  import FolderArchive from '@lucide/svelte/icons/folder-archive';
  import HardDrive from '@lucide/svelte/icons/hard-drive';
  import Info from '@lucide/svelte/icons/info';
  import Music from '@lucide/svelte/icons/music';
  import Play from '@lucide/svelte/icons/play';
  import Shuffle from '@lucide/svelte/icons/shuffle';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { FolderNotFoundError } from '../lib/files/files-service';
  import {
    breadcrumbsFor,
    displayName,
    isArchiveRoot,
    isInsideMusicSource,
    parentFolder,
  } from '../lib/files/paths';
  import type { FolderFile, FolderListing } from '../lib/files/types';
  import { m } from '../lib/i18n';
  import { hrefFor } from '../lib/router/router.svelte';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import Cover from '../ui/Cover.svelte';
  import { formatDuration } from '../ui/format';
  import IconButton from '../ui/IconButton.svelte';
  import ResourceState from '../ui/ResourceState.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';
  import BackButton from './BackButton.svelte';
  import { enqueueItemActions } from './enqueue';
  import {
    AUTO_INSPECT_LIMIT,
    fileSubtitle,
    fileSubtitleTone,
    isActionableTagIssue,
    playableItemOfFile,
    unscannedCount,
    type DiagnosticLabels,
  } from './folder-view';
  import LibrarySectionTitle from './LibrarySectionTitle.svelte';
  import TrackMenu, { type TrackMenuTarget } from './TrackMenu.svelte';

  let { path }: { path: string | null } = $props();

  const { musicSources, folder, playback, queue, connection, artwork, tagInspector } =
    getServices();
  const uid = $props.id();

  const currentFolder = $derived(path === null ? null : folder(path));
  const sources = $derived(musicSources.value ?? []);
  const parent = $derived(path === null ? null : parentFolder(path, sources));
  const crumbs = $derived(path === null ? [] : breadcrumbsFor(path, sources, m.nav_folders()));
  const title = $derived(path === null ? m.nav_folders() : displayName(path));
  const canControl = $derived(connection.status === 'connected');
  const unscannedPaths = $derived(
    currentFolder?.value
      ? currentFolder.value.files.filter((f) => f.songId === null).map((f) => f.path)
      : [],
  );
  const uncheckedPaths = $derived(
    unscannedPaths.filter((p) => tagInspector.reportFor(p) === undefined),
  );
  const folderReason = $derived(
    path === null ? null : (tagInspector.folderReasonFor(path) ?? null),
  );
  const folderReasonPrefix = $derived(
    folderReason === 'excluded_from_scan'
      ? `${m.folders_tag_excluded()} · `
      : folderReason === 'nomedia'
        ? `${m.folders_tag_nomedia()} · `
        : folderReason === 'not_in_library_path'
          ? `${m.folders_banner_not_in_library_path()} `
          : '',
  );
  const checkedCount = $derived(unscannedPaths.length - uncheckedPaths.length);
  const isCheckingFolder = $derived(unscannedPaths.some((p) => tagInspector.isInspecting(p)));
  const actionableIssueCount = $derived.by(() => {
    let count = 0;
    for (const filePath of unscannedPaths) {
      const report = tagInspector.reportFor(filePath);
      if (report && isActionableTagIssue(report)) count++;
    }
    return count;
  });
  let attemptedPath = $state<string | null>(null);
  const bannerState = $derived.by((): 'idle' | 'checking' | 'failed' | 'done' => {
    if (isCheckingFolder || tagInspector.inspectingCount > 0) return 'checking';
    if (uncheckedPaths.length === 0) return 'done';
    if (attemptedPath === path) return 'failed';
    return 'idle';
  });
  const diagnosticLabels = $derived<DiagnosticLabels>({
    outsideSource: m.folders_tag_outside_source(),
    excludedFromScan: m.folders_tag_excluded(),
    nomedia: m.folders_tag_nomedia(),
    notInLibraryPath: m.folders_tag_not_in_library_path(),
    noTags: m.folders_tag_no_tags(),
    missingTitle: m.folders_tag_missing_title(),
    truncatedNoTitle: m.folders_tag_truncated_no_title(),
    unreadable: m.folders_tag_unreadable(),
    unsupported: m.folders_tag_unsupported(),
    hasTags: m.folders_tag_has_tags(),
  });

  let fileMenu = $state<TrackMenuTarget | null>(null);
  let folderMenu = $state<{ files: readonly FolderFile[]; trigger: HTMLElement | null } | null>(
    null,
  );

  $effect(() => musicSources.watch());
  $effect(() => currentFolder?.watch());
  $effect(() => {
    if (!path || !tagInspector.available || unscannedPaths.length === 0) return;
    void tagInspector.checkFolder(path);
    if (unscannedPaths.length <= AUTO_INSPECT_LIMIT) {
      void tagInspector.inspect(unscannedPaths);
    }
  });

  function countText(files: readonly FolderFile[]): string {
    const total =
      files.length === 1
        ? m.folders_file_count_one()
        : m.folders_file_count_other({ count: files.length });
    const unscanned = unscannedCount(files);
    return unscanned > 0 ? `${total} · ${m.folders_unscanned_count({ count: unscanned })}` : total;
  }

  async function checkFolderTags(force = false) {
    if (!path || unscannedPaths.length === 0) return;
    attemptedPath = path;
    await tagInspector.inspect(unscannedPaths, force ? { force: true } : undefined);
  }

  function fileMeta(file: FolderFile): {
    subtitle: string;
    tone: ReturnType<typeof fileSubtitleTone>;
  } {
    const report = tagInspector.reportFor(file.path);
    const outsideSource = sources.length > 0 && !isInsideMusicSource(file.path, sources);
    return {
      subtitle: fileSubtitle(file, m.folders_not_in_library(), report, diagnosticLabels, {
        outsideSource,
        folderReason,
      }),
      tone: fileSubtitleTone(file, report, { outsideSource, folderReason }),
    };
  }

  function playFiles(files: readonly FolderFile[], startIndex: number, shuffled = false) {
    const items = files.map(playableItemOfFile);
    void withErrorToast(
      () =>
        shuffled
          ? playback.playItems(items, 0, { shuffled: true })
          : playback.playItems(items, startIndex),
      m.toast_playback_failed(),
    );
  }
</script>

{#snippet directoryContent(data: FolderListing)}
  <header class="folder-header">
    <div class="title-row">
      <BackButton fallback={{ name: 'folders', path: parent }} />
      <h1>{title}</h1>
    </div>

    <nav class="crumbs" aria-label={m.nav_folders()}>
      {#each crumbs as crumb, index (`${crumb.path ?? 'root'}:${index}`)}
        {#if index > 0}<ChevronRight size={16} aria-hidden="true" />{/if}
        {#if index === crumbs.length - 1}
          <span class="crumb-current" aria-current="location">{crumb.label}</span>
        {:else}
          <a class="crumb" href={hrefFor({ name: 'folders', path: crumb.path })}>{crumb.label}</a>
        {/if}
      {/each}
    </nav>

    <p class="meta">{countText(data.files)}</p>

    <div class="actions">
      <button
        type="button"
        class="button primary"
        disabled={!canControl || data.files.length === 0}
        onclick={() => playFiles(data.files, 0)}
      >
        <Play size={20} aria-hidden="true" />
        {m.album_play()}
      </button>
      <button
        type="button"
        class="button"
        disabled={!canControl || data.files.length === 0}
        onclick={() => playFiles(data.files, 0, true)}
      >
        <Shuffle size={20} aria-hidden="true" />
        {m.album_shuffle()}
      </button>
      <IconButton
        label={m.more_actions()}
        disabled={!canControl || data.files.length === 0}
        onclick={(event) => (folderMenu = { files: data.files, trigger: event.currentTarget })}
      >
        <Ellipsis />
      </IconButton>
    </div>
  </header>

  {#if tagInspector.available && unscannedPaths.length > 0}
    <div class={['tag-check-banner', { error: bannerState === 'failed' }]} role="status">
      {#if bannerState === 'failed'}
        <AlertCircle size={16} aria-hidden="true" />
        <span class="tag-check-text">
          {uncheckedPaths.length === 1
            ? m.folders_check_tags_failed_one()
            : m.folders_check_tags_failed({ count: uncheckedPaths.length })}
        </span>
      {:else if bannerState === 'checking'}
        <Info size={16} aria-hidden="true" />
        <span class="tag-check-text">
          {m.folders_check_tags_progress({
            checked: checkedCount,
            total: unscannedPaths.length,
          })}
        </span>
      {:else if bannerState === 'done'}
        <Check size={16} aria-hidden="true" />
        <span class="tag-check-text">
          {folderReasonPrefix}{unscannedPaths.length === 1
            ? actionableIssueCount === 0
              ? m.folders_check_tags_done_clean_one()
              : m.folders_check_tags_done_issues_one()
            : actionableIssueCount === 0
              ? m.folders_check_tags_done_clean({ total: unscannedPaths.length })
              : m.folders_check_tags_done_issues({
                  total: unscannedPaths.length,
                  issues: actionableIssueCount,
                })}
        </span>
      {:else}
        <Info size={16} aria-hidden="true" />
        <span class="tag-check-text">
          {folderReasonPrefix}{uncheckedPaths.length === 1
            ? m.folders_check_tags_notice_one()
            : m.folders_check_tags_notice({ count: uncheckedPaths.length })}
        </span>
      {/if}
      <button
        type="button"
        class="button tag-check-button"
        disabled={bannerState === 'checking'}
        onclick={() => void checkFolderTags(bannerState === 'done')}
      >
        {#if bannerState === 'checking'}
          {m.folders_checking_tags()}
        {:else if bannerState === 'done' || bannerState === 'failed'}
          {m.tag_details_reinspect()}
        {:else}
          {m.folders_check_tags()}
        {/if}
      </button>
    </div>
  {/if}

  {#if data.dirs.length === 0 && data.files.length === 0}
    <p class="message">{m.folders_empty()}</p>
  {:else}
    <ul class="list">
      {#each data.dirs as dir (dir.path)}
        <li>
          <a class="row link-row" href={hrefFor({ name: 'folders', path: dir.path })}>
            <span class="lead">
              {#if isArchiveRoot(dir.path)}
                <FolderArchive aria-hidden="true" />
              {:else}
                <Folder aria-hidden="true" />
              {/if}
            </span>
            <span class="text">
              <span class="name">{dir.name}</span>
            </span>
            <ChevronRight class="chevron" aria-hidden="true" />
          </a>
        </li>
      {/each}
      {#each data.files as file, index (file.path)}
        <li class="file-item">
          <button
            type="button"
            class="row file-row"
            disabled={!canControl}
            onclick={() => playFiles(data.files, index)}
          >
            <span class="lead">
              {#if file.artwork}
                <Cover
                  src={artwork(file.artwork)}
                  placeholder={placeholderFor(file.tagAlbum || file.filename)}
                  alt=""
                  size="thumb"
                />
              {:else}
                <Music aria-hidden="true" />
              {/if}
            </span>
            <span class="text">
              <span class="name" id="{uid}-file-{index}">{file.filename}</span>
              <span class={['sub', fileMeta(file).tone]}>
                {fileMeta(file).subtitle}
              </span>
            </span>
            {#if file.duration > 0}
              <span class="duration">{formatDuration(file.duration)}</span>
            {/if}
          </button>
          <IconButton
            label={m.more_actions()}
            describedby="{uid}-file-{index}"
            disabled={!canControl}
            onclick={(event) =>
              (fileMenu = { title: file.filename, file, trigger: event.currentTarget })
            }
          >
            <Ellipsis />
          </IconButton>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#if path === null}
  <header class="root-header">
    <LibrarySectionTitle title={m.nav_folders()} />
  </header>
  <ResourceState resource={musicSources} errorMessage={m.folders_sources_load_error()}>
    {#snippet children(items)}
      {#if items.length === 0}
        <p class="message">{m.folders_sources_empty()}</p>
      {:else}
        <ul class="list">
          {#each items as source (source.path)}
            <li>
              <a class="row link-row" href={hrefFor({ name: 'folders', path: source.path })}>
                <span class="lead"><HardDrive aria-hidden="true" /></span>
                <span class="text">
                  <span class="name">{source.label}</span>
                  {#if source.path !== source.label}
                    <span class="sub">{source.path}</span>
                  {/if}
                </span>
                <ChevronRight class="chevron" aria-hidden="true" />
              </a>
            </li>
          {/each}
        </ul>
      {/if}
    {/snippet}
  </ResourceState>
{:else if currentFolder}
  {#if currentFolder.value === null && currentFolder.error instanceof FolderNotFoundError}
    <div class="title-row">
      <BackButton fallback={{ name: 'folders', path: parent }} />
      <h1>{title}</h1>
    </div>
    <div class="not-found">
      <p>{m.folders_not_found()}</p>
      <a class="button" href={hrefFor({ name: 'folders', path: null })}>
        {m.folders_back_to_sources()}
      </a>
    </div>
  {:else}
    <ResourceState resource={currentFolder} errorMessage={m.folders_load_error()}>
      {#snippet children(data)}
        {@render directoryContent(data)}
      {/snippet}
    </ResourceState>
  {/if}
{/if}

<TrackMenu target={fileMenu} onclose={() => (fileMenu = null)} />
<ActionSheet
  open={folderMenu !== null}
  {title}
  actions={
    folderMenu
      ? enqueueItemActions(queue, folderMenu.files.map(playableItemOfFile), !canControl)
      : []
  }
  onclose={() => (folderMenu = null)}
  trigger={folderMenu?.trigger ?? null}
/>

<style>
  .root-header,
  .folder-header {
    margin-bottom: var(--space-4);
  }
  .title-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-left: calc(var(--space-3) * -1);
  }
  h1 {
    margin: 0;
    font-size: var(--text-xl);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .crumbs {
    display: flex;
    align-items: center;
    margin: calc(var(--space-1) * -1) calc(var(--space-2) * -1) 0;
    overflow-x: auto;
    color: var(--color-text-muted);
    font-size: var(--text-s);
    white-space: nowrap;
  }
  .crumbs :global(svg) {
    flex: none;
  }
  .crumb,
  .crumb-current {
    display: inline-flex;
    flex: none;
    align-items: center;
    min-height: var(--touch);
    padding: 0 var(--space-2);
    border-radius: var(--radius-s);
  }
  .crumb {
    justify-content: center;
    min-width: var(--touch);
    color: var(--color-text-muted);
    text-decoration: none;
  }
  .crumb:focus-visible {
    outline-offset: -2px;
  }
  .crumb:active {
    background: var(--color-surface-2);
  }
  @media (hover: hover) {
    .crumb:hover {
      background: var(--color-surface);
      color: var(--color-text);
    }
  }
  .crumb-current {
    color: var(--color-text);
  }
  .meta {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
    font-variant-numeric: tabular-nums;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-3);
  }
  .tag-check-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-m);
    background: var(--color-surface);
    color: var(--color-text);
    font-size: var(--text-s);
  }
  .tag-check-banner.error {
    border-color: color-mix(in srgb, var(--color-danger) 45%, transparent);
    background: color-mix(in srgb, var(--color-danger) 8%, var(--color-surface));
    color: var(--color-danger);
  }
  .tag-check-banner :global(svg) {
    flex: none;
    color: var(--color-accent);
  }
  .tag-check-banner.error :global(svg) {
    color: var(--color-danger);
  }
  .tag-check-text {
    flex: 1 1 12rem;
    font-variant-numeric: tabular-nums;
  }
  .tag-check-button {
    flex: none;
    margin-inline-start: auto;
  }
  .list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .file-item {
    display: flex;
    align-items: center;
  }
  .row {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    min-height: 64px;
    padding: var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    color: inherit;
    text-align: start;
    text-decoration: none;
  }
  .file-row {
    cursor: pointer;
  }
  @media (hover: hover) {
    .row:hover:not(:disabled) {
      background: var(--color-surface);
    }
  }
  .row:active:not(:disabled) {
    background: var(--color-surface-2);
  }
  .row:disabled {
    opacity: 0.5;
  }
  .lead {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 64px;
    min-height: 44px;
    color: var(--color-text-muted);
  }
  .text {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }
  .name,
  .sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sub {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .sub.warning {
    color: var(--color-accent);
  }
  .sub.error {
    color: var(--color-danger);
  }
  .duration {
    flex: none;
    color: var(--color-text-muted);
    font-size: var(--text-s);
    font-variant-numeric: tabular-nums;
  }
  .row :global(.chevron) {
    flex: none;
    color: var(--color-text-muted);
  }
  .message,
  .not-found {
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
  .not-found {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
  }
</style>
