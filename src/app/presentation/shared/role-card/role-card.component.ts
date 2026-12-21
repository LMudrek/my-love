import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { isTogether, PersonId } from '@domain/catalog/person';
import { RoleItem, RoleStatus } from '@domain/catalog/role';

/**
 * Um rolê na lista: tipo, lugar, custo, data, quem marcou e status.
 * Card burro (T17): só input/output — o pai trata os outputs.
 */
@Component({
  selector: 'app-role-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, CurrencyPipe],
  template: `
    <article class="card" [class.together]="isTogether()">
      <div class="body">
        <h3>{{ item().title }}</h3>
        <p class="meta">
          {{ item().type }}
          @if (item().place) {
            · {{ item().place }}
          }
          @if (item().costBRL !== undefined) {
            · {{ item().costBRL | currency: 'BRL' }}
          }
          @if (item().date) {
            · {{ item().date }}
          }
        </p>
        <div class="wanted">
          <button
            type="button"
            class="want leo"
            [class.on]="leoWants()"
            [attr.aria-pressed]="leoWants()"
            (click)="toggleWanted.emit('leonardo')"
          >
            {{ leoWants() ? '✓ Leo quer' : 'Leo quer ir' }}
          </button>
          <button
            type="button"
            class="want julia"
            [class.on]="juliaWants()"
            [attr.aria-pressed]="juliaWants()"
            (click)="toggleWanted.emit('julia')"
          >
            {{ juliaWants() ? '✓ Júlia quer' : 'Júlia quer ir' }}
          </button>
        </div>
        <div class="status-row">
          <label>
            Status
            <select [ngModel]="item().status" (ngModelChange)="statusChange.emit($event)">
              <option value="ideia">Ideia</option>
              <option value="fazendo">Fazendo</option>
              <option value="feito">Já fomos</option>
            </select>
          </label>
          <button type="button" class="remove" (click)="remove.emit()">Remover</button>
        </div>
      </div>
    </article>
  `,
  styles: [
    `
      .card {
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 16px;
        position: relative;
      }
      .card.together {
        border: 2px solid var(--gold);
      }
      .card::before,
      .card::after {
        content: '';
        position: absolute;
        width: 10px;
        height: 10px;
        border-color: var(--navy);
        border-style: solid;
      }
      .card::before {
        top: -1px;
        left: -1px;
        border-width: 2px 0 0 2px;
      }
      .card::after {
        bottom: -1px;
        right: -1px;
        border-width: 0 2px 2px 0;
      }
      h3 {
        margin: 0 0 4px;
        font-size: 22px;
      }
      .meta {
        color: var(--blue-ink);
        margin: 0 0 12px;
        font-size: 15px;
        text-transform: capitalize;
      }
      .wanted {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 12px;
      }
      .want {
        min-height: 44px;
        padding: 8px 16px;
        border-radius: 999px;
        border: 2px solid;
        background: transparent;
        cursor: pointer;
        font-family: inherit;
        font-size: 16px;
      }
      .want.leo {
        border-color: var(--navy);
        color: var(--navy);
      }
      .want.leo.on {
        background: var(--navy);
        color: var(--warm-white);
      }
      .want.julia {
        border-color: var(--navy);
        color: var(--navy);
      }
      .want.julia.on {
        background: var(--navy);
        border-color: var(--gold);
        color: var(--warm-white);
      }
      .status-row {
        display: flex;
        gap: 12px;
        align-items: end;
      }
      .status-row label {
        flex: 1;
        font-size: 14px;
        color: var(--blue-ink);
      }
      .status-row select {
        display: block;
        width: 100%;
        margin-top: 4px;
        padding: 10px 12px;
        font-family: inherit;
        font-size: 16px;
        border: 1px solid var(--beige);
        border-radius: 6px;
        background: var(--warm-white);
        color: var(--navy);
      }
      .remove {
        background: none;
        border: none;
        color: var(--blue-ink);
        cursor: pointer;
        min-height: 44px;
        padding: 0 8px;
        font-size: 15px;
        text-decoration: underline;
      }
    `,
  ],
})
export class RoleCardComponent {
  readonly item = input.required<RoleItem>();

  readonly toggleWanted = output<PersonId>();
  readonly statusChange = output<RoleStatus>();
  readonly remove = output<void>();

  protected readonly leoWants = computed(() => this.item().wantedBy.includes('leonardo'));
  protected readonly juliaWants = computed(() => this.item().wantedBy.includes('julia'));
  protected readonly isTogether = computed(() => isTogether(this.item().wantedBy));
}
