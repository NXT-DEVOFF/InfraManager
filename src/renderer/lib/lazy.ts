import { lazy, type ComponentType } from 'react';

/** Charge un composant exporté par son nom au moment de son premier affichage. */
export function lazyNamed<T extends ComponentType<any>, K extends string>(loader: () => Promise<Record<K, T>>, name: K) {
  return lazy(async () => ({ default: (await loader())[name] }));
}
