module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/*.spec.ts'],
  moduleFileExtensions: ['js', 'json', 'ts'],
  // Prisma 7 generates TypeScript sources with .js import specifiers for compiled output.
  // During Jest tests, resolve those relative imports to their .ts sources.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js};
: '$1' },
};
