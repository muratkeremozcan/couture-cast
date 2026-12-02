// Proxy to merge react-native-web and missing react-native native-only exports
export * from 'react-native-web'

// Mock native Fabric TurboModuleRegistry
export const TurboModuleRegistry = {
  get: (name) => null,
  getEnforcing: (name) => ({}),
}

// react-native-screens 4.23 (Expo SDK 55) imports these from the package root instead of
// their Libraries/Utilities deep paths. Same stubs as react-native-libraries.js, defined here
// because that file holds JSX, which Vite does not transform in a .js file outside the optimizer.
export const codegenNativeComponent = (name) => name
export const codegenNativeCommands = () => ({})

// Add any other native-only API stubs here if needed in the future
