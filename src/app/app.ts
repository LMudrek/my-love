import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ShellFacade } from '@presentation/shell/shell.facade';
import { ConfirmDialogComponent } from '@presentation/shared/confirm-dialog/confirm-dialog.component';
import { ConfirmDialogService } from '@presentation/shared/confirm-dialog/confirm-dialog.service';
import { AgendaComponent } from '@presentation/agenda/agenda.component';
import { HomeComponent } from '@presentation/home/home.component';
import { CoupleComponent } from '@presentation/couple/couple.component';
import { RolesComponent } from '@presentation/roles/roles.component';
import { TitlesComponent } from '@presentation/titles/titles.component';
import { WeddingComponent } from '@presentation/wedding/wedding.component';
import { TripsComponent } from '@presentation/trips/trips.component';
import { WishesComponent } from '@presentation/wishes/wishes.component';
import { MarketComponent } from '@presentation/market/market.component';
import { IncomeComponent } from '@presentation/income/income.component';
import { ExpensesComponent } from '@presentation/expenses/expenses.component';

type Tab = 'home' | 'titles' | 'roles' | 'agenda' | 'wedding' | 'trips' | 'wishes' | 'market' | 'income' | 'expenses';

/** Central do Casal — MVP 1: Vamos fazer juntos. Sem conta, sem senha. */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    HomeComponent,
    TitlesComponent,
    RolesComponent,
    AgendaComponent,
    WeddingComponent,
    TripsComponent,
    WishesComponent,
    MarketComponent,
    IncomeComponent,
    ExpensesComponent,
    CoupleComponent,
    ConfirmDialogComponent,
  ],
  template: `
    <div class="awning" aria-hidden="true"></div>
    <header class="hero">
      <p class="eyebrow">Central do Casal</p>
      <h1>Vamos fazer juntos</h1>
      <p class="subtitle">de Leo e Júlia, aos poucos</p>
      <p class="people">
        <span class="person leo">● Leonardo</span>
        <span class="person julia">● Júlia</span>
      </p>
    </header>

    <nav class="tabs" aria-label="Seções da central">
      <button
        type="button"
        [class.active]="tab() === 'home'"
        [attr.aria-current]="tab() === 'home' ? 'page' : null"
        (click)="tab.set('home')"
      >
        Início
      </button>
      <button
        type="button"
        [class.active]="tab() === 'titles'"
        [attr.aria-current]="tab() === 'titles' ? 'page' : null"
        (click)="tab.set('titles')"
      >
        Filmes e séries
      </button>
      <button
        type="button"
        [class.active]="tab() === 'roles'"
        [attr.aria-current]="tab() === 'roles' ? 'page' : null"
        (click)="tab.set('roles')"
      >
        Rolês
      </button>
      <button
        type="button"
        [class.active]="tab() === 'agenda'"
        [attr.aria-current]="tab() === 'agenda' ? 'page' : null"
        (click)="tab.set('agenda')"
      >
        Agenda
      </button>
      <button
        type="button"
        [class.active]="tab() === 'wedding'"
        [attr.aria-current]="tab() === 'wedding' ? 'page' : null"
        (click)="tab.set('wedding')"
      >
        Casamento
      </button>
      <button
        type="button"
        [class.active]="tab() === 'trips'"
        [attr.aria-current]="tab() === 'trips' ? 'page' : null"
        (click)="tab.set('trips')"
      >
        Viagens
      </button>
      <button
        type="button"
        [class.active]="tab() === 'wishes'"
        [attr.aria-current]="tab() === 'wishes' ? 'page' : null"
        (click)="tab.set('wishes')"
      >
        Desejos
      </button>
      <button
        type="button"
        [class.active]="tab() === 'market'"
        [attr.aria-current]="tab() === 'market' ? 'page' : null"
        (click)="tab.set('market')"
      >
        Mercado
      </button>
      <button
        type="button"
        [class.active]="tab() === 'income'"
        [attr.aria-current]="tab() === 'income' ? 'page' : null"
        (click)="tab.set('income')"
      >
        Renda
      </button>
      <button
        type="button"
        [class.active]="tab() === 'expenses'"
        [attr.aria-current]="tab() === 'expenses' ? 'page' : null"
        (click)="tab.set('expenses')"
      >
        Gastos
      </button>
    </nav>

    <main>
      <app-couple />
      @if (tab() === 'home') {
        <app-home (navigate)="tab.set($event)" />
      } @else if (tab() === 'titles') {
        <app-titles />
      } @else if (tab() === 'roles') {
        <app-roles />
      } @else if (tab() === 'agenda') {
        <app-agenda />
      } @else if (tab() === 'wedding') {
        <app-wedding />
      } @else if (tab() === 'trips') {
        <app-trips />
      } @else if (tab() === 'wishes') {
        <app-wishes />
      } @else if (tab() === 'market') {
        <app-market />
      } @else if (tab() === 'income') {
        <app-income />
      } @else {
        <app-expenses />
      }
    </main>

    <footer>
      <p>
        Feito com o tempo, juntos ·
        {{ shell.footerText() }}
      </p>
      <button type="button" class="link" (click)="exportData()">Exportar meus dados</button>
      <button type="button" class="link danger" (click)="clear()">Apagar tudo</button>
    </footer>

    <app-confirm-dialog />
  `,
  styles: [
    `
      .awning {
        height: 26px;
        background: repeating-linear-gradient(
          90deg,
          #fffdf7 0 40px,
          #1b3a5c 40px 80px
        );
        border-bottom: 1px solid #c9c0a6;
      }
      .hero {
        text-align: center;
        padding: 32px 16px 8px;
      }
      .eyebrow {
        font-style: italic;
        letter-spacing: 0.28em;
        text-transform: uppercase;
        font-size: 12px;
        color: #3d6d99;
        margin: 0 0 8px;
      }
      h1 {
        font-family: 'Cormorant Garamond', serif;
        font-weight: 500;
        font-size: clamp(34px, 8vw, 58px);
        line-height: 1.05;
        margin: 0;
      }
      .subtitle {
        font-style: italic;
        color: #3d6d99;
        font-size: 19px;
        margin: 8px 0 12px;
      }
      .people {
        display: flex;
        justify-content: center;
        gap: 16px;
        margin: 0;
        font-size: 16px;
      }
      .person.leo {
        color: #1b3a5c;
      }
      .person.julia {
        color: #a9852f;
      }
      .tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        justify-content: center;
        margin: 20px 0 8px;
        padding: 0 16px;
      }
      .tabs button {
        flex: 1 1 130px;
        max-width: 220px;
        min-height: 48px;
        border-radius: 999px;
        border: 1.5px solid #a9852f;
        background: transparent;
        color: #a9852f;
        font-family: 'EB Garamond', serif;
        font-style: italic;
        font-size: 18px;
        cursor: pointer;
      }
      .tabs button.active {
        background: #a9852f;
        color: #fffdf7;
      }
      main {
        max-width: 640px;
        margin: 0 auto;
        padding: 16px 16px 40px;
      }
      footer {
        text-align: center;
        padding: 0 16px 48px;
        color: #3d6d99;
        font-size: 14px;
      }
      footer p {
        text-transform: uppercase;
        letter-spacing: 0.12em;
        font-size: 12px;
        opacity: 0.7;
      }
      .link {
        background: none;
        border: none;
        color: #a9852f;
        text-decoration: underline;
        cursor: pointer;
        font: inherit;
        min-height: 44px;
        padding: 0 8px;
      }
      .link.danger {
        color: #3d6d99;
      }
    `,
  ],
})
export class App {
  protected readonly tab = signal<Tab>('titles');
  protected readonly shell = inject(ShellFacade);
  private readonly confirmDialog = inject(ConfirmDialogService);

  protected exportData(): void {
    const data = this.shell.exportJson();
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'central-do-casal-mvp1.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  protected async clear(): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(
      'Apagar tudo o que está salvo neste navegador (filmes, rolês, agenda, casamento, viagens, desejos, mercado, renda e gastos)?',
    );
    if (confirmed) {
      this.shell.clearAll();
    }
  }
}
