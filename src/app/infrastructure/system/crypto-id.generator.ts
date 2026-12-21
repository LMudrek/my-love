import { IdGenerator } from '../../domain/ports/id-generator.port';

/**
 * Ids de item via crypto (T11, fecha S-19): randomUUID quando existe;
 * senão getRandomValues; Math.random só como último recurso onde não
 * há crypto nenhum (contexto não-seguro antigo).
 */
export class CryptoIdGenerator implements IdGenerator {
  newId(): string {
    const cryptoApi: Crypto | undefined =
      typeof crypto !== 'undefined' ? crypto : undefined;
    if (typeof cryptoApi?.randomUUID === 'function') {
      return cryptoApi.randomUUID();
    }
    if (typeof cryptoApi?.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      cryptoApi.getRandomValues(bytes);
      return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    return `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }
}
