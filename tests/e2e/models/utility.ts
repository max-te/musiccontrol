import type { Locator } from '@playwright/test';

export type TestElement = Record<string, unknown>;

export type ParametrizedComponent<TElement extends TestElement = TestElement> = (
  parent: Locator,
) => TElement;

export type TestElementOf<T extends (...args: never[]) => ParametrizedComponent> = ReturnType<
  ReturnType<T>
>;

export function NamedChildren<T extends Record<string, ParametrizedComponent>>(
  children: T,
): ParametrizedComponent<{ [K in keyof T]: ReturnType<T[K]> }> {
  return (parent: Locator) =>
    Object.fromEntries(Object.entries(children).map(([name, child]) => [name, child(parent)])) as {
      [K in keyof T]: ReturnType<T[K]>;
    };
}
