/**
 * zkUSD Stress Test Framework
 *
 * Comprehensive stress testing tools for the zkUSD protocol.
 *
 * @example
 * ```typescript
 * import { StressTestRunner, STRESS_SCENARIOS } from '@zkusd/sdk/stress-test';
 *
 * const runner = new StressTestRunner(STRESS_SCENARIOS.flash_crash);
 * const result = await runner.run();
 * console.log(result.passed ? 'PASSED' : 'FAILED');
 * ```
 */

// Runner
export {
  StressTestRunner,
  PriceSimulator,
  ActionSimulator,
  DEFAULT_INVARIANTS,
} from './runner';

export type {
  StressTestConfig,
  StressTestResult,
  PriceScenario,
  ActionDistribution,
  InitialStateConfig,
  InvariantCheck,
  InvariantResult,
  InvariantViolation,
  PricePoint,
  ActionError,
  ActionType,
  SimulatedVault,
  SimulatedUser,
  SimulatedState,
} from './runner';

// Scenarios
export {
  STRESS_SCENARIOS,
  SCENARIO_NORMAL_LOAD,
  SCENARIO_HIGH_LOAD,
  SCENARIO_FLASH_CRASH,
  SCENARIO_LIQUIDATION_STORM,
  SCENARIO_BANK_RUN,
  SCENARIO_PRICE_MANIPULATION,
  SCENARIO_REDEMPTION_WAVE,
  SCENARIO_NETWORK_CONGESTION,
  SCENARIO_PRICE_PUMP,
  SCENARIO_RECOVERY,
  getScenario,
  getScenarioNames,
  createScenario,
  getSmokeTestScenarios,
  getFullTestSuite,
  getCriticalScenarios,
  getPerformanceScenarios,
} from './scenarios';

// Metrics
export {
  MetricsCollector,
  GasMetricsCollector,
  calculateSLOCompliance,
  detectAnomalies,
  compareMetrics,
} from './metrics';

export type {
  ActionMetric,
  LatencyMetrics,
  ThroughputMetrics,
  ActionBreakdown,
  StressMetrics,
  MemoryUsageSnapshot,
  TimeSeriesData,
  GasMetrics,
} from './metrics';

// Report
export {
  ReportGenerator,
  generateQuickReport,
  exportToJSON,
} from './report';

export type {
  ReportOptions,
  ReportResult,
} from './report';

// CLI (for programmatic access)
export {
  main as runCLI,
  parseArgs,
  runScenario,
  runMultipleScenarios,
} from './cli';
