import { api } from '../api/client';
import { Milestone, WidgetLatestResponse } from '../api/types';
import { storage } from '../utils/storage';

const WIDGET_CACHE_KEY = 'diario_widget_latest_cache';
const MILESTONE_WIDGET_CACHE_KEY = 'diario_widget_milestone_cache';

export interface WidgetViewModel {
  hasContent: boolean;
  authorName: string;
  authorInitial: string;
  authorAccent: string;
  body: string;
  updatedLabel: string;
  isOfflineCache: boolean;
}

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}.${mm} ${hh}:${min}`;
}

function mapResponseToViewModel(
  data: WidgetLatestResponse | null,
  isOfflineCache: boolean,
): WidgetViewModel {
  if (!data?.post) {
    return {
      hasContent: false,
      authorName: 'DIÁRIO',
      authorInitial: 'D',
      authorAccent: '#B85D43',
      body: 'Nenhum recado fixado na tela inicial ainda.',
      updatedLabel: isOfflineCache ? 'OFFLINE' : 'SEM REGISTROS',
      isOfflineCache,
    };
  }

  return {
    hasContent: true,
    authorName: data.post.author_display_name.toUpperCase(),
    authorInitial: (data.post.author_display_name.trim()[0] || 'D').toUpperCase(),
    authorAccent:
      data.post.author_role === 'partner_a' ? '#4A6B82' : '#C28E36',
    body: data.post.body,
    updatedLabel: formatShortTime(data.updated_at ?? data.post.created_at),
    isOfflineCache,
  };
}

export async function fetchWidgetDataWithFallback(): Promise<WidgetViewModel> {
  try {
    const hasTokens = await api.hydrateTokens();
    if (!hasTokens) {
      return {
        hasContent: false,
        authorName: 'DIÁRIO',
        authorInitial: 'D',
        authorAccent: '#B85D43',
        body: 'Abra o aplicativo para iniciar sessão.',
        updatedLabel: 'DESCONECTADO',
        isOfflineCache: false,
      };
    }

    const latest = await api.getWidgetLatest('latest_any');
    await storage.setItem(WIDGET_CACHE_KEY, JSON.stringify(latest));
    return mapResponseToViewModel(latest, false);
  } catch {
    const cachedRaw = await storage.getItem(WIDGET_CACHE_KEY);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw) as WidgetLatestResponse;
        return mapResponseToViewModel(cached, true);
      } catch {
        // Ignora cache corrompido
      }
    }
    return {
      hasContent: false,
      authorName: 'DIÁRIO',
      authorInitial: 'D',
      authorAccent: '#B85D43',
      body: 'Sem conexão com o servidor privado.',
      updatedLabel: 'OFFLINE',
      isOfflineCache: true,
    };
  }
}

export interface MilestoneWidgetViewModel {
  kicker: string;
  countLabel: string;
  title: string;
  dateLabel: string;
  isOfflineCache: boolean;
}

function formatBrDate(iso: string): string {
  const parts = iso.slice(0, 10).split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso.slice(0, 10);
}

function pickPrimaryMilestone(list: Milestone[]): Milestone | null {
  const upcoming = list
    .filter((m) => (m.kind === 'upcoming' || m.kind === 'recurring_annual') && m.days_count >= 0)
    .sort((a, b) => a.days_count - b.days_count);
  if (upcoming.length > 0) return upcoming[0];

  const past = list.filter((m) => m.kind === 'past').sort((a, b) => b.days_count - a.days_count);
  return past[0] ?? list[0] ?? null;
}

function mapMilestonesToViewModel(
  list: Milestone[],
  isOfflineCache: boolean,
): MilestoneWidgetViewModel {
  const target = pickPrimaryMilestone(list);
  if (!target) {
    return {
      kicker: 'CONTAGEM',
      countLabel: '—',
      title: 'Nenhum marco registrado.',
      dateLabel: 'DIÁRIO',
      isOfflineCache,
    };
  }

  const days = Math.max(0, target.days_count);
  const unit = days === 1 ? 'DIA' : 'DIAS';
  const kicker = target.kind === 'past' ? 'HÁ' : days === 0 ? 'HOJE' : 'FALTAM';
  return {
    kicker,
    countLabel: days === 0 ? 'HOJE' : `${days} ${unit}`,
    title: target.title,
    dateLabel: formatBrDate(target.event_date),
    isOfflineCache,
  };
}

export async function fetchMilestoneWidgetDataWithFallback(): Promise<MilestoneWidgetViewModel> {
  try {
    const hasTokens = await api.hydrateTokens();
    if (!hasTokens) {
      return {
        kicker: 'CONTAGEM',
        countLabel: '—',
        title: 'Abra o aplicativo para iniciar sessão.',
        dateLabel: 'DESCONECTADO',
        isOfflineCache: false,
      };
    }

    const list = await api.listMilestones();
    await storage.setItem(MILESTONE_WIDGET_CACHE_KEY, JSON.stringify(list.slice(0, 10)));
    return mapMilestonesToViewModel(list, false);
  } catch {
    const cachedRaw = await storage.getItem(MILESTONE_WIDGET_CACHE_KEY);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw) as Milestone[];
        return mapMilestonesToViewModel(cached, true);
      } catch {
        // Ignora cache corrompido
      }
    }
    return {
      kicker: 'CONTAGEM',
      countLabel: '—',
      title: 'Sem conexão com o servidor.',
      dateLabel: 'OFFLINE',
      isOfflineCache: true,
    };
  }
}
