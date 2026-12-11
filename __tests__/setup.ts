/* Jest setup for the React Native app (referenced by jest.config.js setupFiles). */
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
