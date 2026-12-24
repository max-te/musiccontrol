export type SheetAction = {
  label: string;
  onselect: () => void;
  disabled?: boolean;
  /** Actions sharing a group name are listed under one heading; consecutive actions form a group. */
  group?: string;
  /** Draws a thin line above the action, to set it apart from the actions before it. */
  divider?: boolean;
};

/** Concatenates sections, skipping empty ones and putting a divider between neighbours. */
export function joinSections(...sections: readonly (readonly SheetAction[])[]): SheetAction[] {
  return sections
    .filter((section) => section.length > 0)
    .flatMap((section, i): SheetAction[] => {
      const [first, ...rest] = section;
      return i === 0 ? [...section] : [{ ...first!, divider: true }, ...rest];
    });
}
