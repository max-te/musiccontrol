import type { Locator } from '@playwright/test';
import { ActionSheet, Button, Link, NameDialog } from './atoms';
import { ReorderableTrackList } from './lists';
import { NamedChildren } from './utility';

export function TabBar() {
  return (parent: Locator) => {
    const locator = parent.getByRole('navigation');
    return {
      locator,
      tabs: locator.getByRole('link'),
      ...NamedChildren({
        library: Link({ name: 'Mediathek', exact: true }),
        search: Link({ name: 'Suche', exact: true }),
        settings: Link({ name: 'Einstellungen', exact: true }),
      })(locator),
    };
  };
}

export function MiniPlayer() {
  return (parent: Locator) => {
    const locator = parent.getByRole('region', { name: 'Läuft gerade' });
    const openButton = locator.locator('button.open');
    const title = locator.locator('.title');
    return {
      locator,
      openButton,
      title,
      async open() {
        await openButton.click();
      },
    };
  };
}

/** The navigation of wide windows. It replaces the tab bar. */
export function Sidebar() {
  return (parent: Locator) => {
    const locator = parent.getByRole('navigation');
    return {
      locator,
      links: locator.getByRole('link'),
      ...NamedChildren({
        albums: Link({ name: 'Alben', exact: true }),
        folders: Link({ name: 'Ordner', exact: true }),
        settings: Link({ name: 'Einstellungen', exact: true }),
      })(locator),
    };
  };
}

/** The player of wide windows. It replaces the mini player. */
export function PlayerBar() {
  return (parent: Locator) => {
    const locator = parent.getByRole('region', { name: 'Läuft gerade' });
    return {
      locator,
      title: locator.locator('button.open .title'),
      openButton: locator.locator('button.open'),
      ...NamedChildren({
        queueButton: Button({ name: 'Warteschlange' }),
        stopButton: Button({ name: 'Stopp' }),
        stopConfirm: ActionSheet({
          title: 'Wiedergabe beenden und die ganze Warteschlange leeren?',
        }),
      })(locator),
    };
  };
}

export const QUEUE_ROW_ACTIONS = [
  'Zum Album',
  'Zum Interpreten',
  'Zur Playlist hinzufügen…',
  'Nach oben',
  'Nach unten',
  'Entfernen',
] as const;

export function NowPlayingSheet() {
  return (parent: Locator) => {
    const page = parent.page();
    const locator = page.getByRole('dialog', { name: 'Läuft gerade' });
    const includingHidden = page.getByRole('dialog', { name: 'Läuft gerade', includeHidden: true });
    const children = NamedChildren({
      closeButton: Button({ name: 'Schließen' }),
      stopButton: Button({ name: 'Stopp' }),
      queueButton: Button({ name: 'Warteschlange' }),
      clearQueueButton: Button({ name: 'Warteschlange leeren' }),
      playButton: Button({ name: 'Abspielen' }),
      pauseButton: Button({ name: 'Pause' }),
      nextButton: Button({ name: 'Nächster Titel' }),
      muteButton: Button({ name: 'Stumm' }),
      stopPartyModeButton: Button({ name: 'Zufallsmix beenden' }),
      queue: ReorderableTrackList({ rowActions: QUEUE_ROW_ACTIONS }),
      clearUpcomingConfirm: ActionSheet({
        title: 'Die Titel nach dem aktuellen entfernen?',
        content: NamedChildren({
          confirmButton: Button({ name: 'Warteschlange leeren' }),
        }),
      }),
      clearAllConfirm: ActionSheet({
        title: 'Wiedergabe beenden und die ganze Warteschlange leeren?',
        content: NamedChildren({
          confirmButton: Button({ name: 'Stopp' }),
        }),
      }),
    })(locator);
    return {
      locator,
      includingHidden,
      titleHeading: locator.getByRole('heading', { level: 2 }),
      albumInfo: locator.locator('.info .album'),
      partyBanner: locator.getByText('Zufallsmix läuft'),
      idleMessage: locator.getByText('Gerade läuft nichts.'),
      artistButton: (name: string) => Button({ name })(locator),
      ...children,
      async dragToClose() {
        const cover = (await locator.locator('.art').boundingBox())!;
        const x = cover.x + cover.width / 2;
        await page.mouse.move(x, cover.y + 20);
        await page.mouse.down();
        for (let step = 1; step <= 8; step++) {
          await page.mouse.move(x, cover.y + 20 + step * 25);
        }
        await page.mouse.up();
      },
    };
  };
}

export function QueuePanel() {
  return (parent: Locator) => {
    const locator = parent.getByRole('complementary', { name: 'Warteschlange' });
    return {
      locator,
      idleMessage: locator.getByText('Gerade läuft nichts.'),
      current: locator.locator('[aria-current="true"]'),
      ...NamedChildren({
        closeButton: Button({ name: 'Schließen' }),
        queue: ReorderableTrackList({ rowActions: QUEUE_ROW_ACTIONS }),
      })(locator),
    };
  };
}

export const PlaylistPicker = ActionSheet({
  title: 'Zur Playlist hinzufügen',
  content: (locator: Locator) => ({
    ...NamedChildren({
      newPlaylistButton: Button({ name: 'Neue Playlist…' }),
    })(locator),
    items: locator.getByRole('listitem'),
    headings: locator.getByRole('heading'),
  }),
});

export const CreatePlaylistDialog = NameDialog({ title: 'Neue Playlist' });

export const RenamePlaylistDialog = NameDialog({ title: 'Playlist umbenennen' });

export function Toasts() {
  return (parent: Locator) => {
    const locator = parent.getByRole('status');
    return {
      toast: (message: string) => Button({ name: message })(locator),
    };
  };
}

export function ConnectionBanner() {
  return (parent: Locator) => {
    const locator = parent
      .getByRole('status')
      .filter({ hasText: 'Verbindung zu Kodi wird hergestellt' });
    return { locator };
  };
}
