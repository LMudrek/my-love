import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/**
 * Estado vazio que ensina a próxima ação. O botão só aparece quando a
 * tela tem uma ação concreta para oferecer; texto genérico sozinho não
 * basta para quem está chegando.
 */
@Component({
  selector: 'app-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty-state">
      <p class="empty-title">{{ title() }}</p>
      <p>{{ description() }}</p>
      @if (actionLabel()) {
        <button type="button" class="action" (click)="action.emit()">{{ actionLabel() }}</button>
      }
    </div>
  `,
  styles: [
    `
      .empty-state {
        border: 1px dashed var(--beige-strong);
        border-radius: 8px;
        background: color-mix(in srgb, var(--warm-white) 72%, transparent);
        padding: 20px;
        margin: 12px 0;
      }
      p {
        margin: 0;
        color: var(--blue-ink);
      }
      .empty-title {
        margin-bottom: 4px;
        color: var(--navy);
        font-family: 'Cormorant Garamond', Georgia, serif;
        font-size: 24px;
        font-size: 19px;
        font-weight: 700;
        line-height: 1.2;
      }
      .action {
        min-height: 44px;
        margin-top: 14px;
        padding: 10px 18px;
        border: 1.5px solid var(--gold);
        border-radius: 999px;
        background: var(--gold);
        color: var(--navy);
        font: inherit;
        font-size: 19px;
        font-weight: 700;
        cursor: pointer;
      }
      .action:hover {
        background: var(--gold);
        color: var(--navy);
      }
    `,
  ],
})
export class EmptyStateComponent {
  readonly title = input.required<string>();
  readonly description = input.required<string>();
  readonly actionLabel = input('');
  readonly action = output<void>();
}
