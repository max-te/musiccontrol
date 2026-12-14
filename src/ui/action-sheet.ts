export type SheetAction = {
  label: string;
  onselect: () => void;
  disabled?: boolean;
  /** Actions sharing a group name are listed under one heading; consecutive actions form a group. */
  group?: string;
};
