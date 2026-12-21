import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ShellFacade } from '@presentation/shell/shell.facade';
import { GuideService } from '@presentation/onboarding/guide.service';
import { ConfirmDialogComponent } from '@presentation/shared/confirm-dialog/confirm-dialog.component';
import { ConfirmDialogService } from '@presentation/shared/confirm-dialog/confirm-dialog.service';
import { AgendaComponent } from '@presentation/agenda/agenda.component';
import { HomeComponent } from '@presentation/home/home.component';
import { CoupleComponent, FirstStepTab } from '@presentation/couple/couple.component';
import { RolesComponent } from '@presentation/roles/roles.component';
import { TitlesComponent } from '@presentation/titles/titles.component';
import { WeddingComponent } from '@presentation/wedding/wedding.component';
import { TripsComponent } from '@presentation/trips/trips.component';
import { WishesComponent } from '@presentation/wishes/wishes.component';
import { MarketComponent } from '@presentation/market/market.component';
import { IncomeComponent } from '@presentation/income/income.component';
import { ExpensesComponent } from '@presentation/expenses/expenses.component';

type Tab =
  | 'home'
  | 'titles'
  | 'roles'
  | 'agenda'
  | 'wedding'
  | 'trips'
  | 'wishes'
  | 'market'
  | 'income'
  | 'expenses';

interface TabGroup {
  label: string;
  tabs: { id: Tab; label: string }[];
}

const TAB_GROUPS: TabGroup[] = [
  {
    label: 'Juntos',
    tabs: [
      { id: 'home', label: 'Início' },
      { id: 'titles', label: 'Filmes e séries' },
      { id: 'roles', label: 'Rolês' },
      { id: 'agenda', label: 'Agenda' },
    ],
  },
  {
    label: 'Vida a dois',
    tabs: [
      { id: 'wedding', label: 'Casamento' },
      { id: 'trips', label: 'Viagens' },
      { id: 'wishes', label: 'Desejos' },
      { id: 'market', label: 'Mercado' },
    ],
  },
  {
    label: 'Dinheiro',
    tabs: [
      { id: 'income', label: 'Renda' },
      { id: 'expenses', label: 'Gastos' },
    ],
  },
];

