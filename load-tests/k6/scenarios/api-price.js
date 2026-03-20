/**
 * k6 Load Test: API Price Endpoint
 *
 * Tests the /api/price endpoint for availability and performance
 * Higher concurrency than health endpoint (100 users)
 *
 * Run: k6 run load-tests/k6/scenarios/api-price.js
 * With custom base URL: k6 run -e BASE_URL=https://zkusd.app load-tests/k6/scenarios/api-price.js
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';
import { config, buildUrl, checks } from '../config.js';

// Custom metrics
const priceCheckFailRate = new Rate('price_check_failures');
const priceCheckDuration = new Trend('price_check_duration');
const validPriceResponses = new Counter('valid_price_responses');

// Test configuration
export const options = {
  // Ramp up from 0 to 100 users over 30s
  // Stay at 100 users for 1 minute
  // Ramp down over 30s
  stages: [
    { duration: '30s', target: 100 },
    { duration: '1m', target: 100 },
    { duration: '30s', target: 0 },
  ],

  thresholds: {
    // 95% of requests should complete within 500ms
    http_req_duration: ['p(95)<500'],
    // Less than 1% of requests should fail
    http_req_failed: ['rate<0.01'],
    // Custom metric: price check failures should be less than 1%
    price_check_failures: ['rate<0.01'],
    // Custom metric: price check duration p95 should be under 500ms
    price_check_duration: ['p(95)<500'],
  },

  // Tags for result organization
  tags: {
    scenario: 'api-price',
    endpoint: '/api/price',
  },
};

// Setup function runs once before the test
export function setup() {
  console.log(`Testing price endpoint at: ${buildUrl('/api/price')}`);

  // Verify the endpoint is accessible before starting the load test
  const res = http.get(buildUrl('/api/price'));
  if (res.status !== 200) {
    console.error(`Price endpoint not accessible. Status: ${res.status}`);
  } else {
    console.log(`Initial price response: ${res.body}`);
  }

  return { startTime: new Date().toISOString() };
}

// Main test function - executed by each virtual user
export default function () {
  const url = buildUrl('/api/price');

  const res = http.get(url, {
    headers: config.httpParams.headers,
    tags: { name: 'PriceCheck' },
  });

  // Record custom metrics
  priceCheckDuration.add(res.timings.duration);

  // Perform checks
  const checkResults = check(res, {
    'status is 200': checks.isStatus200,
    'response time < 500ms': checks.responseTimeOk,
    'response has body': checks.hasBody,
    'response is JSON': checks.isJson,
    'price is valid number': (r) => {
      try {
        const body = JSON.parse(r.body);
        // Check if price exists and is a valid positive number
        const price = body.price || body.btcPrice || body.value;
        if (typeof price === 'number' && price > 0) {
          validPriceResponses.add(1);
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
    'has timestamp or updated field': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.timestamp || body.updatedAt || body.lastUpdated;
      } catch {
        return false;
      }
    },
  });

  // Update failure rate metric
  priceCheckFailRate.add(!checkResults);

  // Small sleep to prevent hammering (realistic user behavior)
  sleep(Math.random() * 1.5 + 0.3); // 0.3-1.8 seconds (slightly more aggressive than health)
}

// Teardown function runs once after the test
export function teardown(data) {
  console.log(`Test started at: ${data.startTime}`);
  console.log(`Test completed at: ${new Date().toISOString()}`);
}
