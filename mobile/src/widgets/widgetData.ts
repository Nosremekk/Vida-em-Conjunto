import { api } from '../api/client';
import { Milestone, WidgetLatestResponse } from '../api/types';
import { storage } from '../utils/storage';

const WIDGET_CACHE_KEY = 'diario_widget_latest_cache_v2';
const MILESTONE_WIDGET_CACHE_KEY = 'diario_widget_milestone_cache_v2';
const WIDGET_TIMEOUT_MS = 8000;

export interface WidgetViewModel {
  hasContent: boolean;
  authorName: string;
  authorInitial: string;
  authorAccent: string;
  body: string;
  updatedLabel: string;
  isOfflineCache: boolean;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WIDGET_TIMEOUT')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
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

  const rawBody = (data.post.body || '').trim();
  const compactBody = rawBody.length > 260 ? `${rawBody.slice(0, 257)}...` : rawBody;

  return {
    hasContent: true,
    authorName: data.post.author_display_name.toUpperCase(),
    authorInitial: (data.post.author_display_name.trim()[0] || 'D').toUpperCase(),
    authorAccent:
      data.post.author_role === 'partner_a' ? '#4A6B82' : '#C28E36',
    body: compactBody || 'Registro no diário.',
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

    const latest = await withTimeout(api.getWidgetLatest('latest_any'), WIDGET_TIMEOUT_MS);
    const vm = mapResponseToViewModel(latest, false);
    await storage.setItem(WIDGET_CACHE_KEY, JSON.stringify(vm));
    return vm;
  } catch {
    const cachedRaw = await storage.getItem(WIDGET_CACHE_KEY);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw) as WidgetViewModel;
        return { ...cached, isOfflineCache: true };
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
  const compactTitle =
    target.title.length > 80 ? `${target.title.slice(0, 77)}...` : target.title;
  return {
    kicker,
    countLabel: days === 0 ? 'HOJE' : `${days} ${unit}`,
    title: compactTitle,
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

    const list = await withTimeout(api.listMilestones(), WIDGET_TIMEOUT_MS);
    const vm = mapMilestonesToViewModel(list, false);
    await storage.setItem(MILESTONE_WIDGET_CACHE_KEY, JSON.stringify(vm));
    return vm;
  } catch {
    const cachedRaw = await storage.getItem(MILESTONE_WIDGET_CACHE_KEY);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw) as MilestoneWidgetViewModel;
        return { ...cached, isOfflineCache: true };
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
