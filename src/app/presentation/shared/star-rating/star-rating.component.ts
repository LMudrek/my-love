import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** Nota de 1 a 5 estrelas. Botões de 44px, com rótulo para leitor de tela. */
@Component({
  selector: 'app-star-rating',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stars" role="radiogroup" [attr.aria-label]="label()">
      @for (star of [1, 2, 3, 4, 5]; track star) {
        <button
          type="button"
          class="star"
          [class.filled]="star <= (value() ?? 0)"
          [attr.aria-label]="star + ' de 5 estrelas'"
          [attr.aria-checked]="value() === star"
          role="radio"
          (click)="rated.emit(star)"
        >
          ★
        </button>
      }
    </div>
  `,
  styles: [
    `
      .stars {
        display: flex;
        gap: 2px;
      }
      .star {
        background: none;
        border: none;
        cursor: pointer;
        font-size: 26px;
        line-height: 1;
        min-width: 44px;
        min-height: 44px;
        color: var(--beige);
        padding: 0;
      }
      .star.filled {
        color: var(--gold-ink);
      }
      .star:focus-visible {
        outline: 2px solid var(--navy);
        outline-offset: 2px;
        border-radius: 6px;
      }
    `,
  ],
})
export class StarRatingComponent {
  readonly value = input<number | undefined>(undefined);
  readonly label = input('Nota');
  readonly rated = output<number>();
}
