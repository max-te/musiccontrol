import { getContext, setContext } from 'svelte';
import type { Services } from './services';

const KEY = Symbol('services');

export function setServices(services: Services): void {
  setContext(KEY, services);
}

export function getServices(): Services {
  const services = getContext<Services | undefined>(KEY);
  if (!services) throw new Error('Services not provided: render inside App.svelte');
  return services;
}
