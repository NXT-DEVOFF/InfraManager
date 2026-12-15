import type { HealthStatus, IntegrationKind, IntegrationRecord, OverviewData, TestIntegrationResult } from '../../shared/types';

export type AdapterTest = TestIntegrationResult;

export interface AdapterOverview {
  data: OverviewData;
  warning?: string;
  status?: HealthStatus;
}

export interface AdapterAction {
  message: string;
  data?: unknown;
  /** Whether this action should be written to the activity journal. Defaults to true. */
  log?: boolean;
}

export interface Adapter {
  kind: IntegrationKind;
  test(integration: IntegrationRecord): Promise<AdapterTest>;
  overview(integration: IntegrationRecord): Promise<AdapterOverview>;
  action?(integration: IntegrationRecord, action: string, params: Record<string, unknown>): Promise<AdapterAction>;
}
