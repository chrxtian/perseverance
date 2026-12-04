/**
 * Telemetría mínima con el patrón de Open MCT.
 * - Cada canal declara su nombre y su unidad (Open MCT: `telemetry.values` en el objeto de dominio).
 * - Un proveedor decide qué canales atiende (`supportsRequest` / `supportsSubscribe`) y los sirve con
 *   `request` (histórico) y `subscribe` (en vivo). Open MCT: example/generator/GeneratorProvider.js:46, :91, :101.
 * - El último proveedor registrado gana (Open MCT: src/api/telemetry/TelemetryAPI.js:169, `unshift` + `find`).
 * Un dato (datum) es `{ utc, value, ...extras }`.
 */
export function createTelemetry() {
  const providers = [];
  const channels = [];
  const find = (method, channel) => providers.find((p) => p[method]?.(channel));

  return {
    addChannel: (channel) => channels.push(channel),
    addProvider: (provider) => providers.unshift(provider),
    channels: () => channels,
    /** Proveedor que sirve el canal (para mostrar su nombre). */
    providerFor: (channel) => find('supportsRequest', channel) ?? find('supportsSubscribe', channel),
    request(channel, options) {
      const provider = find('supportsRequest', channel);
      return provider ? provider.request(channel, options) : Promise.reject(new Error(`Ningún proveedor sirve "${channel.key}"`));
    },
    canSubscribe: (channel) => Boolean(find('supportsSubscribe', channel)),
    subscribe: (channel, callback) => find('supportsSubscribe', channel).subscribe(channel, callback),
  };
}
