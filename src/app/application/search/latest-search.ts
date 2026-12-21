/**
 * Busca com cancelamento (T20): só o resultado da busca mais recente
 * vale. Uma busca nova invalida a anterior — quando a anterior resolve
 * (ou falha) depois, o resultado é descartado (null) em vez de
 * sobrescrever a tela com dado velho. O provedor em si não é abortado
 * (a porta é Promise); o cancelamento é da aplicação do resultado,
 * que é o que o usuário vê.
 */
export class LatestSearch {
  private sequence = 0;

  async run<T>(search: () => Promise<T>): Promise<T | null> {
    const id = ++this.sequence;
    try {
      const result = await search();
      return id === this.sequence ? result : null;
    } catch (err) {
      if (id !== this.sequence) return null;
      throw err;
    }
  }

  /** Invalida qualquer busca em voo (ex.: sair da tela). */
  cancel(): void {
    this.sequence++;
  }
}
