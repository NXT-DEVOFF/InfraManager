/// <reference types="vite/client" />
import type { InfraBridge } from '../shared/types';

declare global {
  interface Window {
    infra: InfraBridge;
  }
}

export {};
