import type { CategoryId } from '../catalog';

export type View =
  | { name: 'dashboard' }
  | { name: 'deploy' }
  | { name: 'tools' }
  | { name: 'category'; categoryId: CategoryId }
  | { name: 'integration'; integrationId: string }
  | { name: 'journal' }
  | { name: 'settings' };
