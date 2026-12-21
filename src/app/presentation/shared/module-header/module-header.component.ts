import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Cabeçalho comum dos módulos: nome, propósito em uma linha e, quando
 * ajuda, o próximo passo. Mantém a mesma ordem de leitura em todas as
 * abas sem transformar cada tela num cartão decorativo.
 */
@Component({
  selector: 'app-module-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="module-header">
      <p class="eyebrow">{{ eyebrow() }}</p>
      <h2 [id]="headingId()">{{ title() }}</h2>
      <p class="purpose">{{ purpose() }}</p>
      @if (nextStep()) {
        <p class="next-step"><strong>Próximo passo:</strong> {{ nextStep() }}</p>
      }
    </header>
  `,
  styles: [
    `
      .module-header {
        margin: 8px 0 20px;
      }
      .eyebrow {
        margin: 0 0 4px;
        color: var(--gold-ink);
        font-size: 14px;
        font-weight: 600;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }
      h2 {
        margin: 0;
        font-size: clamp(30px, 7vw, 38px);
        line-height: 1.1;
      }
      .purpose {
        max-width: 58ch;
        margin: 8px 0 0;
        color: var(--blue-ink);
        font-size: 19px;
      }
      .next-step {
        max-width: 58ch;
        margin: 8px 0 0;
        color: var(--navy);
      }
      .next-step strong {
        color: var(--gold-ink);
      }
    `,
  ],
})
export class ModuleHeaderComponent {
  readonly headingId = input.required<string>();
  readonly eyebrow = input.required<string>();
  readonly title = input.required<string>();
  readonly purpose = input.required<string>();
  readonly nextStep = input('');
}
