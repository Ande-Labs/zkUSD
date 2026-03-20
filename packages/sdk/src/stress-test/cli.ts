#!/usr/bin/env node
/**
 * Stress Test CLI for zkUSD Protocol
 *
 * Command line interface for running stress tests.
 *
 * Usage:
 *   pnpm stress-test --scenario=flash-crash --duration=300
 *   pnpm stress-test --all --report=./stress-report.md
 *   pnpm stress-test --list
 */

import { StressTestRunner } from './runner';
import type { StressTestConfig, StressTestResult } from './runner';
import {
  STRESS_SCENARIOS,
  getScenario,
  getScenarioNames,
  getSmokeTestScenarios,
  getFullTestSuite,
  getCriticalScenarios,
  getPerformanceScenarios,
  createScenario,
} from './scenarios';
import { ReportGenerator, generateQuickReport, exportToJSON } from './report';
import * as fs from 'fs';
import * as path from 'path';

// ============================================================================
// CLI Types
// ============================================================================

interface CLIOptions {
  scenario?: string;
  all?: boolean;
  suite?: 'smoke' | 'full' | 'critical' | 'performance';
  duration?: number;
  users?: number;
  actionsPerSecond?: number;
  report?: string;
  json?: boolean;
  quiet?: boolean;
  verbose?: boolean;
  list?: boolean;
  help?: boolean;
}

// ============================================================================
// CLI Parser
// ============================================================================

function parseArgs(args: string[]): CLIOptions {
  const options: CLIOptions = {};

  for (const arg of args) {
    if (arg.startsWith('--')) {
      const [key, value] = arg.slice(2).split('=');
      switch (key) {
        case 'scenario':
          options.scenario = value;
          break;
        case 'all':
          options.all = true;
          break;
        case 'suite':
          options.suite = value as CLIOptions['suite'];
          break;
        case 'duration':
          options.duration = parseInt(value, 10);
          break;
        case 'users':
          options.users = parseInt(value, 10);
          break;
        case 'actions-per-second':
        case 'aps':
          options.actionsPerSecond = parseInt(value, 10);
          break;
        case 'report':
          options.report = value;
          break;
        case 'json':
          options.json = true;
          break;
        case 'quiet':
        case 'q':
          options.quiet = true;
          break;
        case 'verbose':
        case 'v':
          options.verbose = true;
          break;
        case 'list':
        case 'l':
          options.list = true;
          break;
        case 'help':
        case 'h':
          options.help = true;
          break;
      }
    }
  }

  return options;
}

// ============================================================================
// Help Text
// ============================================================================

const HELP_TEXT = `
zkUSD Stress Test CLI

USAGE:
  pnpm stress-test [OPTIONS]

OPTIONS:
  --scenario=<name>      Run a specific scenario
  --all                  Run all scenarios
  --suite=<type>         Run a suite (smoke, full, critical, performance)
  --duration=<seconds>   Override test duration
  --users=<count>        Override concurrent users
  --aps=<count>          Override actions per second
  --report=<path>        Write markdown report to file
  --json                 Output results as JSON
  --quiet, -q            Minimal output
  --verbose, -v          Detailed output
  --list, -l             List available scenarios
  --help, -h             Show this help message

EXAMPLES:
  # Run a single scenario
  pnpm stress-test --scenario=flash-crash

  # Run all scenarios with custom duration
  pnpm stress-test --all --duration=60

  # Run smoke tests and generate report
  pnpm stress-test --suite=smoke --report=./stress-report.md

  # Run with custom parameters
  pnpm stress-test --scenario=high-load --users=500 --aps=50

AVAILABLE SCENARIOS:
  normal-load           Normal protocol usage with stable prices
  high-load             Heavy usage - stress testing throughput
  flash-crash           BTC price crashes 50% in 1 minute
  liquidation-storm     500 vaults liquidated simultaneously
  bank-run              All SP depositors withdraw in 5 minutes
  price-manipulation    Rapid price swings +/- 20%
  redemption-wave       Mass zkUSD redemptions
  network-congestion    High latency simulation
  price-pump            BTC price increases 50%
  recovery              V-shaped recovery pattern

SUITES:
  smoke                 Quick tests with reduced duration (all scenarios)
  full                  Full duration tests (all scenarios)
  critical              Safety-critical scenarios only
  performance           Performance-focused scenarios only
`;

