import type { FolderFile } from '../lib/files/types';
import type { PlayableItem } from '../lib/playback/start-tracks';

export function playableItemOfFile(file: FolderFile): PlayableItem {
  return file.songId !== null ? { songid: file.songId } : { file: file.path };
}

function tagSummary(file: FolderFile): string {
  const titleOrAlbum = file.tagTitle || file.tagAlbum;
  return [file.tagArtist, titleOrAlbum].filter(Boolean).join(' — ');
}

export function fileSubtitle(file: FolderFile, notInLibraryLabel: string): string {
  const tags = tagSummary(file);
  if (file.songId !== null) return tags;
  return tags ? `${notInLibraryLabel} · ${tags}` : notInLibraryLabel;
}

export function unscannedCount(files: readonly FolderFile[]): number {
  let count = 0;
  for (const file of files) {
    if (file.songId === null) count++;
  }
  return count;
}
