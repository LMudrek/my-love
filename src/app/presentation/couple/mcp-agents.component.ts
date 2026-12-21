import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { McpTokenInfo, McpTokenScope } from '@domain/ports/couple.port';
import { getHttpStatus } from '@domain/sync/join-flow';
import { ConfirmDialogService } from '@presentation/shared/confirm-dialog/confirm-dialog.service';
import { CoupleFacade } from './couple.facade';

/**
 * Agentes (MCP) atrás da faixa Central (REQ-HARD-28/29): emitir token
 * escopado para um agente, ver os tokens da central e revogar na hora.
 * O valor do token vive só nesta tela, até sair dela — nunca é
 * guardado (nem localStorage, nem estado persistido). Label é texto
 * do casal renderizado com escape do Angular, sem innerHTML.
 */
@Component({
  selector: 'app-mcp-agents',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    <details class="agents" (toggle)="onToggle($event)">
      <summary>Agentes (MCP)</summary>
      <p class="hint">
        Um token para cada agente de IA que vocês conectarem: ele só lê ou também
        escreve, vale por prazo fixo e vocês revogam aqui na hora se vazar. Não é a
        chave da casa: não gera código, não entra como outra pessoa e não vale no app.
      </p>

      @if (error()) { <p class="state error" role="alert">{{ error() }}</p> }
      @if (feedback()) { <p class="state" role="status">{{ feedback() }}</p> }

      @if (issuedToken()) {
        <div class="issued" role="status">
          <p><strong>Token criado.</strong> Copie agora e cole no cliente do agente: ele não aparece de novo.</p>
          <code class="token-value">{{ issuedToken() }}</code>
          <div class="row">
            <button type="button" class="primary" (click)="copyIssued()">Copiar token do agente</button>
            <button type="button" class="link" (click)="hideIssued()">Já guardei, esconder</button>
          </div>
        </div>
      }

      <form class="issue-form" (submit)="issue(); $event.preventDefault()">
        <label>
          Nome do agente
          <input
            type="text"
            [(ngModel)]="label"
            name="mcp-label"
            maxlength="60"
            placeholder="Ex.: Muse do Leo"
            autocomplete="off"
          />
        </label>
        <fieldset class="scope-choice">
          <legend>O que esse agente pode fazer?</legend>
          <label class="choice" [class.selected]="scope() === 'leitura'">
            <input type="radio" name="mcp-scope" value="leitura" [(ngModel)]="scope" />
            Só olhar (leitura)
          </label>
          <label class="choice" [class.selected]="scope() === 'escrita'">
            <input type="radio" name="mcp-scope" value="escrita" [(ngModel)]="scope" />
            Olhar e mexer (escrita também lê)
          </label>
        </fieldset>
        <label>
          Vale por quantos dias? (1 a 90)
          <input
            type="number"
            [(ngModel)]="validityDays"
            name="mcp-validity"
            min="1"
            max="90"
            step="1"
            inputmode="numeric"
          />
        </label>
        <button type="submit" class="primary" [disabled]="busy() || !label().trim()">
          {{ busy() ? 'Emitindo…' : 'Emitir token para agente' }}
        </button>
      </form>

      <h3>Tokens desta central</h3>
      @if (loading()) {
        <p class="hint" role="status">Carregando os tokens…</p>
      } @else if (tokens().length === 0) {
        <p class="hint">Nenhum agente conectado ainda. Emita um token acima para conectar o primeiro.</p>
      } @else {
        <ul class="token-list">
          @for (token of tokens(); track token.id) {
            <li class="token-item">
              <div class="token-main">
                <strong>{{ token.label }}</strong>
                <span class="token-meta">
                  {{ token.person === 'julia' ? 'Júlia' : 'Leonardo' }} ·
                  {{ scopeText(token) }} · {{ statusText(token) }}
                </span>
                <span class="token-meta">
                  expira em {{ formatDate(token.expiresAt) }} ·
                  {{ token.lastUsedAt ? 'usado por último em ' + formatDate(token.lastUsedAt) : 'ainda não usado' }}
                </span>
              </div>
              @if (isActive(token)) {
                <button
                  type="button"
                  class="link danger"
                  [attr.aria-label]="'Revogar token ' + token.label"
                  [disabled]="busy()"
                  (click)="revoke(token)"
                >
                  Revogar
                </button>
              }
            </li>
          }
        </ul>
      }
    </details>
  `,
  styles: [`
    .agents{border-top:1px solid var(--beige);margin-top:16px;padding-top:12px}
    summary{min-height:44px;cursor:pointer;font-weight:700;display:flex;align-items:center}
    .hint{color:var(--blue-ink)}
    h3{font-size:20px;margin:20px 0 8px}
    label{display:block;font-weight:600;margin:12px 0}
    input[type="text"],input[type="number"]{display:block;width:100%;max-width:100%;box-sizing:border-box;margin-top:6px;padding:12px;font-size:18px;border:1.5px solid var(--beige-strong);border-radius:var(--radius);background:var(--warm-white)}
    fieldset{border:0;padding:0;margin:16px 0}
    legend{font-weight:600;margin-bottom:8px}
    .choice{display:flex;align-items:center;gap:10px;min-height:48px;padding:10px 14px;border:1.5px solid var(--beige-strong);border-radius:var(--radius);cursor:pointer;margin:8px 0}
    .choice.selected{border-color:var(--gold);background:var(--cream)}
    .choice input{width:20px;height:20px;accent-color:var(--navy);flex:none}
    .primary{min-height:48px;padding:10px 20px;border-radius:999px;font-weight:700;cursor:pointer;border:1.5px solid var(--gold);background:var(--gold);color:var(--navy);font-size:17px}
    button:disabled{opacity:.55}
    .link{background:none;border:none;color:var(--navy);text-decoration:underline;text-underline-offset:3px;cursor:pointer;font:inherit;font-weight:600;min-height:44px;padding:0 8px}
    .link.danger{color:var(--danger)}
    .row{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
    .state{padding:12px 16px;border:1px solid var(--beige-strong);border-radius:var(--radius);background:var(--cream)}
    .state.error{border-color:var(--danger);color:var(--danger)}
    .issued{border:1px solid var(--beige-strong);border-radius:var(--radius);background:var(--cream);padding:16px;margin:16px 0}
    .token-value{display:block;word-break:break-all;overflow-wrap:anywhere;background:var(--warm-white);border:1px solid var(--beige);border-radius:8px;padding:12px;margin:12px 0;font-size:15px}
    .token-list{list-style:none;margin:0;padding:0;display:grid;gap:8px}
    .token-item{display:flex;justify-content:space-between;align-items:center;gap:12px;border:1px solid var(--beige);border-radius:var(--radius);padding:12px 16px;flex-wrap:wrap}
    .token-main{display:grid;gap:2px;min-width:0;overflow-wrap:anywhere}
    .token-meta{color:var(--blue-ink);font-size:15px}
    @media(max-width:560px){.issue-form .primary,.issued .primary{width:100%}}
  `],
})
export class McpAgentsComponent {
  private readonly facade = inject(CoupleFacade);
  private readonly confirmDialog = inject(ConfirmDialogService);

  protected readonly label = signal('');
  protected readonly scope = signal<McpTokenScope>('leitura');
  protected readonly validityDays = signal(30);
  protected readonly tokens = signal<McpTokenInfo[]>([]);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly feedback = signal('');
  /** Valor recém-emitido: só nesta tela, nunca persistido. */
  protected readonly issuedToken = signal('');
  private loaded = false;

  protected onToggle(event: Event): void {
    const details = event.target as HTMLDetailsElement;
    if (details.open) {
      if (!this.loaded) void this.load();
    } else {
      // Sair da tela de emissão apaga o valor da memória da tela.
      this.issuedToken.set('');
    }
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      this.tokens.set(await this.facade.listMcpTokens());
      this.loaded = true;
    } catch (err) {
      this.error.set(this.errorText(err, 'Não consegui carregar os tokens agora.'));
    } finally {
      this.loading.set(false);
    }
  }

  protected async issue(): Promise<void> {
    const label = this.label().trim();
    const validityDays = Number(this.validityDays());
    if (!label) return;
    if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > 90) {
      this.error.set('Confira a validade: são de 1 a 90 dias.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.feedback.set('');
    try {
      const scopes: McpTokenScope[] =
        this.scope() === 'escrita' ? ['leitura', 'escrita'] : ['leitura'];
      const created = await this.facade.createMcpToken({ label, scopes, validityDays });
      this.issuedToken.set(created.token);
      this.label.set('');
      this.loaded = false;
      await this.load();
    } catch (err) {
      this.error.set(this.errorText(err, 'Não consegui emitir o token agora.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async copyIssued(): Promise<void> {
    const token = this.issuedToken();
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      this.feedback.set('Token copiado. Cole no cliente do agente e depois esconda aqui.');
    } catch {
      this.feedback.set('Copie o token manualmente da caixa acima.');
    }
  }

  protected hideIssued(): void {
    this.issuedToken.set('');
    this.feedback.set('Token escondido. Se perder, revogue e emita outro.');
  }

  protected async revoke(token: McpTokenInfo): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(
      `Revogar o token "${token.label}"? O agente para de funcionar na hora e não tem volta: para conectar de novo, é emitir outro token.`,
      { confirmLabel: 'Revogar token' },
    );
    if (!confirmed) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.facade.revokeMcpToken(token.id);
      this.feedback.set(`Token "${token.label}" revogado. O agente já não entra mais.`);
      this.loaded = false;
      await this.load();
    } catch (err) {
      this.error.set(this.errorText(err, 'Não consegui revogar o token agora.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected isActive(token: McpTokenInfo): boolean {
    return token.revokedAt === null && token.expiresAt > Date.now();
  }

  protected statusText(token: McpTokenInfo): string {
    if (token.revokedAt !== null) return 'revogado';
    if (token.expiresAt <= Date.now()) return 'expirado';
    return 'ativo';
  }

  protected scopeText(token: McpTokenInfo): string {
    return token.scopes.includes('escrita') ? 'olha e mexe' : 'só olha';
  }

  protected formatDate(at: number): string {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(at));
  }

  private errorText(err: unknown, fallback: string): string {
    const status = getHttpStatus(err);
    if (status === 409) {
      return 'Vocês já têm 10 tokens ativos para esta pessoa. Revogue um que não usam mais e tente de novo.';
    }
    if (status === 429) {
      return 'Muitas tentativas seguidas. Esperem um pouco e tentem de novo.';
    }
    if (status === 400) {
      return 'Confira o nome do agente e a validade (1 a 90 dias) e tente de novo.';
    }
    if (status === 401) {
      return 'Esta sessão não está mais valendo. Entrem de novo com o código para gerir os agentes.';
    }
    return `${fallback} Confira a conexão e tente de novo.`;
  }
}
