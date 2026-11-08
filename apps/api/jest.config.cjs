module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/*.spec.ts'],
  testPathIgnorePatterns: ['/node_modules/', '\\.integration\\.spec\\.ts$'],
  moduleFileExtensions: ['js', 'json', 'ts'],
  // Prisma 7 generates TypeScript sources with .js import paths for compiled output.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
};
