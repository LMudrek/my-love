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
    .filter({ has: group.getByRole('heading', { name: title, exact: true }) });
}
