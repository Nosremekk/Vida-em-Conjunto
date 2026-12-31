import { Platform } from 'react-native';

import { storage } from '../utils/storage';
import {
  AudioUploadResponse,
  AuthTokenResponse,
  CalendarCategory,
  CalendarEvent,
  CalendarResponse,
  Capsule,
  CapsuleKind,
  ChecklistItem,
  ChecklistList,
  Collection,
  CollectionItem,
  CollectionKind,
  EntityTagsResponse,
  Game,
  GameDetail,
  GameTypeInfo,
  GlobalSearchResponse,
  Goal,
  GoalCategory,
  GoalHorizon,
  GoalStatus,
  ItemStatus,
  MeResponse,
  Milestone,
  MilestoneKind,
  OnThisDayPost,
  PaginatedResponse,
  Photo,
  PhotoContextResponse,
  PhotoKind,
  PhotoKindFilter,
  Place,
  PlaceCategory,
  PlaceStatus,
  Post,
  PostComment,
  PostDetail,
  PostKind,
  PostReactionKind,
  PostReactionSummary,
  RetrospectivePeriod,
  RetrospectiveResponse,
  SoundtrackTrack,
  SoundtrackTrackCreatePayload,
  SoundtrackTrackUpdatePayload,
  TagEntityType,
  TagSummary,
  TripCreatePayload,
  TripDetail,
  TripSummary,
  TripUpdatePayload,
  UploadResponse,
  UserPublic,
  WidgetLatestResponse,
  WishlistForRole,
  WishlistItem,
  WishlistStatus,
} from './types';

const ACCESS_TOKEN_KEY = 'diario_access_token';
const REFRESH_TOKEN_KEY = 'diario_refresh_token';

function normalizeBaseUrl(url: string | undefined): string {
  const raw = (url || 'http://localhost:8000').trim();
  return raw.endsWith('/') ? raw.slice(0, -1) : raw;
}

export const API_BASE_URL = normalizeBaseUrl(process.env.EXPO_PUBLIC_API_URL);

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

class ApiClient {
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private refreshInFlight: Promise<boolean> | null = null;
  private onAuthExpired: (() => void) | null = null;

  setOnAuthExpired(callback: (() => void) | null): void {
    this.onAuthExpired = callback;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  async hydrateTokens(): Promise<boolean> {
    const [access, refresh] = await Promise.all([
      storage.getItem(ACCESS_TOKEN_KEY),
      storage.getItem(REFRESH_TOKEN_KEY),
    ]);
    this.accessToken = access;
    this.refreshToken = refresh;
    return Boolean(access || refresh);
  }

  async saveTokens(access: string, refresh: string): Promise<void> {
    this.accessToken = access;
    this.refreshToken = refresh;
    await Promise.all([
      storage.setItem(ACCESS_TOKEN_KEY, access),
      storage.setItem(REFRESH_TOKEN_KEY, refresh),
    ]);
  }

  async clearTokens(): Promise<void> {
    this.accessToken = null;
    this.refreshToken = null;
    await Promise.all([
      storage.removeItem(ACCESS_TOKEN_KEY),
      storage.removeItem(REFRESH_TOKEN_KEY),
    ]);
  }

  buildUrl(path: string): string {
    return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
  }

  private async tryRefresh(): Promise<boolean> {
    if (!this.refreshToken) return false;
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = (async () => {
      try {
        const res = await fetch(this.buildUrl('/api/v1/auth/refresh'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: this.refreshToken }),
        });
        if (!res.ok) {
          await this.clearTokens();
          return false;
        }
        const data = (await res.json()) as AuthTokenResponse;
        await this.saveTokens(data.access_token, data.refresh_token);
        return true;
      } catch {
        return false;
      } finally {
        this.refreshInFlight = null;
      }
    })();

