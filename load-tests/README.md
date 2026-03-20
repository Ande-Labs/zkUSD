# zkUSD Load Testing

Load testing suite for the zkUSD web application using [k6](https://k6.io/).

## Prerequisites

### Installing k6

#### macOS (Homebrew)
```bash
brew install k6
```

#### Windows (Chocolatey)
```bash
choco install k6
```

#### Windows (winget)
```bash
winget install k6 --source winget
```

#### Linux (Debian/Ubuntu)
```bash
sudo gpg -k
sudo gpg --no-default-keyring --keyring /usr/share/keyrings/k6-archive-keyring.gpg --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69
echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" | sudo tee /etc/apt/sources.list.d/k6.list
sudo apt-get update
sudo apt-get install k6
```

#### Docker
```bash
docker pull grafana/k6
```

### Verify Installation
```bash
k6 version
```

## Running Tests

### Start the Application
Before running load tests, ensure the zkUSD web app is running:

```bash
# From project root
pnpm dev
```

### Run Individual Scenarios

#### Health Endpoint Test
```bash
k6 run load-tests/k6/scenarios/api-health.js
```

#### Price Endpoint Test
```bash
k6 run load-tests/k6/scenarios/api-price.js
```

#### Homepage Test
```bash
k6 run load-tests/k6/scenarios/homepage.js
```

### Run Against Different Environments

```bash
# Local development
k6 run -e BASE_URL=http://localhost:3000 load-tests/k6/scenarios/api-health.js

# Staging
k6 run -e BASE_URL=https://staging.zkusd.app load-tests/k6/scenarios/api-health.js

# Production
k6 run -e BASE_URL=https://zkusd.app load-tests/k6/scenarios/api-health.js
```

### Run with Docker

```bash
docker run --rm -i grafana/k6 run - <load-tests/k6/scenarios/api-health.js
```

For local testing with Docker (need network access to localhost):
```bash
docker run --rm -i --network="host" grafana/k6 run - <load-tests/k6/scenarios/api-health.js
```

## Test Scenarios

| Scenario | File | VUs | Duration | Description |
|----------|------|-----|----------|-------------|
| API Health | `api-health.js` | 50 | 2m | Tests `/api/health` endpoint availability |
| API Price | `api-price.js` | 100 | 2m | Tests `/api/price` endpoint with higher load |
| Homepage | `homepage.js` | 50 | 2m | Tests homepage load and key elements |

### Load Profiles

Each test uses a standard ramp-up/sustain/ramp-down pattern:
- **Ramp Up**: 30 seconds to reach target VUs
- **Sustain**: 1 minute at target load
- **Ramp Down**: 30 seconds to gracefully reduce load

## Interpreting Results

### Key Metrics

#### Response Time Metrics
- `http_req_duration`: Total time for the request (lower is better)
  - `avg`: Average response time
  - `med`: Median response time (50th percentile)
  - `p(90)`: 90th percentile
  - `p(95)`: 95th percentile (used for SLA thresholds)
  - `max`: Maximum response time

#### Success Metrics
- `http_req_failed`: Percentage of failed requests (should be < 1%)
- `checks`: Percentage of passed checks

#### Throughput Metrics
- `http_reqs`: Total number of requests made
- `iterations`: Total test iterations completed
- `vus`: Number of virtual users active
- `vus_max`: Peak number of virtual users

### Example Output

```
          /\      |------| k6 v0.47.0
     /\  /  \     |   |--------|
    /  \/    \    |   |  /\    |
   /          \   |   | /  \   |
  /            \  |   |/    \  |
 /              \ |---|      --|

  execution: local
     script: load-tests/k6/scenarios/api-health.js
     output: -

  scenarios: (100.00%) 1 scenario, 50 max VUs, 2m30s max duration
           * default: Up to 50 VUs for 2m0s

running (2m00.0s), 00/50 VUs, 5847 complete and 0 interrupted iterations
default ✓ [======================================] 00/50 VUs  2m0s

     ✓ status is 200
     ✓ response time < 500ms
     ✓ response has body
     ✓ response is JSON
     ✓ health status is ok

     checks.........................: 100.00% ✓ 29235    ✗ 0
     http_req_duration..............: avg=45.23ms  min=12ms  med=38ms  max=312ms  p(90)=89ms   p(95)=125ms
     http_req_failed................: 0.00%   ✓ 0        ✗ 5847
     http_reqs......................: 5847    48.725/s
     iterations.....................: 5847    48.725/s
     vus............................: 1       min=1      max=50
     vus_max........................: 50      min=50     max=50
```

### Interpreting Thresholds

Thresholds are pass/fail criteria:

| Threshold | Target | Meaning |
|-----------|--------|---------|
| `http_req_duration p(95)<500` | 95% < 500ms | 95% of requests complete within 500ms |
| `http_req_failed rate<0.01` | < 1% | Less than 1% of requests fail |

If a threshold fails, it will be marked with `✗`:
```
     ✗ http_req_duration............: avg=623ms p(95)=1.2s
```

## Customizing Tests

### Modify Load Profile

Edit the `stages` array in any test file:

```javascript
export const options = {
  stages: [
    { duration: '1m', target: 100 },  // Ramp up to 100 users
    { duration: '5m', target: 100 },  // Stay at 100 for 5 minutes
    { duration: '1m', target: 0 },    // Ramp down
  ],
};
```

### Adjust Thresholds

```javascript
thresholds: {
  http_req_duration: ['p(95)<200'],  // Stricter: 95% under 200ms
  http_req_failed: ['rate<0.001'],   // Stricter: 0.1% failure rate
},
```

### Add Custom Checks

```javascript
check(res, {
  'custom check': (r) => r.body.includes('expected value'),
});
```

## Output Formats

### JSON Output
```bash
k6 run --out json=results.json load-tests/k6/scenarios/api-health.js
```

### CSV Output
```bash
k6 run --out csv=results.csv load-tests/k6/scenarios/api-health.js
```

### InfluxDB (for Grafana dashboards)
```bash
k6 run --out influxdb=http://localhost:8086/k6 load-tests/k6/scenarios/api-health.js
```

## CI/CD Integration

### GitHub Actions Example

```yaml
- name: Run k6 Load Tests
  uses: grafana/k6-action@v0.3.1
  with:
    filename: load-tests/k6/scenarios/api-health.js
  env:
    BASE_URL: ${{ secrets.STAGING_URL }}
```

## Troubleshooting

### Common Issues

1. **Connection refused**: Ensure the application is running
2. **Timeout errors**: Check network connectivity or increase timeout in config
3. **High failure rate**: Server may be overloaded; reduce VUs or check server logs

### Debug Mode

Run with verbose output:
```bash
k6 run --verbose load-tests/k6/scenarios/api-health.js
```

### Single Iteration Test

Test script without load:
```bash
k6 run --iterations 1 --vus 1 load-tests/k6/scenarios/api-health.js
```
