import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PersonId } from '@domain/catalog/person';
import { isValidInviteCode, normalizeInviteCode } from '@domain/couple/invite-code';
import { classifyJoinFailure, isJoinFailure } from '@domain/sync/join-flow';
import { parseImport } from '@domain/sync/validation';
import { GuideService } from '@presentation/onboarding/guide.service';
import { ConfirmDialogService } from '@presentation/shared/confirm-dialog/confirm-dialog.service';
import { CoupleFacade } from './couple.facade';
import { McpAgentsComponent } from './mcp-agents.component';

export type FirstStepTab = 'titles' | 'roles' | 'home';
type EntryPath = 'create' | 'join';

/** Nossa central — onboarding progressivo, criar/entrar e convite. */
@Component({
  selector: 'app-couple',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, McpAgentsComponent],
  template: `
    @if (facade.enabled) {
      <section class="couple" [class.compact]="connected() && !justConnected() && !showGuide()" aria-label="Nossa central">
        @if (showGuide()) {
          <div class="guide" aria-labelledby="guide-heading">
            <h2 id="guide-heading">Um lugar só para vocês dois</h2>
            <p class="guide-intro">
              Guardem filmes, rolês, agenda, casamento, viagens e dinheiro da casa no mesmo
              caderno. Quando um marca alguma coisa, o outro vê no aparelho dele.
            </p>
            <ol class="steps">
              <li><strong>Digam quem está neste aparelho.</strong><span>É assim que o app sabe se o voto é do Leonardo ou da Júlia.</span></li>
              <li><strong>Criem a central ou entrem com um código.</strong><span>Quem cria recebe um código para mandar para a outra pessoa.</span></li>
              <li><strong>Façam a primeira marcação juntos.</strong><span>Um filme ou um rolê já mostra como o voto dos dois funciona.</span></li>
            </ol>
            <div class="guide-actions">
              <button type="button" class="primary" (click)="startGuide()">Começar agora</button>
              <button type="button" class="link" (click)="skipGuide()">Pular guia</button>
            </div>
          </div>
        }

        @if (facade.mode() === 'cloud' && facade.session(); as session) {
          @if (justConnected()) {
            <h2 id="couple-heading">Central pronta</h2>
            <p class="status">
              Conectado à central como <strong>{{ session.person === 'julia' ? 'Júlia' : 'Leonardo' }}</strong>
              · código <strong class="code">{{ session.code }}</strong> · {{ facade.statusText() }}
            </p>
            <div class="next-step" role="status">
              <p>Mande o código para a outra pessoa entrar. Depois, escolham um filme ou criem o primeiro rolê para ver o voto dos dois funcionando.</p>
              <div class="row">
                <button type="button" class="primary" (click)="firstStep.emit('titles')">Escolher um filme</button>
                <button type="button" class="secondary" (click)="firstStep.emit('roles')">Criar um rolê</button>
              </div>
            </div>
            <div class="invite-actions">
              <button type="button" class="primary" (click)="copyCode(session.code)">Copiar código de convite</button>
              <button type="button" class="secondary" (click)="shareCode(session.code)">Compartilhar convite</button>
              <button type="button" class="link" (click)="syncNow()">Sincronizar agora</button>
            </div>
            @if (inviteFeedback()) { <p class="state" role="status">{{ inviteFeedback() }}</p> }
            <details class="manage">
              <summary>Gerenciar esta central</summary>
              <p>Gerar outro código invalida o anterior. Sair deste aparelho não apaga os dados; eles só param de sincronizar aqui.</p>
              <div class="row">
                <button type="button" class="link" (click)="regenerateCode()" [disabled]="busy()">{{ busy() ? 'Gerando…' : 'Gerar novo código' }}</button>
                <button type="button" class="link danger" (click)="leave()">Sair da central neste aparelho</button>
              </div>
            </details>
            @if (regenerated()) { <p class="state" role="status">{{ regenerated() }}</p> }
            <app-mcp-agents />
          } @else {
            <div class="compact-bar">
              <p class="status" role="status">
                Conectado à central como <strong>{{ session.person === 'julia' ? 'Júlia' : 'Leonardo' }}</strong>
                · {{ facade.statusText() }}
              </p>
              <details class="compact-manage">
                <summary>Central</summary>
                <div class="compact-panel">
                  <p class="hint">Código de convite <strong class="code">{{ session.code }}</strong></p>
                  <p class="hint">Para a outra pessoa entrar, mande o código. Só quem tem o código vê esta central.</p>
                  <div class="invite-actions">
                    <button type="button" class="primary" (click)="copyCode(session.code)">Copiar código de convite</button>
                    <button type="button" class="secondary" (click)="shareCode(session.code)">Compartilhar convite</button>
                    <button type="button" class="link" (click)="syncNow()">Sincronizar agora</button>
                  </div>
                  @if (inviteFeedback()) { <p class="state" role="status">{{ inviteFeedback() }}</p> }
                  <p class="hint">Gerar outro código invalida o anterior. Sair deste aparelho não apaga os dados; eles só param de sincronizar aqui.</p>
                  <div class="row">
                    <button type="button" class="link" (click)="regenerateCode()" [disabled]="busy()">{{ busy() ? 'Gerando…' : 'Gerar novo código' }}</button>
                    <button type="button" class="link danger" (click)="leave()">Sair da central neste aparelho</button>
                  </div>
                  @if (regenerated()) { <p class="state" role="status">{{ regenerated() }}</p> }
                  <app-mcp-agents />
                </div>
              </details>
            </div>
          }
        } @else {
          <h2 id="couple-heading">Conectem os dois aparelhos</h2>
          <p class="intro">Sem conta e sem senha. Uma pessoa cria a central e manda o código; a outra entra com ele. O que um marcar aparece para o outro em até 15 segundos.</p>
          @if (error()) { <p class="state error" role="alert">{{ error() }}</p> }
          @if (facade.sessionExpired()) {
            <p class="state error" role="alert">Este aparelho saiu da central. Entre de novo com o código para voltar a sincronizar; os dados locais continuam aqui.</p>
          }
          <fieldset class="person-choice">
            <legend>Quem é você aqui?</legend>
            <p class="field-help" id="person-help">Escolha o seu nome neste aparelho. Seus votos ficam com a sua cor.</p>
            <div class="choice-grid" aria-describedby="person-help">
              <label class="choice" [class.selected]="person() === 'leonardo'">
                <input type="radio" name="person" value="leonardo" [(ngModel)]="person" />
                <span class="dot leo" aria-hidden="true"></span> Leonardo
              </label>
              <label class="choice" [class.selected]="person() === 'julia'">
                <input type="radio" name="person" value="julia" [(ngModel)]="person" />
                <span class="dot julia" aria-hidden="true"></span> Júlia
              </label>
            </div>
          </fieldset>

          <div class="path-tabs" role="group" aria-label="Como você quer entrar">
            <button type="button" [class.active]="entryPath() === 'create'" [attr.aria-pressed]="entryPath() === 'create'" (click)="entryPath.set('create')">Criar uma central</button>
            <button type="button" [class.active]="entryPath() === 'join'" [attr.aria-pressed]="entryPath() === 'join'" (click)="entryPath.set('join')">Já tenho um código</button>
          </div>

          @if (entryPath() === 'create') {
            <div class="path-panel">
              <h3>Criar para vocês dois</h3>
              <p>Você recebe um código de 8 caracteres para mandar para a outra pessoa. Ela entra com esse código no aparelho dela.</p>
              <button type="button" class="primary" (click)="create()" [disabled]="busy()">{{ busy() ? 'Criando…' : 'Criar nossa central' }}</button>
            </div>
          } @else {
            <form class="path-panel" (submit)="join(); $event.preventDefault()">
              <h3>Entrar na central de vocês</h3>
              <p>Use o código que a outra pessoa mandou. Ele não é uma senha.</p>
              <label>
                Código de convite
                <input type="text" [(ngModel)]="code" name="code" maxlength="8" placeholder="Ex.: K7M2QX9A" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" aria-describedby="code-help" [attr.aria-invalid]="code().length > 0 && !codeValid() ? true : null" />
              </label>
              <p class="field-help" id="code-help">São 8 letras ou números, sem 0, O, 1 ou I. Códigos antigos de 6 ainda valem.</p>
              <button type="submit" class="primary" [disabled]="busy() || !codeValid()">{{ busy() ? 'Entrando…' : 'Entrar com código' }}</button>
              @if (code().length > 0 && !codeValid()) {
                <p class="hint" role="status">Confira o código: ainda faltam caracteres ou há uma letra que não entra no código.</p>
              }
            </form>
          }

          <details class="import-box">
            <summary>Tenho dados de uma versão antiga</summary>
            <p>Importe o arquivo JSON exportado antes. Itens novos entram nesta central; itens apagados não voltam.</p>
            <label class="import">Escolher arquivo JSON<input type="file" accept="application/json" (change)="importFile($event)" /></label>
          </details>
          @if (imported()) { <p class="state" role="status">{{ imported() }}</p> }
        }
      </section>
    }
  `,
  styles: [`
    .couple{background:var(--warm-white);border:1px solid var(--beige);border-radius:var(--radius);padding:20px;margin-bottom:20px}.couple.compact{padding:8px 12px;margin-bottom:16px}.compact-bar{display:grid;grid-template-columns:1fr auto;align-items:center;column-gap:12px}.compact-bar .status{margin:8px 0;min-width:0}.compact-manage{border:0;margin:0;padding:0}.compact-manage[open]{grid-column:1/-1}.compact-manage summary{display:grid;place-items:center;min-height:44px;padding:8px 16px;border:1.5px solid var(--gold);border-radius:999px;width:fit-content;margin-left:auto;cursor:pointer}.compact-panel{margin-top:12px;border-top:1px solid var(--beige);padding-top:12px}
     .guide{border-bottom:1px solid var(--beige);padding-bottom:20px;margin-bottom:20px}
    h2{font-size:clamp(28px,6vw,36px);line-height:1.12;margin:0} h3{font-size:24px;margin:0 0 8px}
    .guide-intro,.intro,.hint,.status,.field-help,.path-panel p,.manage p,.import-box p{color:var(--blue-ink)}
    .guide-intro{font-size:19px}
    .steps{display:grid;gap:12px;margin:20px 0;padding:0;list-style:none;counter-reset:guide-step}
    .steps li{display:grid;grid-template-columns:40px 1fr;column-gap:12px;counter-increment:guide-step}
    .steps li::before{content:counter(guide-step);display:grid;place-items:center;width:36px;height:36px;border:1.5px solid var(--gold);border-radius:999px;color:var(--navy);font-weight:700;grid-row:span 2}
    .steps strong,.steps span{grid-column:2}
    .next-step{border:1px solid var(--beige);border-radius:8px;background:var(--cream);padding:16px;margin:20px 0}
    fieldset{border:0;padding:0;margin:20px 0} legend{font-size:24px;font-weight:600;color:var(--navy)}
    .field-help{margin:4px 0 12px}
    .choice-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    .choice{display:flex;align-items:center;gap:10px;min-height:56px;padding:12px 16px;border:1.5px solid var(--beige-strong);border-radius:var(--radius);cursor:pointer;font-size:20px}
    .choice.selected{border-color:var(--gold);background:var(--cream)}
    .choice input{width:20px;height:20px;accent-color:var(--navy)}
    .dot{width:12px;height:12px;border-radius:999px}.dot.leo{background:var(--navy)}.dot.julia{background:var(--gold)}
    .path-tabs{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:4px;border:1px solid var(--beige);border-radius:999px;background:var(--cream)}
    .path-tabs button{min-height:48px;border:0;border-radius:999px;background:transparent;cursor:pointer;font-weight:600;padding:10px 12px}
    .path-tabs button.active{background:var(--navy);color:var(--warm-white)}
    .path-panel{padding:20px 0 4px}
    label{display:block;font-weight:600;margin:12px 0}
    input{display:block;width:100%;margin-top:6px;padding:12px;font-size:18px;border:1.5px solid var(--beige-strong);border-radius:var(--radius);background:var(--warm-white)}
    .primary,.secondary{min-height:48px;padding:10px 20px;border-radius:999px;font-weight:700;cursor:pointer}
    .primary{border:1.5px solid var(--gold);background:var(--gold);color:var(--navy);font-size:19px}
    .secondary{border:1.5px solid var(--navy);background:transparent;color:var(--navy)}
    button:disabled{opacity:.55}
    .guide-actions,.invite-actions,.row{display:flex;gap:12px;flex-wrap:wrap}
    .link{background:none;border:none;color:var(--navy);text-decoration:underline;text-underline-offset:3px;cursor:pointer;font:inherit;font-weight:600;min-height:44px;padding:0 8px}
    .link.danger{color:var(--danger)}
    .state{padding:12px 16px;border:1px solid var(--beige-strong);border-radius:var(--radius);background:var(--cream)}
    .state.error{border-color:var(--danger);color:var(--danger)}
    details{border-top:1px solid var(--beige);margin-top:20px;padding-top:16px}
    summary{min-height:44px;cursor:pointer;font-weight:700}
    @media(max-width:560px){.couple{padding:20px 16px}.couple.compact{padding:8px 12px}.compact-bar .status{font-size:16px}.path-tabs{border-radius:24px}.choice-grid,.path-tabs{grid-template-columns:1fr}.guide-actions .primary,.invite-actions .primary,.invite-actions .secondary,.path-panel .primary{width:100%}}
  `],
})
export class CoupleComponent {
  protected readonly facade = inject(CoupleFacade);
  private readonly guide = inject(GuideService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  readonly firstStep = output<FirstStepTab>();
  protected readonly person = signal<PersonId>('leonardo');
  protected readonly entryPath = signal<EntryPath>('create');
  protected readonly code = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly imported = signal('');
  protected readonly regenerated = signal('');
  protected readonly inviteFeedback = signal('');
  protected readonly justConnected = signal(false);
  protected readonly connected = computed(() => this.facade.mode() === 'cloud' && this.facade.session() !== null);
  protected readonly showGuide = computed(() => this.guide.shouldShow(this.connected()));
  protected readonly codeValid = computed(() => isValidInviteCode(normalizeInviteCode(this.code())));

  protected startGuide(): void {
    this.guide.closeReview();
    document.querySelector('#couple-heading')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  protected skipGuide(): void { this.guide.skip(); }
  protected async create(): Promise<void> {
    this.busy.set(true); this.error.set('');
    try {
      await this.facade.create(this.person());
      this.justConnected.set(true); this.guide.complete();
      this.inviteFeedback.set('Central criada. Copie o código e mande para a outra pessoa.');
    } catch {
      this.error.set('Não consegui criar a central agora. Confira a conexão e toque em Criar nossa central de novo.');
    } finally { this.busy.set(false); }
  }
  protected async join(): Promise<void> {
    const code = normalizeInviteCode(this.code());
    if (!isValidInviteCode(code)) {
      this.error.set('Confira o código de convite: são 8 letras ou números, sem 0, O, 1 ou I.');
      return;
    }
    if (this.facade.hasLocalData()) {
      const confirmed = await this.confirmDialog.confirm('Você já tem itens neste aparelho. Eles serão enviados para esta central e vão aparecer para os dois. Continuar?');
      if (!confirmed) return;
    }
    this.busy.set(true); this.error.set('');
    try {
      await this.facade.join(code, this.person());
      this.code.set(''); this.justConnected.set(true); this.guide.complete();
      this.inviteFeedback.set('Você entrou na central. Os itens dos dois aparelhos vão se encontrar aqui.');
    } catch (err) {
      const failure = isJoinFailure(err) ? err : classifyJoinFailure('join', err);
      this.error.set(failure.message);
    } finally { this.busy.set(false); }
  }
  protected async copyCode(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      this.inviteFeedback.set(`Código ${code} copiado. Mande para a outra pessoa entrar.`);
    } catch { this.inviteFeedback.set(`Copie este código manualmente: ${code}`); }
  }
  protected async shareCode(code: string): Promise<void> {
    const text = `Entre na nossa central do casal com este código: ${code}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Central do Casal', text });
        this.inviteFeedback.set('Convite compartilhado.');
        return;
      }
      await navigator.clipboard.writeText(text);
      this.inviteFeedback.set('Texto do convite copiado. Cole na conversa com a outra pessoa.');
    } catch { this.inviteFeedback.set(`Mande este código para a outra pessoa: ${code}`); }
  }
  protected syncNow(): void {
    this.facade.syncNow();
    this.inviteFeedback.set('Sincronizando agora. O estado aparece no topo desta seção.');
  }
  protected async regenerateCode(): Promise<void> {
    this.busy.set(true); this.regenerated.set('');
    try {
      const code = await this.facade.regenerateCode();
      this.regenerated.set(`Novo código: ${code}. O anterior deixou de valer; mande o novo para a outra pessoa.`);
    } catch {
      this.regenerated.set('Não consegui gerar outro código agora. Confira a conexão e tente de novo.');
    } finally { this.busy.set(false); }
  }
  protected async leave(): Promise<void> {
    const confirmed = await this.confirmDialog.confirm('Sair da central neste aparelho? Os dados continuam aqui, mas param de sincronizar com o outro aparelho.');
    if (confirmed) { this.facade.leave(); this.justConnected.set(false); this.entryPath.set('create'); }
  }
  protected importFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = parseImport(String(reader.result));
        const added = this.facade.importJson(data);
        this.imported.set(`Importação concluída: ${added.titles} título(s) e ${added.roles} rolê(s) novo(s).`);
        this.error.set('');
      } catch {
        this.error.set('Não consegui importar esse arquivo. Escolha o JSON exportado pelo app e tente de novo.');
      }
    };
    reader.readAsText(file);
    input.value = '';
  }
}
