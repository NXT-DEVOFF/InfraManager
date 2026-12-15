import type { IntegrationPublic, OverviewData, Snapshot } from '../../../shared/types';

export interface DetailProps<D extends OverviewData> {
  integration: IntegrationPublic;
  data: D;
  snapshot: Snapshot;
  refreshing: boolean;
  onRefresh: () => void;
  onRefreshLater: () => void;
}
