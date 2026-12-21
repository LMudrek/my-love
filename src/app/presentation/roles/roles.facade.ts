import { computed, inject, Injectable } from '@angular/core';
import { NewRole } from '../../application/catalog/role-use-cases';
import { StoreService } from '../../core/services/store.service';
import { PersonId } from '../../domain/catalog/person';
import { RoleStatus } from '../../domain/catalog/role';

/** Facade de Rolês (T16), espelho da de títulos. */
@Injectable({ providedIn: 'root' })
export class RolesFacade {
  private readonly store = inject(StoreService);

  readonly roles = this.store.roles;
  readonly lists = this.store.roleLists;

  /** Grupos da lista na ordem da tela (T18: computed, não método). */
  readonly groups = computed(() => {
    const lists = this.lists();
    return [
      {
        key: 'unmarked',
        label: 'Ainda sem marcação',
        items: lists.unmarked,
        empty: 'Nada sem marcação por aqui.',
      },
      {
        key: 'together',
        label: 'Ir juntos',
        items: lists.together,
        empty: 'Quando os dois marcarem o mesmo rolê, ele aparece aqui.',
      },
      {
        key: 'leo',
        label: 'Só o Leo quer',
        items: lists.onlyLeonardo,
        empty: 'Nada só do Leo por aqui.',
      },
      {
        key: 'julia',
        label: 'Só a Júlia quer',
        items: lists.onlyJulia,
        empty: 'Nada só da Júlia por aqui.',
      },
      {
        key: 'doing',
        label: 'Fazendo',
        items: lists.doing,
        empty: 'Nada em andamento.',
      },
      {
        key: 'done',
        label: 'Já fomos',
        items: lists.done,
        empty: 'Nenhum rolê feito ainda.',
      },
    ];
  });

  addRole(data: NewRole): void {
    this.store.addRole(data);
  }

  toggleWanted(id: string, person: PersonId): void {
    this.store.toggleRoleWanted(id, person);
  }

  setStatus(id: string, status: RoleStatus): void {
    this.store.setRoleStatus(id, status);
  }

  remove(id: string): void {
    this.store.removeRole(id);
  }

  loadExamples(): void {
    this.store.loadExamples();
  }
}
