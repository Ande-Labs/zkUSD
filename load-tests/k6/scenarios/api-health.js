/**
 * k6 Load Test: API Health Endpoint
 *
 * Tests the /api/health endpoint for availability and performance
 *
 * Run: k6 run load-tests/k6/scenarios/api-health.js
 * With custom base URL: k6 run -e BASE_URL=https://zkusd.app load-tests/k6/scenarios/api-health.js
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';
import { config, buildUrl, checks } from '../config.js';

// Custom metrics
const healthCheckFailRate = new Rate('health_check_failures');
const healthCheckDuration = new Trend('health_check_duration');

// Test configuration
export const options = {
  // Ramp up from 0 to 50 users over 30s
  // Stay at 50 users for 1 minute
  // Ramp down over 30s
  stages: [
    { duration: '30s', target: 50 },
    { duration: '1m', target: 50 },
    { duration: '30s', target: 0 },
  ],

  thresholds: {
    // 95% of requests should complete within 500ms
    http_req_duration: ['p(95)<500'],
    // Less than 1% of requests should fail
    http_req_failed: ['rate<0.01'],
    // Custom metric: health check failures should be less than 1%
    health_check_failures: ['rate<0.01'],
    // Custom metric: health check duration p95 should be under 500ms
    health_check_duration: ['p(95)<500'],
  },

  // Tags for result organization
  tags: {
    scenario: 'api-health',
    endpoint: '/api/health',
  },
};

// Setup function runs once before the test
export function setup() {
  console.log(`Testing health endpoint at: ${buildUrl('/api/health')}`);

  // Verify the endpoint is accessible before starting the load test
  const res = http.get(buildUrl('/api/health'));
  if (res.status !== 200) {
    console.error(`Health endpoint not accessible. Status: ${res.status}`);
  }

  return { startTime: new Date().toISOString() };
}

// Main test function - executed by each virtual user
export default function () {
  const url = buildUrl('/api/health');

  const res = http.get(url, {
    headers: config.httpParams.headers,
    tags: { name: 'HealthCheck' },
  });

  // Record custom metrics
  healthCheckDuration.add(res.timings.duration);

  // Perform checks
  const checkResults = check(res, {
    'status is 200': checks.isStatus200,
    'response time < 500ms': checks.responseTimeOk,
    'response has body': checks.hasBody,
    'response is JSON': checks.isJson,
    'health status is ok': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.status === 'ok' || body.healthy === true;
      } catch {
        return false;
      }
    },
  });

  // Update failure rate metric
  healthCheckFailRate.add(!checkResults);

  // Small sleep to prevent hammering (realistic user behavior)
  sleep(Math.random() * 2 + 0.5); // 0.5-2.5 seconds
}

// Teardown function runs once after the test
export function teardown(data) {
  console.log(`Test started at: ${data.startTime}`);
  console.log(`Test completed at: ${new Date().toISOString()}`);
}