// ============================================================================
// List Scenarios
// ============================================================================

function listScenarios(): void {
  console.log('\nAvailable Stress Test Scenarios:\n');
  console.log('=' .repeat(80));

  for (const [name, config] of Object.entries(STRESS_SCENARIOS)) {
    console.log(`\n${name}`);
    console.log('-'.repeat(40));
    console.log(`  Description: ${config.description}`);
    console.log(`  Duration:    ${config.duration}s`);
    console.log(`  Users:       ${config.concurrentUsers}`);
    console.log(`  Actions/sec: ${config.actionsPerSecond}`);
    console.log(`  Price:       ${config.priceScenario}`);
  }

  console.log('\n' + '='.repeat(80));
  console.log('\nSuites:');
  console.log('  smoke       - Quick tests (15s max per scenario)');
  console.log('  full        - Full duration tests');
  console.log('  critical    - flash-crash, liquidation-storm, bank-run, price-manipulation');
  console.log('  performance - high-load, network-congestion, redemption-wave\n');
}

// ============================================================================
// Progress Reporter
// ============================================================================

class ProgressReporter {
  private startTime: number = 0;
  private verbose: boolean;
  private quiet: boolean;

  constructor(verbose: boolean, quiet: boolean) {
    this.verbose = verbose;
    this.quiet = quiet;
  }

  start(scenarioName: string, duration: number): void {
    this.startTime = Date.now();
    if (!this.quiet) {
      console.log(`\n${'='.repeat(60)}`);
      console.log(`Starting: ${scenarioName}`);
      console.log(`Duration: ${duration}s`);
      console.log('='.repeat(60));
    }
  }

  progress(message: string): void {
    if (this.verbose && !this.quiet) {
      const elapsed = ((Date.now() - this.startTime) / 1000).toFixed(1);
      console.log(`[${elapsed}s] ${message}`);
    }
  }

  complete(result: StressTestResult): void {
    if (!this.quiet) {
      const status = result.passed ? 'PASSED' : 'FAILED';
      console.log(`\nResult: ${status}`);
      console.log(`Duration: ${(result.duration / 1000).toFixed(1)}s`);
      console.log(`Actions: ${result.totalActions} (${result.failedActions} failed)`);
      console.log(`Error Rate: ${(result.metrics.errorRate * 100).toFixed(2)}%`);
      console.log(`P95 Latency: ${result.metrics.latency.p95.toFixed(1)}ms`);
      console.log(`Violations: ${result.invariantViolations.length}`);
    }
  }
}

// ============================================================================
// Run Scenarios
// ============================================================================

async function runScenario(
  config: StressTestConfig,
  options: CLIOptions,
  reporter: ProgressReporter
): Promise<StressTestResult> {
  // Apply CLI overrides
  const finalConfig: StressTestConfig = {
    ...config,
    duration: options.duration ?? config.duration,
    concurrentUsers: options.users ?? config.concurrentUsers,
    actionsPerSecond: options.actionsPerSecond ?? config.actionsPerSecond,
  };

  reporter.start(finalConfig.name, finalConfig.duration);

  const runner = new StressTestRunner(finalConfig);
  const result = await runner.run();

  reporter.complete(result);

  return result;
}

async function runMultipleScenarios(
  configs: StressTestConfig[],
  options: CLIOptions,
  reporter: ProgressReporter
): Promise<StressTestResult[]> {
  const results: StressTestResult[] = [];

  for (let i = 0; i < configs.length; i++) {
    const config = configs[i];
    if (!options.quiet) {
      console.log(`\n[${ i + 1}/${configs.length}] Running: ${config.name}`);
    }
    const result = await runScenario(config, options, reporter);
    results.push(result);
  }

  return results;
}

