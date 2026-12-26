const { getDefaultConfig } = require('expo/metro-config')
const config = getDefaultConfig(__dirname)

// TypeScript's NodeNext resolution requires `.js` on relative dynamic imports, while the
// source files are `.ts`/`.tsx`. Retry an unresolved relative `.js` specifier without the
// extension so Metro finds the TypeScript module. Real `.js` files still resolve first.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  try {
    return context.resolveRequest(context, moduleName, platform)
  } catch (error) {
    if (moduleName.startsWith('.') && moduleName.endsWith('.js')) {
      return context.resolveRequest(context, moduleName.slice(0, -3), platform)
    }
    throw error
  }
}

// Run a module when it is first used. Evaluating everything at launch kept every shared contract in
// memory, and the engine in SDK 58 needs about 1.4 times the memory per object on iOS.
config.transformer.getTransformOptions = async () => ({
  transform: { experimentalImportSupport: true, inlineRequires: true },
})

module.exports = config
