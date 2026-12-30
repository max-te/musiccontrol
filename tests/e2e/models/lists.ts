import type { Locator } from '@playwright/test';
import { ActionSheetMenu, Button, Link } from './atoms';
import { NamedChildren, type ParametrizedComponent, type TestElement } from './utility';

export const TRACK_MENU_ACTIONS = [
  'Als Nächstes spielen',
  'Zur Warteschlange hinzufügen',
  'Zur Playlist hinzufügen…',
  'Zum Ordner',
] as const;

export function TrackRowItem({ title }: { title: string }) {
  return (parent: Locator) => {
    const locator = parent.getByRole('listitem').filter({ hasText: title });
    return {
      locator,
      ...NamedChildren({
        playButton: Button({ name: title, exact: false }),
        menu: ActionSheetMenu({ sheetTitle: title, actions: TRACK_MENU_ACTIONS }),
      })(locator),
    };
  };
}

export function AlbumGrid() {
  return (parent: Locator) => {
    const locator = parent.getByRole('list');
    const items = locator.getByRole('listitem');
    const titles = locator.locator('li .title');
    return {
      locator,
      items,
      titles,
      album: (name: string | RegExp) => Link({ name })(locator),
    };
  };
}

export function AlbumShelf<TContent extends TestElement = Record<string, never>>({
  title,
  content,
}: {
  title: string;
  content?: ParametrizedComponent<TContent>;
}) {
  return (parent: Locator) => {
    const locator = parent.getByRole('region', { name: title });
    const list = locator.getByRole('list');
    const items = list.getByRole('listitem');
    const tileOf = (item: Locator) => ({
      locator: item,
      link: item.getByRole('link'),
      title: item.locator('.title'),
    });
    return {
      locator,
      list,
      items,
      tile: (index: number) => tileOf(items.nth(index)),
      firstTile: tileOf(items.first()),
      lastTile: tileOf(items.last()),
      ...(content ? content(locator) : ({} as TContent)),
    };
  };
}

export function ReorderableTrackList<TAction extends string>({
  rowActions,
}: {
  rowActions: readonly TAction[];
}) {
  return (parent: Locator) => {
    const locator = parent.getByRole('list');
    const items = locator.getByRole('listitem');
    const titles = () => locator.locator('li .title').allTextContents();
    const row = (title: string) => {
      const rowLocator = items.filter({ hasText: title });
      const playButton = Button({ name: title, exact: false })(rowLocator);
      const menu = ActionSheetMenu({ sheetTitle: title, actions: rowActions })(rowLocator);
      async function dragByRows(rowsDelta: number) {
        const handle = rowLocator.locator('.handle');
        const box = (await handle.boundingBox())!;
        const rowHeight = (await items.nth(1).boundingBox())!.height;
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        const mouse = parent.page().mouse;
        await mouse.move(x, y);
        await mouse.down();
        for (let step = 1; step <= 8; step++) {
          await mouse.move(x, y + (step * rowsDelta * rowHeight) / 8);
        }
        await mouse.up();
      }
      return {
        locator: rowLocator,
        playButton,
        menu,
        dragByRows,
      };
    };
    return {
      locator,
      items,
      titles,
      row,
    };
  };
}