// ============================================================================
// Output Results
// ============================================================================

function outputResults(
  results: StressTestResult[],
  options: CLIOptions
): void {
  // JSON output
  if (options.json) {
    const jsonOutput = results.map((r) => JSON.parse(exportToJSON(r)));
    console.log(JSON.stringify(jsonOutput, null, 2));
    return;
  }

  // Quick summary for quiet mode
  if (options.quiet) {
    for (const result of results) {
      const status = result.passed ? 'PASS' : 'FAIL';
      console.log(`${status} ${result.name}`);
    }
    return;
  }

  // Detailed summary
  console.log('\n' + '='.repeat(60));
  console.log('STRESS TEST SUMMARY');
  console.log('='.repeat(60));

  const passed = results.filter((r) => r.passed).length;
  const total = results.length;

  console.log(`\nResults: ${passed}/${total} passed\n`);

  for (const result of results) {
    console.log(generateQuickReport(result));
    console.log('---');
  }

  // Generate report file if requested
  if (options.report) {
    const reportGenerator = new ReportGenerator();
    const report = results.length === 1
      ? reportGenerator.generate(results[0])
      : reportGenerator.generateSuiteReport(results);

    const reportPath = path.resolve(options.report);
    fs.writeFileSync(reportPath, report.markdown);
    console.log(`\nReport written to: ${reportPath}`);
  }
}

// ============================================================================
// Main Entry Point
// ============================================================================

export async function main(args: string[]): Promise<void> {
  const options = parseArgs(args);

  // Help
  if (options.help || args.length === 0) {
    console.log(HELP_TEXT);
    return;
  }

  // List scenarios
  if (options.list) {
    listScenarios();
    return;
  }

  const reporter = new ProgressReporter(options.verbose ?? false, options.quiet ?? false);
  let results: StressTestResult[] = [];

  try {
    // Run suite
    if (options.suite) {
      let scenarios: StressTestConfig[];
      switch (options.suite) {
        case 'smoke':
          scenarios = getSmokeTestScenarios();
          break;
        case 'full':
          scenarios = getFullTestSuite();
          break;
        case 'critical':
          scenarios = getCriticalScenarios();
          break;
        case 'performance':
          scenarios = getPerformanceScenarios();
          break;
        default:
          console.error(`Unknown suite: ${options.suite}`);
          process.exit(1);
      }
      results = await runMultipleScenarios(scenarios, options, reporter);
    }
    // Run all scenarios
    else if (options.all) {
      const scenarios = Object.values(STRESS_SCENARIOS);
      results = await runMultipleScenarios(scenarios, options, reporter);
    }
    // Run single scenario
    else if (options.scenario) {
      const scenarioName = options.scenario.replace(/-/g, '_');
      const config = getScenario(scenarioName);
      if (!config) {
        console.error(`Unknown scenario: ${options.scenario}`);
        console.error('Use --list to see available scenarios');
        process.exit(1);
      }
      const result = await runScenario(config, options, reporter);
      results = [result];
    }
    // No scenario specified
    else {
      console.error('No scenario specified. Use --scenario=<name>, --all, or --suite=<type>');
      console.error('Use --help for more information');
      process.exit(1);
    }

    // Output results
    outputResults(results, options);

    // Exit code based on results
    const allPassed = results.every((r) => r.passed);
    process.exit(allPassed ? 0 : 1);
  } catch (error) {
    console.error('Error running stress tests:', error);
    process.exit(1);
  }
}

// ============================================================================
// Run CLI
// ============================================================================

// Check if running directly (not imported)
if (typeof require !== 'undefined' && require.main === module) {
  main(process.argv.slice(2)).catch(console.error);
}

// Export for programmatic use
export { parseArgs, runScenario, runMultipleScenarios, outputResults };
