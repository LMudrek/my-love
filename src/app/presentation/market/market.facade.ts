import { computed, inject, Injectable } from '@angular/core';
import { StoreService } from '@presentation/state/store.service';
import { marketInCart, NewMarket, sortMarket } from '@domain/modules/market';

/** Facade de Mercado (F4): lista, contagem do carrinho e concluir compra. */
@Injectable({ providedIn: 'root' })
export class MarketFacade {
  private readonly store = inject(StoreService);
  readonly items = this.store.market;
  readonly sorted = computed(() => sortMarket(this.items()));
  readonly inCartCount = computed(() => marketInCart(this.items()).length);
  add(data: NewMarket): void { this.store.addMarketItem(data); }
  edit(id: string, data: NewMarket): void { this.store.editMarketItem(id, data); }
  advanceStatus(id: string): void { this.store.advanceMarketStatus(id); }
  remove(id: string): void { this.store.removeMarketItem(id); }
  completePurchase(): number { return this.store.completePurchase(); }
}
