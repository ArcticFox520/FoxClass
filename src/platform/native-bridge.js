export function createNativeBridge(plugin) {
  if (!plugin) {
    throw new TypeError('Native bridge plugin is required');
  }
  return {
    getBridgeInfo: () => plugin.getBridgeInfo(),
    ping: (echo) => plugin.ping({ echo }),
    secureStorageSmokeTest: () => plugin.secureStorageSmokeTest(),
    secureStorageWriteProbe: (args) => plugin.secureStorageWriteProbe(args),
    secureStorageVerifyProbe: (args) => plugin.secureStorageVerifyProbe(args),
    secureStorageClearProbe: () => plugin.secureStorageClearProbe(),
  };
}
