module.exports = {
  preset: 'jest-preset-angular',
  // The preset's own default already carves out .mjs files and
  // @angular/common/locales; keep that (css-animator, which needed an extra
  // carve-out, was removed with the Bootstrap card in #27).
  transformIgnorePatterns: ['node_modules/(?!(.*\\.mjs$|@angular/common/locales/.*\\.js$))'],
  setupFilesAfterEnv: [
    '<rootDir>/src/test-setup/setup-jest.ts',
  ],
  // tsconfig.json's baseUrl ("./") lets specs import via a project-root-relative
  // path (e.g. 'src/app/services/auth.service') instead of a relative path -
  // TypeScript resolves that from tsconfig alone, but Jest's own module
  // resolution needs to be told the same root explicitly.
  modulePaths: ['<rootDir>'],
  testPathIgnorePatterns: ['<rootDir>/node_modules/'],
};
