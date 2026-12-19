const baseConfig = require('./jest.config');

module.exports = {
  ...baseConfig,
  testMatch: [
    '<rootDir>/tests/integration/**/*.integration.test.ts',
    '<rootDir>/tests/integration/**/*.integration.test.js',
  ],
  setupFilesAfterEnv: ['<rootDir>/tests/helpers/integrationSetup.ts'],
  collectCoverage: false,
  testTimeout: 30000,
};