import { Injectable, signal } from '@angular/core';

export interface ConfirmRequest {
  message: string;
  confirmLabel: string;
  cancelLabel: string;
}

/**
 * Diálogo de confirmação próprio (T19), no lugar do confirm() nativo:
 * quem chama faz `await confirmDialog.confirm('...')` e recebe
 * true/false, como antes — mas com a identidade visual do app, foco
 * gerenciado e role="alertdialog". O ConfirmDialogComponent (renderizado
 * no App) exibe o pedido pendente.
 */
@Injectable({ providedIn: 'root' })
export class ConfirmDialogService {
  readonly pending = signal<ConfirmRequest | null>(null);
  private resolvePending: ((answer: boolean) => void) | null = null;

  confirm(
    message: string,
    options: { confirmLabel?: string; cancelLabel?: string } = {},
  ): Promise<boolean> {
    // Um pedido por vez: um segundo confirm recusa o anterior em vez de
    // deixar uma Promise pendurada para sempre.
    this.answer(false);
    this.pending.set({
      message,
      confirmLabel: options.confirmLabel ?? 'Confirmar',
      cancelLabel: options.cancelLabel ?? 'Cancelar',
    });
    return new Promise<boolean>((resolve) => {
      this.resolvePending = resolve;
    });
  }

  answer(answer: boolean): void {
    const resolve = this.resolvePending;
    this.resolvePending = null;
    this.pending.set(null);
    resolve?.(answer);
  }
}
