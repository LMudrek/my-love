import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { isTogether, PersonId } from '@domain/catalog/person';
import { TitleItem, TitleStatus } from '@domain/catalog/title';
import { StarRatingComponent } from '@presentation/shared/star-rating/star-rating.component';

/**
 * Um título na lista: pôster, quem marcou, status e notas de 1 a 5.
 * Card burro (T17): só input/output, nenhum acesso a estado/facade —
 * o pai trata os outputs chamando a facade.
 */
@Component({
  selector: 'app-title-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, StarRatingComponent],
  template: `
    <article class="card" [class.together]="isTogether()">
      @if (item().posterUrl) {
        <img class="poster" [src]="item().posterUrl" [alt]="'Pôster de ' + item().title" loading="lazy" />
      }
      <div class="body">
        <h3>{{ item().title }}</h3>
        <p class="meta">
          {{ item().kind === 'filme' ? 'Filme' : 'Série' }}
          @if (item().year) {
            · {{ item().year }}
          }
          · {{ item().source === 'manual' ? 'Adicionado manual' : 'via ' + (item().source === 'tvmaze' ? 'TVMaze' : 'TMDB') }}
        </p>
        @if (item().synopsis) {
          <p class="synopsis">{{ item().synopsis }}</p>
        }
        <label class="where">
          Onde assistir
          <input
            type="text"
            placeholder="Ex.: Netflix, Prime Video…"
            [ngModel]="item().whereToWatch ?? ''"
            (ngModelChange)="whereToWatchChange.emit($event)"
          />
        </label>

        <div class="wanted">
          <button
            type="button"
            class="want leo"
            [class.on]="leoWants()"
            [attr.aria-pressed]="leoWants()"
            (click)="toggleWanted.emit('leonardo')"
          >
            {{ leoWants() ? '✓ Leo quer' : 'Leo quer ver' }}
          </button>
          <button
            type="button"
            class="want julia"
            [class.on]="juliaWants()"
            [attr.aria-pressed]="juliaWants()"
            (click)="toggleWanted.emit('julia')"
          >
            {{ juliaWants() ? '✓ Júlia quer' : 'Júlia quer ver' }}
          </button>
        </div>

        <div class="status-row">
          <label>
            Status
            <select
              [ngModel]="item().status"
              (ngModelChange)="statusChange.emit($event)"
            >
              <option value="quero">Quero ver</option>
              <option value="assistindo">Assistindo</option>
              <option value="assistido">Já vimos</option>
            </select>
          </label>
          <button type="button" class="remove" (click)="remove.emit()">
            Remover
          </button>
        </div>

        @if (item().status === 'assistido') {
          <div class="ratings">
            <div>
              <span class="rating-label leo">Nota do Leo</span>
              <app-star-rating
                [value]="item().ratingLeonardo"
                label="Nota do Leonardo"
                (rated)="ratingChange.emit({ person: 'leonardo', stars: $event })"
              />
            </div>
            <div>
              <span class="rating-label julia">Nota da Júlia</span>
              <app-star-rating
                [value]="item().ratingJulia"
                label="Nota da Júlia"
                (rated)="ratingChange.emit({ person: 'julia', stars: $event })"
              />
            </div>
          </div>
        }
      </div>
    </article>
  `,
  styles: [
    `
      .card {
        display: flex;
        gap: 16px;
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
      .poster {
        width: 84px;
        height: 126px;
        object-fit: cover;
        border-radius: 4px;
        flex-shrink: 0;
      }
      .body {
        flex: 1;
        min-width: 0;
      }
      h3 {
        margin: 0 0 4px;
        font-size: 22px;
      }
      .meta {
        color: var(--blue-ink);
        margin: 0 0 8px;
        font-size: 15px;
      }
      .synopsis {
        margin: 0 0 12px;
        display: -webkit-box;
        -webkit-line-clamp: 3;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .where {
        display: block;
        font-size: 14px;
        color: var(--blue-ink);
        margin-bottom: 12px;
      }
      .where input,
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
      .ratings {
        display: flex;
        flex-wrap: wrap;
        gap: 16px;
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid var(--beige);
      }
      .rating-label {
        color: var(--navy);
        font-size: 15px;
        font-weight: 600;
        text-decoration: underline;
        text-decoration-thickness: 3px;
        text-underline-offset: 4px;
      }
      .rating-label.leo {
        text-decoration-color: var(--navy);
      }
      .rating-label.julia {
        text-decoration-color: var(--gold);
      }
      @media (max-width: 520px) {
        .card {
          flex-direction: column;
        }
        .poster {
          width: 100%;
          height: 180px;
        }
      }
    `,
  ],
})
export class TitleCardComponent {
  readonly item = input.required<TitleItem>();

  readonly toggleWanted = output<PersonId>();
  readonly statusChange = output<TitleStatus>();
  readonly ratingChange = output<{ person: PersonId; stars: number }>();
  readonly whereToWatchChange = output<string>();
  readonly remove = output<void>();

  protected readonly leoWants = computed(() => this.item().wantedBy.includes('leonardo'));
  protected readonly juliaWants = computed(() => this.item().wantedBy.includes('julia'));
  protected readonly isTogether = computed(() => isTogether(this.item().wantedBy));
}
