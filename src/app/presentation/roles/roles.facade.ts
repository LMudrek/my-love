import { inject, Injectable } from '@angular/core';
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