/** Central do Casal — caderno compartilhado de Leonardo e Júlia. */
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
    <a class="skip-link" href="#conteudo">Pular para o conteúdo</a>
    <div class="awning" aria-hidden="true"></div>
    <header class="hero">
      <h1>Vamos fazer juntos</h1>
      <p class="subtitle">O caderno de Leo e Júlia para a vida a dois</p>
      <p class="people">
        <span class="person leo"><span class="dot leo" aria-hidden="true"></span> Leonardo</span>
        <span class="person julia"><span class="dot julia" aria-hidden="true"></span> Júlia</span>
      </p>
      <p class="connection" role="status">{{ shell.connectionText() }}</p>
    </header>

    <nav class="tabs" aria-label="Seções da central">
      @for (group of tabGroups; track group.label) {
        <div class="tab-group" [attr.aria-label]="group.label">
          <span class="tab-group-label">{{ group.label }}</span>
          <div class="tab-buttons">
            @for (item of group.tabs; track item.id) {
              <button
                type="button"
                [class.active]="tab() === item.id"
                [attr.aria-current]="tab() === item.id ? 'page' : null"
                (click)="selectTab(item.id)"
              >
                {{ item.label }}
              </button>
            }
          </div>
        </div>
      }
    </nav>

    <main id="conteudo" tabindex="-1">
      <app-couple (firstStep)="selectTab($event)" />
      @if (tab() === 'home') {
        <app-home (navigate)="selectTab($event)" />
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
      <p>Feito com o tempo, juntos · {{ shell.footerText() }}</p>
      <div class="footer-actions">
        <button type="button" class="link" (click)="reviewGuide()">Rever guia</button>
        <button type="button" class="link" (click)="exportData()">Exportar meus dados</button>
        <button type="button" class="link danger" (click)="clear()">Apagar tudo</button>
      </div>
    </footer>

    <app-confirm-dialog />
  `,
  styles: [`
    .skip-link{position:absolute;left:16px;top:-64px;z-index:10;background:var(--navy);color:var(--warm-white);padding:12px 16px;border-radius:0 0 8px 8px;font-weight:700}
    .skip-link:focus{top:0}
    .awning{height:18px;background:repeating-linear-gradient(90deg,var(--warm-white) 0 40px,var(--navy) 40px 80px);border-bottom:1px solid var(--beige)}
    .hero{text-align:center;padding:24px 16px 4px}
    h1{font-size:clamp(36px,7vw,52px);line-height:1.05;margin:0}
    .subtitle{color:var(--blue-ink);font-size:19px;margin:6px 0 10px}
    .people{display:flex;justify-content:center;gap:16px;margin:0;font-size:16px;font-weight:600}
    .person{display:inline-flex;align-items:center;gap:6px;color:var(--navy)}.dot{width:10px;height:10px;border-radius:999px}.dot.leo{background:var(--navy)}.dot.julia{background:var(--gold)}
    .connection{margin:8px 0 0;color:var(--blue-ink);font-size:15px}
    .tabs{display:grid;grid-template-columns:2fr 2fr 1fr;gap:16px;max-width:980px;margin:20px auto 8px;padding:0 16px}
    .tab-group{min-width:0}
    .tab-group-label{display:block;margin:0 0 6px;color:var(--blue-ink);font-size:15px;font-weight:600;text-align:center}
    .tab-buttons{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    .tab-group:last-child .tab-buttons{grid-template-columns:1fr}
    .tabs button{min-height:48px;border-radius:999px;border:1.5px solid var(--beige-strong);background:var(--warm-white);color:var(--navy);font-size:17px;font-weight:600;cursor:pointer;padding:8px 10px}
    .tabs button:hover{border-color:var(--navy)}
    .tabs button.active{background:var(--gold);border-color:var(--navy);color:var(--navy);font-size:19px;font-weight:700}
    main{max-width:640px;margin:0 auto;padding:16px 16px 40px}
    footer{text-align:center;padding:0 16px 48px;color:var(--blue-ink);font-size:15px}
    footer p{margin:0 0 8px}
    .footer-actions{display:flex;justify-content:center;flex-wrap:wrap;gap:4px}
    .link{background:none;border:none;color:var(--navy);text-decoration:underline;text-underline-offset:3px;cursor:pointer;font:inherit;font-weight:600;min-height:44px;padding:0 8px}
    .link.danger{color:var(--danger)}
    @media(max-width:720px){
      .hero{padding-top:18px}
      .tabs{display:flex;overflow-x:auto;scroll-snap-type:x proximity;padding:4px 16px 12px;margin-top:16px;scrollbar-width:thin}
      .tab-group{flex:0 0 auto;scroll-snap-align:start}
      .tab-group-label{text-align:left;padding-left:4px}
      .tab-buttons{display:flex}
      .tabs button{flex:0 0 auto;padding-inline:18px;white-space:nowrap}
      main{padding-inline:12px}
    }
  `],
})
export class App {
  // Abertura sempre no Início (decisão do Leonardo em 21/12/2026,
  // revogando a preservação de comportamento do ADR-008).
  protected readonly tab = signal<Tab>('home');
  protected readonly tabGroups = TAB_GROUPS;
  protected readonly shell = inject(ShellFacade);
  private readonly guide = inject(GuideService);
  private readonly confirmDialog = inject(ConfirmDialogService);

  protected selectTab(tab: Tab | FirstStepTab): void {
    this.tab.set(tab);
    document.querySelector('main')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  protected reviewGuide(): void {
    this.guide.review();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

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
    if (confirmed) this.shell.clearAll();
  }
}
