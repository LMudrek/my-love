import { Observable } from 'rxjs';
import { TitleSearchResult } from '../../domain/catalog/title';

/**
 * Contrato de provedor de busca de títulos.
 * Nada aqui é fixado num provedor: o TitleSearchService usa a primeira
 * implementação registrada que consegue responder, e o cadastro manual
 * sempre funciona mesmo com todos os provedores fora do ar.
 */
export interface TitleProvider {
  /** Nome legível, ex.: 'TVMaze'. */
  readonly name: string;
  /** Tipos que este provedor cobre. */
  readonly kinds: readonly ('filme' | 'serie')[];
  /** Busca por texto. Emite [] quando não há resultado; erro quando falha. */
  search(query: string): Observable<TitleSearchResult[]>;
}
