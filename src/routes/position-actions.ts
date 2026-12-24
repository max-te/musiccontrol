import { m } from '../lib/i18n';
import type { SheetAction } from '../ui/action-sheet';

/**
 * The "Move up", "Move down" and "Remove" entries of a row in an ordered list. A missing `up` or
 * `down` leaves the entry out, because the row is already first or last.
 */
export function positionActions({
  up,
  down,
  remove,
  removeLabel,
  disabled = false,
}: {
  up?: () => void;
  down?: () => void;
  remove: () => void;
  removeLabel: string;
  disabled?: boolean;
}): SheetAction[] {
  return [
    ...(up ? [{ label: m.queue_move_up(), disabled, onselect: up }] : []),
    ...(down ? [{ label: m.queue_move_down(), disabled, onselect: down }] : []),
    { label: removeLabel, disabled, onselect: remove },
  ];
}
