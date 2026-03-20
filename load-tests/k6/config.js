/**
 * k6 Load Testing Configuration
 *
 * Shared configuration for all k6 load test scenarios
 */

export const config = {
  // Base URL for the zkUSD web application
  baseUrl: __ENV.BASE_URL || 'http://localhost:3000',

  // Default thresholds for all tests
  thresholds: {
    // 95% of requests should complete within 500ms
    http_req_duration: ['p(95)<500'],
    // Less than 1% of requests should fail
    http_req_failed: ['rate<0.01'],
  },

  // Common HTTP parameters
  httpParams: {
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    timeout: '30s',
  },

  // Staging configurations for different load profiles
  stages: {
    // Light load for smoke tests
    smoke: [
      { duration: '10s', target: 5 },
      { duration: '30s', target: 5 },
      { duration: '10s', target: 0 },
    ],

    // Standard load test
    standard: [
      { duration: '30s', target: 50 },
      { duration: '1m', target: 50 },
      { duration: '30s', target: 0 },
    ],

    // Higher concurrency load test
    high: [
      { duration: '30s', target: 100 },
      { duration: '1m', target: 100 },
      { duration: '30s', target: 0 },
    ],

    // Stress test
    stress: [
      { duration: '30s', target: 50 },
      { duration: '1m', target: 100 },
      { duration: '30s', target: 200 },
      { duration: '1m', target: 200 },
      { duration: '30s', target: 0 },
    ],

    // Spike test
    spike: [
      { duration: '10s', target: 10 },
      { duration: '10s', target: 200 },
      { duration: '30s', target: 200 },
      { duration: '10s', target: 10 },
      { duration: '10s', target: 0 },
    ],
  },
};

/**
 * Helper function to build full URL from path
 */
export function buildUrl(path) {
  return `${config.baseUrl}${path}`;
}

/**
 * Common check functions
 */
export const checks = {
  isStatus200: (res) => res.status === 200,
  isStatus2xx: (res) => res.status >= 200 && res.status < 300,
  responseTimeOk: (res) => res.timings.duration < 500,
  hasBody: (res) => res.body && res.body.length > 0,
  isJson: (res) => {
    try {
      JSON.parse(res.body);
      return true;
    } catch {
      return false;
    }
  },
};
