/**
 * k6 Load Test: Homepage
 *
 * Tests the homepage load and checks for key elements
 *
 * Run: k6 run load-tests/k6/scenarios/homepage.js
 * With custom base URL: k6 run -e BASE_URL=https://zkusd.app load-tests/k6/scenarios/homepage.js
 */

import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';
import { config, buildUrl, checks } from '../config.js';

// Custom metrics
const homepageFailRate = new Rate('homepage_failures');
const homepageDuration = new Trend('homepage_duration');
const missingElements = new Counter('missing_key_elements');

// Test configuration
export const options = {
  // Standard load test profile
  stages: [
    { duration: '30s', target: 50 },
    { duration: '1m', target: 50 },
    { duration: '30s', target: 0 },
  ],

  thresholds: {
    // Homepage should load within 2 seconds for p95
    http_req_duration: ['p(95)<2000'],
    // Less than 1% of requests should fail
    http_req_failed: ['rate<0.01'],
    // Custom metric: homepage failures should be less than 1%
    homepage_failures: ['rate<0.01'],
  },

  // Tags for result organization
  tags: {
    scenario: 'homepage',
    endpoint: '/',
  },
};

// Key elements that should be present on the homepage
const keyElements = [
  // Brand/Title elements
  { name: 'zkUSD branding', patterns: ['zkUSD', 'zkusd', 'ZKUSD'] },
  // Navigation elements
  { name: 'navigation', patterns: ['nav', 'header', 'menu'] },
  // Main content indicators
  { name: 'main content', patterns: ['main', 'content', 'app'] },
  // Bitcoin/crypto related content
  { name: 'Bitcoin reference', patterns: ['Bitcoin', 'BTC', 'btc', 'bitcoin'] },
  // Stablecoin/USD reference
  { name: 'USD reference', patterns: ['USD', 'stablecoin', 'dollar'] },
];

// Setup function runs once before the test
export function setup() {
  console.log(`Testing homepage at: ${buildUrl('/')}`);

  // Verify the homepage is accessible before starting the load test
  const res = http.get(buildUrl('/'));
  if (res.status !== 200) {
    console.error(`Homepage not accessible. Status: ${res.status}`);
  } else {
    console.log(`Homepage loaded successfully. Size: ${res.body.length} bytes`);
  }

  return { startTime: new Date().toISOString() };
}

// Helper function to check if any pattern exists in the response
function hasAnyPattern(body, patterns) {
  const lowerBody = body.toLowerCase();
  return patterns.some(pattern => lowerBody.includes(pattern.toLowerCase()));
}

// Main test function - executed by each virtual user
export default function () {
  group('Homepage Load', function () {
    const url = buildUrl('/');

    const res = http.get(url, {
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'Accept-Encoding': 'gzip, deflate, br',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1',
      },
      tags: { name: 'Homepage' },
    });

    // Record custom metrics
    homepageDuration.add(res.timings.duration);

    // Basic response checks
    const basicChecks = check(res, {
      'status is 200': checks.isStatus200,
      'response time < 2000ms': (r) => r.timings.duration < 2000,
      'response has body': checks.hasBody,
      'response is HTML': (r) => {
        const contentType = r.headers['Content-Type'] || '';
        return contentType.includes('text/html');
      },
      'has doctype': (r) => r.body.toLowerCase().includes('<!doctype html'),
      'has html tag': (r) => r.body.toLowerCase().includes('<html'),
      'has head tag': (r) => r.body.toLowerCase().includes('<head'),
      'has body tag': (r) => r.body.toLowerCase().includes('<body'),
    });

    // Check for key elements
    let allElementsFound = true;
    keyElements.forEach((element) => {
      const found = hasAnyPattern(res.body, element.patterns);
      if (!found) {
        missingElements.add(1);
        allElementsFound = false;
      }
      check(res, {
        [`has ${element.name}`]: () => found,
      });
    });

    // Additional checks for a modern web app
    check(res, {
      'has meta viewport': (r) => r.body.includes('viewport'),
      'has title tag': (r) => r.body.includes('<title'),
      'has script tags': (r) => r.body.includes('<script'),
      'no server error indicators': (r) => {
        const errorPatterns = ['Internal Server Error', '500', 'Something went wrong'];
        return !errorPatterns.some(pattern => r.body.includes(pattern));
      },
    });

    // Update failure rate metric
    homepageFailRate.add(!basicChecks);
  });

  // Simulate user behavior: occasionally load static assets
  group('Static Assets', function () {
    // Check if common static paths are accessible
    const staticPaths = ['/favicon.ico'];

    staticPaths.forEach((path) => {
      const res = http.get(buildUrl(path), {
        tags: { name: 'StaticAsset' },
      });

      check(res, {
        [`${path} accessible`]: (r) => r.status === 200 || r.status === 304,
      });
    });
  });

  // Small sleep to simulate realistic user behavior
  sleep(Math.random() * 3 + 1); // 1-4 seconds
}

// Teardown function runs once after the test
export function teardown(data) {
  console.log(`Test started at: ${data.startTime}`);
  console.log(`Test completed at: ${new Date().toISOString()}`);
}
