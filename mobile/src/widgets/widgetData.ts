import { api } from '../api/client';
import { WidgetLatestResponse } from '../api/types';
import { storage } from '../utils/storage';

const WIDGET_CACHE_KEY = 'diario_widget_latest_cache';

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
