import { TitleKind, TitleSearchResult } from '../catalog/title';

export type TitleSearchKind = TitleKind | 'todos';

/**
 * Porta de busca externa de títulos (T10/T13).
 * Promise, não Observable: o domínio não importa rxjs. Emite []
 * quando não há resultado; rejeita quando o provedor falha — quem
 * chama decide o fallback e a UI mostra o alerta (REQ-13).
 */
export interface TitleSearchPort {
  readonly name: string;
  readonly kinds: readonly TitleKind[];
  search(query: string, kind?: TitleSearchKind): Promise<TitleSearchResult[]>;
}
