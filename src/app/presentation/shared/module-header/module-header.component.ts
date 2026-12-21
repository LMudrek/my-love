import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Cabeçalho comum dos módulos: nome e propósito em uma linha. Sem
 * eyebrow nem "próximo passo" narrando o formulário logo abaixo
 * (unslop-ui U1/U4): o estado vazio é quem ensina a primeira ação.
 */
@Component({
  selector: 'app-module-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="module-header">
      <h2 [id]="headingId()">{{ title() }}</h2>
      <p class="purpose">{{ purpose() }}</p>
    </header>
  `,
  styles: [
    `
      .module-header {
        margin: 8px 0 20px;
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
    `,
  ],
})
export class ModuleHeaderComponent {
  readonly headingId = input.required<string>();
  readonly title = input.required<string>();
  readonly purpose = input.required<string>();
}
