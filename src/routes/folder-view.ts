import type { FolderExclusionReason, TagReport } from '../lib/files/tag-inspector.svelte';
import type { FolderFile } from '../lib/files/types';
import type { PlayableItem } from '../lib/playback/start-tracks';

export const AUTO_INSPECT_LIMIT = 25;

export type DiagnosticLabels = {
  outsideSource: string;
  excludedFromScan: string;
  nomedia: string;
  notInLibraryPath: string;
  noTags: string;
  missingTitle: string;
  truncatedNoTitle: string;
  unreadable: string;
  unsupported: string;
  hasTags: string;
};

export function playableItemOfFile(file: FolderFile): PlayableItem {
  return file.songId !== null ? { songid: file.songId } : { file: file.path };
}

function tagSummary(file: FolderFile): string {
  const titleOrAlbum = file.tagTitle || file.tagAlbum;
  return [file.tagArtist, titleOrAlbum].filter(Boolean).join(' — ');
}

export type SubtitleOptions = {
  outsideSource?: boolean;
  folderReason?: FolderExclusionReason | null;
};

export function fileSubtitle(
  file: FolderFile,
  notInLibraryLabel: string,
  report?: TagReport,
  diagnostics?: DiagnosticLabels,
  options?: SubtitleOptions,
): string {
  const tags = tagSummary(file);
  if (file.songId !== null) return tags;
  if (options?.outsideSource && diagnostics) {
    return `${notInLibraryLabel} · ${diagnostics.outsideSource}`;
  }
  if (report && diagnostics) {
    if (report.issues.includes('excluded_from_scan')) {
      return `${notInLibraryLabel} · ${diagnostics.excludedFromScan}`;
    }
    if (report.issues.includes('nomedia')) {
      return `${notInLibraryLabel} · ${diagnostics.nomedia}`;
    }
    if (report.issues.includes('not_in_library_path')) {
      return `${notInLibraryLabel} · ${diagnostics.notInLibraryPath}`;
    }
    if (
      report.issues.includes('unreadable') ||
      report.issues.includes('read_error') ||
      report.status === 'unreadable' ||
      report.status === 'error'
    ) {
      return `${notInLibraryLabel} · ${diagnostics.unreadable}`;
    }
    if (report.issues.includes('unsupported_format') || report.status === 'unsupported') {
      return `${notInLibraryLabel} · ${diagnostics.unsupported}`;
    }
    if (report.issues.includes('no_tags')) {
      return `${notInLibraryLabel} · ${diagnostics.noTags}`;
    }
    if (report.truncated && !report.tags.title) {
      return `${notInLibraryLabel} · ${diagnostics.truncatedNoTitle}`;
    }
    if (!report.tags.title) {
      const found = [report.tags.artist, report.tags.album].filter(Boolean).join(' — ');
      return found
        ? `${notInLibraryLabel} · ${diagnostics.missingTitle} · ${found}`
        : `${notInLibraryLabel} · ${diagnostics.missingTitle}`;
    }
    if (report.status === 'ok') {
      return `${notInLibraryLabel} · ${diagnostics.hasTags}`;
    }
  }
  if (options?.folderReason && diagnostics) {
    if (options.folderReason === 'excluded_from_scan') {
      return `${notInLibraryLabel} · ${diagnostics.excludedFromScan}`;
    }
    if (options.folderReason === 'nomedia') {
      return `${notInLibraryLabel} · ${diagnostics.nomedia}`;
    }
    return `${notInLibraryLabel} · ${diagnostics.notInLibraryPath}`;
  }
  return tags ? `${notInLibraryLabel} · ${tags}` : notInLibraryLabel;
}

export type SubtitleTone = 'normal' | 'muted' | 'warning' | 'error';

export function isActionableTagIssue(report: TagReport): boolean {
  if (report.status !== 'ok') return true;
  return (
    report.issues.includes('no_tags') ||
    report.issues.includes('missing_title') ||
    !report.tags.title
  );
}

export function fileSubtitleTone(
  file: FolderFile,
  report?: TagReport,
  options?: SubtitleOptions,
): SubtitleTone {
  if (file.songId !== null) return 'normal';
  if (options?.outsideSource) return 'muted';
  if (!report) return 'muted';
  if (
    report.issues.includes('excluded_from_scan') ||
    report.issues.includes('nomedia') ||
    report.issues.includes('not_in_library_path')
  ) {
    return 'muted';
  }
  if (
    report.issues.includes('unreadable') ||
    report.issues.includes('read_error') ||
    report.status === 'unreadable' ||
    report.status === 'error'
  ) {
    return 'error';
  }
  if (
    report.issues.includes('unsupported_format') ||
    report.status === 'unsupported' ||
    report.issues.includes('no_tags') ||
    !report.tags.title ||
    report.status === 'ok'
  ) {
    return 'warning';
  }
  return 'muted';
}

export function unscannedCount(files: readonly FolderFile[]): number {
  let count = 0;
  for (const file of files) {
    if (file.songId === null) count++;
  }
  return count;
}
