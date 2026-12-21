import { deriveTitleLists } from '../catalog/matching';
import { RoleItem } from '../catalog/role';
import { TitleItem } from '../catalog/title';
import { AgendaEvent, AgendaItem, countNextThreeWeeks, upcomingEvents } from './agenda';
import { TripItem, visitedCountries } from './trips';
import { effectiveWeddingDate, WeddingConfig, weddingDaysRemaining } from './wedding';
import { MarketItem } from './market';
import { WishItem } from './wishes';

/**
 * Início/dashboard (F3): tudo derivado, sem dados próprios. Desenhado
 * extensível para F4/F5 — viagens e desejos já entram nas contas
 * (0 até os módulos existirem na UI), sem quebrar nada.
 */

export interface HomeSummary {
  /** Compromissos nas próximas 3 semanas. */
  agendaNextThreeWeeks: number;
  weddingDate: string;
  weddingDays: number;
  /** Rolês em estado ideia. */
  roleIdeas: number;
  /** Para ver juntos: "Ver juntos" (quero, os dois marcaram) + Assistindo. */
  togetherUnwatched: number;
  /** Desejos em estado quero. */
  wishesQuero: number;
  /** Itens de mercado para comprar. */
  marketToBuy: number;
  /** Países distintos de viagens feitas (0 até a F4). */
  visitedCountries: string[];
  /** Próximos compromissos, até 3 (aniversário rola p/ próxima ocorrência). */
  upcoming: AgendaEvent[];
}

export interface HomeInput {
  titles: TitleItem[];
  roles: RoleItem[];
  agenda: AgendaItem[];
  wedding: WeddingConfig[];
  trips: TripItem[];
  wishes: WishItem[];
  market?: MarketItem[];
}

export function homeSummary(input: HomeInput, today: string): HomeSummary {
  const lists = deriveTitleLists(input.titles);
  const weddingDate = effectiveWeddingDate(input.wedding[0]);
  return {
    agendaNextThreeWeeks: countNextThreeWeeks(input.agenda, input.trips, today),
    weddingDate,
    weddingDays: weddingDaysRemaining(weddingDate, today),
    roleIdeas: input.roles.filter((role) => role.status === 'ideia').length,
    togetherUnwatched: lists.together.length + lists.watching.length,
    wishesQuero: input.wishes.filter((wish) => wish.status === 'quero').length,
    marketToBuy: (input.market ?? []).filter((i) => i.status === 'para-comprar').length,
    visitedCountries: visitedCountries(input.trips),
    upcoming: upcomingEvents(input.agenda, input.trips, today, 3),
  };
}

const WEEKDAYS = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
] as const;

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

/** `2026-12-21` → `segunda-feira, 21 de dezembro de 2026` (dia da
 * semana calculado em UTC sobre a data, sem fuso interferir). */
export function formatTodayLong(today: string): string {
  const [year, month, day] = today.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAYS[weekday]}, ${day} de ${MONTHS[month - 1]} de ${year}`;
}
