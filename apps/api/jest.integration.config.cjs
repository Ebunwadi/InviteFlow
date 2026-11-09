const unit = require('./jest.config.cjs');
module.exports = {
  ...unit,
  testMatch: ['**/*.integration.spec.ts'],
  testPathIgnorePatterns: ['/node_modules/'],
};
