// pnpm monorepo: Metro paketlarni ilova va repo ildizidagi node_modules'dan topadi.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// MUHIM (pnpm): rasm/shrift REGISTRI butun bundle'da BITTA bo'lishi shart.
// Monorepoda @react-native/assets-registry'ning ikki nusxasi bor (react-native → 0.74.87,
// ildizga ko'tarilgani → 0.74.85). Asset modullari bittasiga yozilib, react-native yoki
// expo-asset/expo-font boshqasidan o'qisa: resolveAssetSource → null, "Module N is missing
// from the asset registry" → release APK'da logotip va IKONLAR ko'rinmaydi.
// Yechim: har qanday importni react-native ishlatadigan nusxaga yo'naltiramiz.
const rnDir = path.dirname(require.resolve('react-native/package.json', { paths: [projectRoot] }));
const registryDir = path.dirname(
  require.resolve('@react-native/assets-registry/package.json', { paths: [rnDir] }),
);
config.transformer.assetRegistryPath = path.join(registryDir, 'registry.js');
const upstreamResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName === '@react-native/assets-registry/registry' ||
    moduleName === '@react-native/assets-registry/path-support'
  ) {
    return {
      type: 'sourceFile',
      filePath: path.join(registryDir, `${moduleName.split('/').pop()}.js`),
    };
  }
  return (upstreamResolve ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
