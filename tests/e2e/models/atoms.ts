import type { Locator } from '@playwright/test';
import { NamedChildren, type ParametrizedComponent, type TestElement } from './utility';

export function Button({ name, exact = true }: { name: string | RegExp; exact?: boolean }) {
  return (parent: Locator) => {
    const locator = parent.getByRole(
      'button',
      typeof name === 'string' ? { name, exact } : { name },
    );
    return {
      locator,
      async click() {
        await locator.click();
      },
    };
  };
}

export function Link({ name, exact = false }: { name: string | RegExp; exact?: boolean }) {
  return (parent: Locator) => {
    const locator = parent.getByRole('link', typeof name === 'string' ? { name, exact } : { name });
    return {
      locator,
      async click() {
        await locator.click();
      },
    };
  };
}

export function TextField({ name }: { name: string }) {
  return (parent: Locator) => {
    const locator = parent.getByRole('textbox', { name });
    return {
      locator,
      async fill(value: string) {
        await locator.fill(value);
      },
    };
  };
}

export function SearchField() {
  return (parent: Locator) => {
    const locator = parent.getByRole('searchbox');
    return {
      locator,
      async fill(value: string) {
        await locator.fill(value);
      },
    };
  };
}

export const BackButton = Button({ name: 'Zurück' });

export function PageMain<TContent extends TestElement>({
  title,
  content,
}: {
  title: string | RegExp;
  content: ParametrizedComponent<TContent>;
}) {
  return (parent: Locator) => {
    const headingFilter =
      typeof title === 'string'
        ? { level: 1, name: title, exact: true }
        : { level: 1, name: title };
    // Build the inner filter locator from page() because parent may be the document root.
    const locator = parent
      .getByRole('main')
      .filter({ has: parent.page().getByRole('heading', headingFilter) });
    const heading = locator.getByRole('heading', headingFilter);
    return {
      locator,
      heading,
      ...content(locator),
    };
  };
}

export function Section<TContent extends TestElement>({
  title,
  content,
}: {
  title: string;
  content: ParametrizedComponent<TContent>;
}) {
  return (parent: Locator) => {
    const headingFilter = { level: 2, name: title, exact: true };
    const locator = parent
      .locator('section')
      .filter({ has: parent.page().getByRole('heading', headingFilter) });
    const heading = locator.getByRole('heading', headingFilter);
    return {
      locator,
      heading,
      ...content(locator),
    };
  };
}

export function ActionSheet<TContent extends TestElement = Record<string, never>>({
  title,
  content,
}: {
  title: string;
  content?: ParametrizedComponent<TContent>;
}) {
  return (parent: Locator) => {
    // Modal <dialog> elements render outside the triggering subtree.
    const locator = parent.page().getByRole('dialog', { name: title });
    return {
      locator,
      ...(content ? content(locator) : ({} as TContent)),
      async choose(action: string) {
        await Button({ name: action })(locator).click();
      },
    };
  };
}

export function ActionSheetMenu<TAction extends string>({
  triggerLabel = 'Weitere Aktionen',
  sheetTitle,
}: {
  triggerLabel?: string;
  sheetTitle: string;
  actions: readonly TAction[];
}) {
  return (parent: Locator) => {
    const triggerButton = Button({ name: triggerLabel })(parent);
    const sheet = ActionSheet({ title: sheetTitle })(parent);
    return {
      triggerButton,
      sheet,
      async open() {
        await triggerButton.click();
      },
      async openAndChoose(action: NoInfer<TAction>) {
        await triggerButton.click();
        await sheet.choose(action);
      },
    };
  };
}

export function NameDialog({ title }: { title: string }) {
  return (parent: Locator) => {
    const locator = parent.page().getByRole('dialog', { name: title });
    const children = NamedChildren({
      nameField: TextField({ name: 'Name' }),
      saveButton: Button({ name: 'Speichern' }),
      cancelButton: Button({ name: 'Abbrechen' }),
    })(locator);
    return {
      locator,
      ...children,
      async submit(name: string) {
        await children.nameField.fill(name);
        await children.saveButton.click();
      },
    };
  };
}
