// Localizadores das listas agrupadas (títulos e rolês): cada grupo é uma
// <section class="list-group"> com um <h3> e os cards dentro.
import type { Locator, Page } from '@playwright/test';

/** A seção do grupo cujo <h3> é `heading` ("Ver juntos", "Só o Leo quer"...). */
export function listGroup(page: Page, heading: string): Locator {
  return page
    .locator('section.list-group')
    .filter({ has: page.getByRole('heading', { name: heading }) });
}

/** O card de `title` dentro de um grupo (o <h3> do card é o título exato). */
export function cardIn(group: Locator, title: string): Locator {
  return group
    .locator('article.card')
    // O locator interno precisa nascer da página: aninhado no grupo, o
    // caminho inclui a <section> ancestral e nunca casa dentro do card
    // (foi o que quebrou 26 testes no 1º run real do CI).
    .filter({ has: group.page().getByRole('heading', { name: title, exact: true }) });
}
