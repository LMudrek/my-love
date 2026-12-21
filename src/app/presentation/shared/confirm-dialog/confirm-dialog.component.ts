import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  HostListener,
  inject,
  viewChild,
} from '@angular/core';
import { ConfirmDialogService } from './confirm-dialog.service';

/**
 * Diálogo de confirmação (T19): overlay + cartão na identidade
 * creme/azul-marinho/dourado serifada. Acessível: role="alertdialog",
 * aria-modal, foco vai para o botão de cancelar ao abrir (a ação segura
 * é o padrão, como no confirm() nativo) e Esc cancela.
 */
@Component({
  selector: 'app-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (dialog.pending(); as request) {
      <div class="backdrop">
        <div
          class="dialog"
          role="alertdialog"
          aria-modal="true"
          aria-describedby="confirm-dialog-message"
        >
          <p id="confirm-dialog-message" class="message">{{ request.message }}</p>
          <div class="actions">
            <button
              #cancelButton
              type="button"
              class="cancel"
              (click)="dialog.answer(false)"
            >
              {{ request.cancelLabel }}
            </button>
            <button type="button" class="confirm" (click)="dialog.answer(true)">
              {{ request.confirmLabel }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .backdrop {
        position: fixed;
        inset: 0;
        background: rgb(27 58 92 / 45%);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        z-index: 50;
      }
      .dialog {
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 24px;
        max-width: 420px;
        width: 100%;
        box-shadow: 0 12px 32px rgb(27 58 92 / 25%);
      }
      .message {
        margin: 0 0 20px;
        font-size: 18px;
        color: var(--navy);
      }
      .actions {
        display: flex;
        gap: 12px;
        justify-content: flex-end;
        flex-wrap: wrap;
      }
      button {
        min-height: 44px;
        padding: 10px 20px;
        border-radius: 999px;
        font-family: 'EB Garamond', serif;
        font-style: italic;
        font-size: 19px;
        font-weight: 700;
        cursor: pointer;
      }
      .cancel {
        border: 1.5px solid var(--navy);
        background: transparent;
        color: var(--navy);
      }
      .confirm {
        border: 1.5px solid var(--gold);
        background: var(--gold);
        color: var(--navy);
      }
      button:focus-visible {
        outline: 2px solid var(--navy);
        outline-offset: 2px;
      }
    `,
  ],
})
export class ConfirmDialogComponent {
  protected readonly dialog = inject(ConfirmDialogService);
  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancelButton');

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.dialog.pending()) this.dialog.answer(false);
  }

  constructor() {
    // Foco no botão seguro ao abrir; sem isso o teclado continua na
    // página atrás do diálogo.
    effect(() => {
      if (this.dialog.pending()) {
        queueMicrotask(() => this.cancelButton()?.nativeElement.focus());
      }
    });
  }
}
