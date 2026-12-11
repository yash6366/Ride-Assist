module.exports = {
  preset: 'react-native',
  testMatch: ['**/__tests__/**/*.test.(ts|tsx)'],
  testPathIgnorePatterns: ['/node_modules/', '/backend/', '/admin-dashboard/', '/android/'],
  setupFiles: ['<rootDir>/__tests__/setup.ts'],
  transformIgnorePatterns: [
    'node_modules/(?!(react-native|@react-native|@react-navigation|react-native-svg|react-native-screens|react-native-safe-area-context|@react-native-async-storage)/)',
  ],
};
