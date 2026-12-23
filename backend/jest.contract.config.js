const base = require('./jest.config');

module.exports = {
  ...base,
  // Contract/seed/testcontainer harness: gate only the files introduced for #2270/#2271.
  // The full-suite thresholds in jest.config.js remain authoritative for `npm test`.
  collectCoverageFrom: ['tests/contract/openapi.ts', 'tests/helpers/testDatabase.ts', 'tests/fixtures/seed.ts'],
  coverageThreshold: {
    './tests/contract/openapi.ts': { branches: 75, functions: 85, lines: 85, statements: 85 },
    './tests/helpers/testDatabase.ts': { branches: 75, functions: 85, lines: 85, statements: 85 },
    './tests/fixtures/seed.ts': { branches: 85, functions: 85, lines: 85, statements: 85 },
  },
};
