module.exports = {
  preset: '@react-native/jest-preset',
  setupFiles: ['<rootDir>/jest.setup.js'],
  // These packages ship untranspiled ES modules / TypeScript.
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-native-firebase|@react-navigation|react-native-image-picker|react-native-keychain|react-native-paper|react-native-vector-icons|react-native-safe-area-context|react-native-screens|react-native-svg)/)',
  ],
};