    return this.refreshInFlight;
  }

  async request<T>(
    path: string,
    options: RequestInit = {},
    allowRefresh = true,
  ): Promise<T> {
    const isFormData =
      typeof FormData !== 'undefined' && options.body instanceof FormData;
    const headers: Record<string, string> = {};

    if (options.headers) {
      if (options.headers instanceof Headers) {
        options.headers.forEach((value: string, key: string) => {
          headers[key] = value;
        });
      } else if (Array.isArray(options.headers)) {
        for (const [key, value] of options.headers) {
          headers[key] = value;
        }
      } else {
        Object.assign(headers, options.headers);
      }
    }

    if (isFormData) {
      // Nunca fixar Content-Type manualmente em FormData para preservar o boundary no Android
      delete headers['Content-Type'];
      delete headers['content-type'];
    } else if (!headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }

    if (this.accessToken) {
      headers['Authorization'] = `Bearer ${this.accessToken}`;
    }

    const res = await fetch(this.buildUrl(path), {
      ...options,
      headers,
    });

    if (res.status === 401 && allowRefresh && this.refreshToken) {
      const refreshed = await this.tryRefresh();
      if (refreshed) {
        return this.request<T>(path, options, false);
      }
      if (this.onAuthExpired) this.onAuthExpired();
    }

    if (!res.ok) {
      let code = 'HTTP_ERROR';
      let message = `Erro na requisição (${res.status}).`;
      try {
        const errBody = (await res.json()) as {
          error?: { code?: string; message?: string };
        };
        if (errBody.error?.code) code = errBody.error.code;
        if (errBody.error?.message) message = errBody.error.message;
      } catch {
        // Mantém fallback
      }
      throw new ApiError(res.status, code, message);
    }

    if (res.status === 204) {
      return undefined as T;
    }
    return (await res.json()) as T;
  }

  // ---- Auth ----
  async login(username: string, password: string): Promise<AuthTokenResponse> {
    const data = await this.request<AuthTokenResponse>(
      '/api/v1/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({
          username,
          password,
          device_name: Platform.OS === 'web' ? 'Navegador Web' : `App ${Platform.OS}`,
        }),
      },
      false,
    );
    await this.saveTokens(data.access_token, data.refresh_token);
    return data;
  }

  async logout(): Promise<void> {
    if (this.refreshToken) {
      try {
        await this.request<void>('/api/v1/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refresh_token: this.refreshToken }),
        });
      } catch {
        // Mesmo offline, limpa tokens locais
      }
    }
    await this.clearTokens();
  }

  getMe(): Promise<MeResponse> {
    return this.request<MeResponse>('/api/v1/auth/me');
  }

  updateMe(payload: {
    display_name?: string;
    accent_color?: string;
    avatar_upload_id?: string | null;
    status_note?: string | null;
  }): Promise<UserPublic> {
    return this.request<UserPublic>('/api/v1/users/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  // ---- Uploads ----
  async uploadImage(
    uri: string,
    kind: 'avatar' | 'cover' | 'post' | 'capsule',
    fileName?: string | null,
    mimeType?: string | null,
    options?: { base64?: string | null },
  ): Promise<UploadResponse> {
    const inferredMime =
      mimeType && mimeType.startsWith('image/')
        ? mimeType
        : uri.toLowerCase().endsWith('.png')
          ? 'image/png'
          : uri.toLowerCase().endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg';
    const ext =
      inferredMime === 'image/png'
        ? 'png'
        : inferredMime === 'image/webp'
          ? 'webp'
          : 'jpg';
    const rawName = (fileName || '').trim();
    const safeName = rawName
      ? rawName.includes('.')
        ? rawName
        : `${rawName}.${ext}`
      : `photo.${ext}`;

    const formData = new FormData();
    formData.append('kind', kind);

    if (Platform.OS === 'web') {
      const blobRes = await fetch(uri);
      const blob = await blobRes.blob();
      formData.append('file', blob, safeName);
      return this.request<UploadResponse>('/api/v1/uploads', {
        method: 'POST',
        body: formData,
      });
    }

    formData.append('file', {
      uri,
      name: safeName,
      type: inferredMime,
    } as unknown as Blob);

    try {
      return await this.request<UploadResponse>('/api/v1/uploads', {
        method: 'POST',
        body: formData,
      });
    } catch (err) {
      // Fallback seguro no Android para URIs content:// ou falhas de multipart
      if (!(err instanceof ApiError) && options?.base64) {
        return this.uploadImageBase64(options.base64, kind);
      }
      throw err;
    }
  }

  uploadImageBase64(
    dataBase64: string,
    kind: 'avatar' | 'cover' | 'post' | 'capsule' = 'post',
  ): Promise<UploadResponse> {
    return this.request<UploadResponse>('/api/v1/uploads/base64', {
      method: 'POST',
      body: JSON.stringify({ kind, data_base64: dataBase64 }),
    });
  }

  async uploadAudio(
    uri: string,
    mimeType: string,
    durationSec: number,
    options?: { base64?: string | null },
  ): Promise<AudioUploadResponse> {
    const cleanMime = (mimeType || 'audio/webm').split(';', 1)[0].trim().toLowerCase();
    const ext = cleanMime.includes('mp4')
      ? 'mp4'
      : cleanMime.includes('m4a')
        ? 'm4a'
        : cleanMime.includes('ogg')
          ? 'ogg'
          : cleanMime.includes('wav')
            ? 'wav'
            : cleanMime.includes('mpeg')
              ? 'mp3'
              : cleanMime.includes('aac')
                ? 'aac'
                : 'webm';
    const fileName = `nota.${ext}`;
    const formData = new FormData();
    formData.append('duration_sec', String(durationSec));

    if (Platform.OS === 'web') {
      const blobRes = await fetch(uri);
      const blob = await blobRes.blob();
      formData.append('file', blob, fileName);
      return this.request<AudioUploadResponse>('/api/v1/audio', {
        method: 'POST',
        body: formData,
      });
    }

    formData.append('file', {
      uri,
      name: fileName,
      type: cleanMime,
    } as unknown as Blob);

    try {
      return await this.request<AudioUploadResponse>('/api/v1/audio', {
        method: 'POST',
        body: formData,
      });
    } catch (err) {
      if (!(err instanceof ApiError) && options?.base64) {
        return this.request<AudioUploadResponse>('/api/v1/audio/base64', {
          method: 'POST',
          body: JSON.stringify({
            data_base64: options.base64,
            mime_type: cleanMime,
            duration_sec: durationSec,
          }),
        });
      }
      throw err;
    }
  }

  // ---- Posts & Widget ----
  listPosts(params?: {
    kind?: PostKind;
    favorite?: boolean;
    limit?: number;
    offset?: number;
  }): Promise<PaginatedResponse<Post>> {
    const query = new URLSearchParams();
    if (params?.kind) query.set('kind', params.kind);
    if (params?.favorite !== undefined) query.set('favorite', params.favorite ? '1' : '0');
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.offset) query.set('offset', String(params.offset));
    const qs = query.toString();
    return this.request<PaginatedResponse<Post>>(`/api/v1/posts${qs ? `?${qs}` : ''}`);
  }

  createPost(payload: {
    kind: PostKind;
    body: string;
    photo_upload_id?: string | null;
    audio_upload_id?: string | null;
    send_to_widget?: boolean;
  }): Promise<Post> {
    return this.request<Post>('/api/v1/posts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getPostDetail(postId: string): Promise<PostDetail> {
    return this.request<PostDetail>(`/api/v1/posts/${postId}`);
  }

  deletePost(postId: string): Promise<void> {
    return this.request<void>(`/api/v1/posts/${postId}`, { method: 'DELETE' });
  }

  addComment(postId: string, body: string): Promise<PostComment> {
    return this.request<PostComment>(`/api/v1/posts/${postId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  }

  getWidgetLatest(slot: 'latest_any' | 'latest_partner_a' | 'latest_partner_b' = 'latest_any'): Promise<WidgetLatestResponse> {
    return this.request<WidgetLatestResponse>(`/api/v1/widget/latest?slot=${slot}`);
  }

  // ---- Collections & Planner ----
  listCollections(): Promise<Collection[]> {
    return this.request<Collection[]>('/api/v1/collections');
  }

  createCollection(payload: {
    name: string;
    description?: string;
    kind: CollectionKind;
  }): Promise<Collection> {
    return this.request<Collection>('/api/v1/collections', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  deleteCollection(collectionId: string): Promise<void> {
    return this.request<void>(`/api/v1/collections/${collectionId}`, { method: 'DELETE' });
  }

  deleteItem(itemId: string): Promise<void> {
    return this.request<void>(`/api/v1/items/${itemId}`, { method: 'DELETE' });
  }

  listCollectionItems(
    collectionId: string,
    params?: { status?: ItemStatus; favorite?: boolean; q?: string },
  ): Promise<PaginatedResponse<CollectionItem>> {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.favorite) query.set('favorite', '1');
    if (params?.q) query.set('q', params.q);
    const qs = query.toString();
    return this.request<PaginatedResponse<CollectionItem>>(
      `/api/v1/collections/${collectionId}/items${qs ? `?${qs}` : ''}`,
    );
  }

  listFavoriteItems(limit = 50): Promise<PaginatedResponse<CollectionItem>> {
    return this.request<PaginatedResponse<CollectionItem>>(
      `/api/v1/items/favorites?limit=${limit}`,
    );
  }

  createItem(
    collectionId: string,
    payload: {
      title: string;
      subtitle?: string | null;
      status: ItemStatus;
      metadata?: Record<string, unknown>;
      cover_upload_id?: string | null;
      rating_a?: number | null;
      rating_b?: number | null;
      review_a?: string | null;
      review_b?: string | null;
      planned_for?: string | null;
      consumed_at?: string | null;
    },
  ): Promise<CollectionItem> {
    return this.request<CollectionItem>(`/api/v1/collections/${collectionId}/items`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateItem(
    itemId: string,
    payload: Partial<{
      title: string;
      subtitle: string | null;
      status: ItemStatus;
      rating_a: number | null;
      rating_b: number | null;
      review_a: string | null;
      review_b: string | null;
      planned_for: string | null;
      consumed_at: string | null;
      is_favorite: boolean;
    }>,
  ): Promise<CollectionItem> {
    return this.request<CollectionItem>(`/api/v1/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  listPlanner(status?: 'planejado' | 'em_andamento'): Promise<PaginatedResponse<CollectionItem>> {
    const qs = status ? `?status=${status}` : '';
    return this.request<PaginatedResponse<CollectionItem>>(`/api/v1/planner${qs}`);
  }

  // ---- Time Capsules ----
  listCapsules(): Promise<Capsule[]> {
    return this.request<Capsule[]>('/api/v1/capsules');
  }

  createCapsule(payload: {
    title: string;
    teaser?: string | null;
    kind: CapsuleKind;
    release_at: string;
    payload_text?: string | null;
    photo_upload_id?: string | null;
    audio_upload_id?: string | null;
  }): Promise<Capsule> {
    return this.request<Capsule>('/api/v1/capsules', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  openCapsule(capsuleId: string): Promise<Capsule> {
    return this.request<Capsule>(`/api/v1/capsules/${capsuleId}/open`, {
      method: 'POST',
    });
  }

  // ---- Retrospectives ----
  getRetrospective(params: {
    period: RetrospectivePeriod;
    start?: string;
    end?: string;
  }): Promise<RetrospectiveResponse> {
    const query = new URLSearchParams({ period: params.period });
    if (params.start) query.set('start', params.start);
    if (params.end) query.set('end', params.end);
    return this.request<RetrospectiveResponse>(`/api/v1/retrospectives?${query.toString()}`);
  }

  // ---- Pluggable Games ----
  listGameTypes(): Promise<GameTypeInfo[]> {
    return this.request<GameTypeInfo[]>('/api/v1/games/types');
  }

  listGames(params?: { status?: 'active' | 'finished'; limit?: number }): Promise<PaginatedResponse<Game>> {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.limit) query.set('limit', String(params.limit));
    const qs = query.toString();
    return this.request<PaginatedResponse<Game>>(`/api/v1/games${qs ? `?${qs}` : ''}`);
  }

  createGame(payload: {
    game_type: string;
    mode: 'live' | 'async';
    config?: Record<string, unknown>;
  }): Promise<Game> {
    return this.request<Game>('/api/v1/games', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getGameDetail(gameId: string): Promise<GameDetail> {
    return this.request<GameDetail>(`/api/v1/games/${gameId}`);
  }

  submitGameMove(gameId: string, move: Record<string, unknown>): Promise<Game> {
    return this.request<Game>(`/api/v1/games/${gameId}/moves`, {
      method: 'POST',
      body: JSON.stringify({ move }),
    });
  }

  resignGame(gameId: string): Promise<Game> {
    return this.request<Game>(`/api/v1/games/${gameId}/resign`, {
      method: 'POST',
    });
  }

  resetGamesScoreboard(includeActive = false): Promise<{ deleted: number }> {
    const qs = includeActive ? '?include_active=true' : '';
    return this.request<{ deleted: number }>(`/api/v1/games/reset-scoreboard${qs}`, {
      method: 'POST',
    });
  }

  searchGeoGuessPlaces(
    q: string,
  ): Promise<{ name: string; display_name: string; lat: number; lng: number }[]> {
    const query = new URLSearchParams({ q });
    return this.request<{ name: string; display_name: string; lat: number; lng: number }[]>(
      `/api/v1/games/geoguess/search?${query.toString()}`,
    );
  }

  getRandomGeoGuessPlace(): Promise<{ name: string; lat: number; lng: number }> {
    return this.request<{ name: string; lat: number; lng: number }>(
      '/api/v1/games/geoguess/random',
    );
  }

  // ---- Milestones ----
  listMilestones(): Promise<Milestone[]> {
    return this.request<Milestone[]>('/api/v1/milestones');
  }

  createMilestone(payload: {
    title: string;
    description?: string | null;
    event_date: string;
    kind: MilestoneKind;
  }): Promise<Milestone> {
    return this.request<Milestone>('/api/v1/milestones', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateMilestone(
    milestoneId: string,
    payload: Partial<{
      title: string;
      description: string | null;
      event_date: string;
      kind: MilestoneKind;
    }>,
  ): Promise<Milestone> {
    return this.request<Milestone>(`/api/v1/milestones/${milestoneId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deleteMilestone(milestoneId: string): Promise<void> {
    return this.request<void>(`/api/v1/milestones/${milestoneId}`, { method: 'DELETE' });
  }

  // ---- Places ----
  listPlaces(params?: {
    status?: PlaceStatus;
    category?: PlaceCategory;
    q?: string;
  }): Promise<Place[]> {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.category) query.set('category', params.category);
    if (params?.q) query.set('q', params.q);
    const qs = query.toString();
    return this.request<Place[]>(`/api/v1/places${qs ? `?${qs}` : ''}`);
  }

  createPlace(payload: {
    name: string;
    category: PlaceCategory;
    location_text?: string | null;
    status: PlaceStatus;
    visit_date?: string | null;
    photo_upload_id?: string | null;
    rating_a?: number | null;
    rating_b?: number | null;
    notes_a?: string | null;
    notes_b?: string | null;
  }): Promise<Place> {
    return this.request<Place>('/api/v1/places', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updatePlace(
    placeId: string,
    payload: Partial<{
      name: string;
      category: PlaceCategory;
      location_text: string | null;
      status: PlaceStatus;
      visit_date: string | null;
      photo_upload_id: string | null;
      rating_a: number | null;
      rating_b: number | null;
      notes_a: string | null;
      notes_b: string | null;
    }>,
  ): Promise<Place> {
    return this.request<Place>(`/api/v1/places/${placeId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deletePlace(placeId: string): Promise<void> {
    return this.request<void>(`/api/v1/places/${placeId}`, { method: 'DELETE' });
  }

  // ---- Posts Update & On This Day ----
  updatePost(
    postId: string,
    payload: Partial<{
      body: string;
      send_to_widget: boolean;
      is_favorite: boolean;
    }>,
  ): Promise<Post> {
    return this.request<Post>(`/api/v1/posts/${postId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  getOnThisDay(): Promise<OnThisDayPost[]> {
    return this.request<OnThisDayPost[]>('/api/v1/feed/on-this-day');
  }

  togglePostReaction(postId: string, kind: PostReactionKind): Promise<PostReactionSummary[]> {
    return this.request<PostReactionSummary[]>(`/api/v1/posts/${postId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ kind }),
    });
  }

  pinPostToWidget(postId: string): Promise<WidgetLatestResponse> {
    return this.request<WidgetLatestResponse>(`/api/v1/posts/${postId}/pin-widget`, {
      method: 'POST',
    });
  }

  unpinWidget(): Promise<WidgetLatestResponse> {
    return this.request<WidgetLatestResponse>('/api/v1/widget/pin', {
      method: 'DELETE',
    });
  }

  // ---- Tags & Global Search ----
  listTags(): Promise<TagSummary[]> {
    return this.request<TagSummary[]>('/api/v1/tags');
  }

  getTagsByEntities(
    entityType: TagEntityType,
    ids: string[],
  ): Promise<Record<string, string[]>> {
    if (ids.length === 0) {
      return Promise.resolve({});
    }
    const qs = new URLSearchParams({
      entity_type: entityType,
      ids: ids.join(','),
    }).toString();
    return this.request<Record<string, string[]>>(`/api/v1/tags/by-entities?${qs}`);
  }

  replaceEntityTags(
    entityType: TagEntityType,
    entityId: string,
    tags: string[],
  ): Promise<EntityTagsResponse> {
    return this.request<EntityTagsResponse>(
      `/api/v1/tags/${entityType}/${encodeURIComponent(entityId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ tags }),
      },
    );
  }

  globalSearch(q?: string, tag?: string): Promise<GlobalSearchResponse> {
    const query = new URLSearchParams();
    if (q && q.trim()) query.set('q', q.trim());
    if (tag && tag.trim()) query.set('tag', tag.trim());
    const qs = query.toString();
    return this.request<GlobalSearchResponse>(`/api/v1/search${qs ? `?${qs}` : ''}`);
  }

  // ---- Checklist ----
  listChecklistLists(): Promise<ChecklistList[]> {
    return this.request<ChecklistList[]>('/api/v1/checklist/lists');
  }

  createChecklistList(payload: {
    name: string;
    color?: string;
    position?: number;
  }): Promise<ChecklistList> {
    return this.request<ChecklistList>('/api/v1/checklist/lists', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateChecklistList(
    listId: string,
    payload: Partial<{ name: string; color: string; position: number }>,
  ): Promise<ChecklistList> {
    return this.request<ChecklistList>(`/api/v1/checklist/lists/${listId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deleteChecklistList(listId: string): Promise<void> {
    return this.request<void>(`/api/v1/checklist/lists/${listId}`, {
      method: 'DELETE',
    });
  }

  listChecklist(listId?: string): Promise<ChecklistItem[]> {
    const qs = listId ? `?list_id=${encodeURIComponent(listId)}` : '';
    return this.request<ChecklistItem[]>(`/api/v1/checklist${qs}`);
  }

  createChecklistItem(text: string, listId?: string): Promise<ChecklistItem> {
    const payload: { text: string; list_id?: string } = { text };
    if (listId) payload.list_id = listId;
    return this.request<ChecklistItem>('/api/v1/checklist', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateChecklistItem(
    itemId: string,
    payload: Partial<{ text: string; is_done: boolean; list_id: string }>,
  ): Promise<ChecklistItem> {
    return this.request<ChecklistItem>(`/api/v1/checklist/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deleteChecklistItem(itemId: string): Promise<void> {
    return this.request<void>(`/api/v1/checklist/${itemId}`, { method: 'DELETE' });
  }

  clearCompletedChecklist(listId?: string): Promise<void> {
    const qs = listId ? `?list_id=${encodeURIComponent(listId)}` : '';
    return this.request<void>(`/api/v1/checklist/completed${qs}`, { method: 'DELETE' });
  }

  // ---- Wishlist ----
  listWishlist(params?: {
    for_role?: WishlistForRole;
    status?: WishlistStatus;
    secret_only?: boolean;
  }): Promise<WishlistItem[]> {
    const query = new URLSearchParams();
    if (params?.for_role) query.set('for_role', params.for_role);
    if (params?.status) query.set('status', params.status);
    if (params?.secret_only) query.set('secret_only', '1');
    const qs = query.toString();
    return this.request<WishlistItem[]>(`/api/v1/wishlist${qs ? `?${qs}` : ''}`);
  }

  createWishlistItem(payload: {
    title: string;
    for_role?: WishlistForRole;
    url?: string | null;
    price_hint?: string | null;
    notes?: string | null;
    status?: WishlistStatus;
    is_secret?: boolean;
  }): Promise<WishlistItem> {
    return this.request<WishlistItem>('/api/v1/wishlist', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateWishlistItem(
    itemId: string,
    payload: Partial<{
      title: string;
      for_role: WishlistForRole;
      url: string | null;
      price_hint: string | null;
      notes: string | null;
      status: WishlistStatus;
      is_secret: boolean;
    }>,
  ): Promise<WishlistItem> {
    return this.request<WishlistItem>(`/api/v1/wishlist/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deleteWishlistItem(itemId: string): Promise<void> {
    return this.request<void>(`/api/v1/wishlist/${itemId}`, { method: 'DELETE' });
  }

  // ---- Soundtrack ----
  listSoundtrack(params?: { favorite?: boolean; q?: string }): Promise<SoundtrackTrack[]> {
    const query = new URLSearchParams();
    if (params?.favorite) query.set('favorite', '1');
    if (params?.q && params.q.trim()) query.set('q', params.q.trim());
    const qs = query.toString();
    return this.request<SoundtrackTrack[]>(`/api/v1/soundtrack${qs ? `?${qs}` : ''}`);
  }

  createSoundtrackTrack(payload: SoundtrackTrackCreatePayload): Promise<SoundtrackTrack> {
    return this.request<SoundtrackTrack>('/api/v1/soundtrack', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateSoundtrackTrack(
    trackId: string,
    payload: SoundtrackTrackUpdatePayload,
  ): Promise<SoundtrackTrack> {
    return this.request<SoundtrackTrack>(`/api/v1/soundtrack/${trackId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deleteSoundtrackTrack(trackId: string): Promise<void> {
    return this.request<void>(`/api/v1/soundtrack/${trackId}`, { method: 'DELETE' });
  }

  // ---- Photos Album ----
  listPhotos(params?: {
    kind?: PhotoKindFilter;
    place_id?: string;
    month?: string;
    favorite?: boolean;
    q?: string;
    limit?: number;
  }): Promise<Photo[]> {
    const query = new URLSearchParams();
    if (params?.kind) query.set('kind', params.kind);
    if (params?.place_id) query.set('place_id', params.place_id);
    if (params?.month) query.set('month', params.month);
    if (params?.favorite) query.set('favorite', '1');
    if (params?.q) query.set('q', params.q);
    if (params?.limit) query.set('limit', String(params.limit));
    const qs = query.toString();
    return this.request<Photo[]>(`/api/v1/photos${qs ? `?${qs}` : ''}`);
  }

  listPhotoMemories(params?: {
    kind?: PhotoKindFilter;
    place_id?: string;
    month?: string;
    favorite?: boolean;
    limit?: number;
  }): Promise<Photo[]> {
    const query = new URLSearchParams();
    if (params?.kind) query.set('kind', params.kind);
    if (params?.place_id) query.set('place_id', params.place_id);
    if (params?.month) query.set('month', params.month);
    if (params?.favorite) query.set('favorite', '1');
    if (params?.limit) query.set('limit', String(params.limit));
    const qs = query.toString();
    return this.request<Photo[]>(`/api/v1/photos/memories${qs ? `?${qs}` : ''}`);
  }

  createPhoto(payload: {
    upload_id: string;
    caption?: string | null;
    taken_date?: string | null;
    kind?: PhotoKind;
    place_id?: string | null;
    share_to_feed?: boolean;
  }): Promise<Photo> {
    return this.request<Photo>('/api/v1/photos', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updatePhoto(
    photoId: string,
    payload: Partial<{
      caption: string | null;
      taken_date: string;
      place_id: string | null;
      is_favorite: boolean;
    }>,
  ): Promise<Photo> {
    return this.request<Photo>(`/api/v1/photos/${photoId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deletePhoto(photoId: string): Promise<void> {
    return this.request<void>(`/api/v1/photos/${photoId}`, { method: 'DELETE' });
  }

  getPhotoContext(photoId: string): Promise<PhotoContextResponse> {
    return this.request<PhotoContextResponse>(`/api/v1/photos/${photoId}/context`);
  }

  // ---- Calendar ----
  getCalendar(month: string): Promise<CalendarResponse> {
    return this.request<CalendarResponse>(
      `/api/v1/calendar?month=${encodeURIComponent(month)}`,
    );
  }

  createCalendarEvent(payload: {
    title: string;
    event_date: string;
    event_time?: string | null;
    category: CalendarCategory;
    notes?: string | null;
  }): Promise<CalendarEvent> {
    return this.request<CalendarEvent>('/api/v1/calendar/events', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateCalendarEvent(
    eventId: string,
    payload: Partial<{
      title: string;
      event_date: string;
      event_time: string | null;
      category: CalendarCategory;
      notes: string | null;
    }>,
  ): Promise<CalendarEvent> {
    return this.request<CalendarEvent>(`/api/v1/calendar/events/${eventId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deleteCalendarEvent(eventId: string): Promise<void> {
    return this.request<void>(`/api/v1/calendar/events/${eventId}`, {
      method: 'DELETE',
    });
  }

  // ---- Trips ----
  listTrips(): Promise<TripSummary[]> {
    return this.request<TripSummary[]>('/api/v1/trips');
  }

  getTripDetail(tripId: string): Promise<TripDetail> {
    return this.request<TripDetail>(`/api/v1/trips/${tripId}`);
  }

  createTrip(payload: TripCreatePayload): Promise<TripSummary> {
    return this.request<TripSummary>('/api/v1/trips', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateTrip(tripId: string, payload: TripUpdatePayload): Promise<TripSummary> {
    return this.request<TripSummary>(`/api/v1/trips/${tripId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deleteTrip(tripId: string): Promise<void> {
    return this.request<void>(`/api/v1/trips/${tripId}`, {
      method: 'DELETE',
    });
  }

  // ---- Year Book HTML ----
  async getYearBookHtml(year: number): Promise<string> {
    const headers: Record<string, string> = {};
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }
    const res = await fetch(`${API_BASE_URL}/api/v1/retrospectives/year-book/${year}`, {
      headers,
    });
    if (!res.ok) {
      throw new ApiError(res.status, 'YEAR_BOOK_ERROR', 'Erro ao gerar Caderno do Ano.');
    }
    return res.text();
  }

  // ---- Archive ZIP Export ----
  async downloadArchiveZip(): Promise<{ blob: Blob; filename: string }> {
    const fetchArchive = async (allowRefresh: boolean): Promise<Response> => {
      const headers: Record<string, string> = {};
      if (this.accessToken) {
        headers['Authorization'] = `Bearer ${this.accessToken}`;
      }
      const res = await fetch(this.buildUrl('/api/v1/export/archive.zip'), { headers });
      if (res.status === 401 && allowRefresh && this.refreshToken) {
        const refreshed = await this.tryRefresh();
        if (refreshed) {
          return fetchArchive(false);
        }
        if (this.onAuthExpired) this.onAuthExpired();
      }
      return res;
    };

    const res = await fetchArchive(true);
    if (!res.ok) {
      let code = 'EXPORT_ARCHIVE_ERROR';
      let message = 'Erro ao exportar acervo (.zip).';
      try {
        const errBody = (await res.json()) as {
          error?: { code?: string; message?: string };
        };
        if (errBody.error?.code) code = errBody.error.code;
        if (errBody.error?.message) message = errBody.error.message;
      } catch {
        // Mantém fallback
      }
      throw new ApiError(res.status, code, message);
    }

    const disposition = res.headers.get('content-disposition') || '';
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    const today = new Date().toISOString().slice(0, 10);
    const filename = match?.[1]?.trim() || `diario-acervo-${today}.zip`;
    const blob = await res.blob();
    return { blob, filename };
  }

  // ---- Goals (Plano de Metas) ----
  listGoals(params?: {
    status?: GoalStatus;
    category?: GoalCategory;
    horizon?: GoalHorizon;
  }): Promise<Goal[]> {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.category) query.set('category', params.category);
    if (params?.horizon) query.set('horizon', params.horizon);
    const qs = query.toString();
    return this.request<Goal[]>(`/api/v1/goals${qs ? `?${qs}` : ''}`);
  }

  createGoal(payload: {
    title: string;
    description?: string | null;
    category?: GoalCategory;
    horizon?: GoalHorizon;
    status?: GoalStatus;
    target_date?: string | null;
    progress?: number;
  }): Promise<Goal> {
    return this.request<Goal>('/api/v1/goals', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateGoal(
    goalId: string,
    payload: Partial<{
      title: string;
      description: string | null;
      category: GoalCategory;
      horizon: GoalHorizon;
      status: GoalStatus;
      target_date: string | null;
      progress: number;
    }>,
  ): Promise<Goal> {
    return this.request<Goal>(`/api/v1/goals/${goalId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deleteGoal(goalId: string): Promise<void> {
    return this.request<void>(`/api/v1/goals/${goalId}`, {
      method: 'DELETE',
    });
  }

  createGoalStep(goalId: string, payload: { title: string }): Promise<Goal> {
    return this.request<Goal>(`/api/v1/goals/${goalId}/steps`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateGoalStep(
    goalId: string,
    stepId: string,
    payload: Partial<{ title: string; is_done: boolean }>,
  ): Promise<Goal> {
    return this.request<Goal>(`/api/v1/goals/${goalId}/steps/${stepId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deleteGoalStep(goalId: string, stepId: string): Promise<Goal> {
    return this.request<Goal>(`/api/v1/goals/${goalId}/steps/${stepId}`, {
      method: 'DELETE',
    });
  }
}

export const api = new ApiClient();
