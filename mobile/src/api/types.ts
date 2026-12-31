export type PartnerRole = 'partner_a' | 'partner_b';

export interface UserPublic {
  id: string;
  role: PartnerRole;
  username: string;
  display_name: string;
  accent_color: string;
  avatar_url: string | null;
  status_note?: string | null;
  status_updated_at?: string | null;
}

export interface AuthTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: 'bearer';
  expires_in: number;
  user: UserPublic;
}

export interface MeResponse {
  user: UserPublic;
  partner: UserPublic | null;
}

export interface UploadResponse {
  id: string;
  kind: 'avatar' | 'cover' | 'post' | 'capsule';
  mime_type: string;
  width: number;
  height: number;
  size_bytes: number;
  url: string;
  thumb_url: string | null;
  exif_date?: string | null;
}

export interface AudioUploadResponse {
  id: string;
  mime_type: string;
  duration_sec: number;
  size_bytes: number;
  url: string;
}

export type CollectionKind =
  | 'movie'
  | 'series'
  | 'book'
  | 'album'
  | 'music'
  | 'place'
  | 'quote'
  | 'joke'
  | 'custom';

export type ItemStatus = 'planejado' | 'em_andamento' | 'concluido';

export interface CollectionStatusCounts {
  planejado: number;
  em_andamento: number;
  concluido: number;
  total: number;
}

export interface Collection {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: CollectionKind;
  icon_name: string;
  default_sort: string;
  metadata_schema: Record<string, unknown>;
  is_archived: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
  counts: CollectionStatusCounts | null;
}

export interface CollectionItem {
  id: string;
  collection_id: string;
  collection_name: string | null;
  collection_kind: CollectionKind | null;
  title: string;
  subtitle: string | null;
  status: ItemStatus;
  metadata: Record<string, unknown>;
  cover_upload_id: string | null;
  cover_url: string | null;
  cover_thumb_url: string | null;
  rating_a: number | null;
  rating_b: number | null;
  rating_avg: number | null;
  rating_diff: number | null;
  review_a: string | null;
  review_b: string | null;
  planned_for: string | null;
  consumed_at: string | null;
  is_favorite: boolean;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export type PostKind = 'diary' | 'note';
export type PostReactionKind = 'heart' | 'bookmark' | 'quote';

export interface PostReactionSummary {
  kind: PostReactionKind;
  count: number;
  reacted_by_me: boolean;
  user_ids: string[];
}

export interface PostComment {
  id: string;
  post_id: string;
  author_id: string;
  author_role: PartnerRole;
  author_display_name: string;
  author_accent_color: string;
  author_avatar_url: string | null;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface Post {
  id: string;
  author_id: string;
  author_role: PartnerRole;
  author_display_name: string;
  author_accent_color: string;
  author_avatar_url: string | null;
  kind: PostKind;
  body: string;
  photo_upload_id: string | null;
  photo_url: string | null;
  photo_thumb_url: string | null;
  audio_upload_id?: string | null;
  audio_url?: string | null;
  audio_duration_sec?: number | null;
  send_to_widget: boolean;
  is_favorite: boolean;
  taken_at: string | null;
  comments_count: number;
  reactions?: PostReactionSummary[];
  created_at: string;
  updated_at: string;
}

export interface PostDetail extends Post {
  comments: PostComment[];
}

export interface WidgetLatestResponse {
  slot: 'latest_any' | 'latest_partner_a' | 'latest_partner_b';
  updated_at: string | null;
  post: {
    id: string;
    kind: PostKind;
    body: string;
    author_role: PartnerRole;
    author_display_name: string;
    author_accent_color: string;
    author_avatar_url: string | null;
    photo_thumb_url: string | null;
    created_at: string;
  } | null;
}

export type CapsuleKind = 'message' | 'photo' | 'collection_snapshot';

export interface Capsule {
  id: string;
  author_id: string;
  author_role: PartnerRole;
  author_display_name: string;
  author_accent_color: string;
  title: string;
  teaser: string | null;
  kind: CapsuleKind;
  release_at: string;
  collection_id: string | null;
  is_unlocked: boolean;
  seconds_remaining: number;
  opened_at: string | null;
  payload_text: string | null;
  payload_json: Record<string, unknown> | unknown[] | null;
  photo_url: string | null;
  photo_thumb_url: string | null;
  audio_upload_id?: string | null;
  audio_url?: string | null;
  audio_duration_sec?: number | null;
  created_at: string;
  updated_at: string;
}

export type RetrospectivePeriod = 'weekly' | 'monthly' | 'semiannual' | 'annual' | 'custom';

export interface RetrospectiveItemSummary {
  id: string;
  collection_id: string;
  collection_name: string;
  collection_kind: CollectionKind;
  title: string;
  subtitle: string | null;
  rating_a: number | null;
  rating_b: number | null;
  rating_avg: number | null;
  rating_diff: number | null;
  consumed_at: string | null;
}

export interface RetrospectiveResponse {
  period: RetrospectivePeriod;
  range: { start: string; end: string };
  summary: {
    items_completed: number;
    posts_diary: number;
    notes_sent: number;
    photos_shared: number;
    capsules_created: number;
    capsules_opened: number;
    avg_rating_couple: number | null;
  };
  top_rated: RetrospectiveItemSummary[];
  biggest_divergences: RetrospectiveItemSummary[];
  by_collection: {
    collection_id: string;
    collection_name: string;
    kind: CollectionKind;
    completed_count: number;
    avg_rating: number | null;
    top_items: RetrospectiveItemSummary[];
  }[];
  photos: {
    id: string;
    upload_id: string;
    url: string;
    thumb_url: string;
    caption: string | null;
    taken_date: string;
    place_name: string | null;
  }[];
  milestones: {
    id: string;
    title: string;
    event_date: string;
    kind: string;
    description: string | null;
  }[];
  timeline: {
    week_start: string;
    week_end: string;
    posts_count: number;
    photos_count: number;
    items_count: number;
    milestones_count: number;
  }[];
}

export interface GameTypeInfo {
  game_type: string;
  display_name: string;
  description: string;
}

export interface GameMove {
  id: number;
  game_id: string;
  move_number: number;
  played_by: string;
  move: Record<string, unknown>;
  state_after: Record<string, unknown>;
  created_at: string;
}

export interface Game {
  id: string;
  game_type: string;
  mode: 'live' | 'async';
  status: 'active' | 'finished' | 'draw' | 'resigned' | 'aborted';
  players: Record<string, string>;
  state: Record<string, unknown>;
  history: unknown[];
  turn_user_id: string | null;
  winner_user_id: string | null;
  termination_reason: string | null;
  last_move_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GameDetail extends Game {
  moves: GameMove[];
}

export type MilestoneKind = 'past' | 'upcoming' | 'recurring_annual';

export interface Milestone {
  id: string;
  title: string;
  description: string | null;
  event_date: string;
  kind: MilestoneKind;
  days_count: number;
  counter_label: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type PlaceCategory = 'restaurante' | 'cafe' | 'parque' | 'viagem' | 'outro';
export type PlaceStatus = 'quero_ir' | 'fomos';

export interface Place {
  id: string;
  name: string;
  category: PlaceCategory;
  location_text: string | null;
  status: PlaceStatus;
  visit_date: string | null;
  photo_upload_id: string | null;
  photo_url: string | null;
  photo_thumb_url: string | null;
  rating_a: number | null;
  rating_b: number | null;
  rating_avg: number | null;
  notes_a: string | null;
  notes_b: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface OnThisDayPost extends Post {
  years_ago: number;
}

export interface ChecklistList {
  id: string;
  name: string;
  color: string;
  position: number;
  pending_count: number;
  total_count: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ChecklistItem {
  id: string;
  list_id?: string | null;
  text: string;
  is_done: boolean;
  created_by: string;
  done_by: string | null;
  created_at: string;
  done_at: string | null;
}

export type WishlistForRole = 'partner_a' | 'partner_b' | 'both';
export type WishlistStatus = 'aberto' | 'comprado' | 'entregue';

export interface WishlistItem {
  id: string;
  title: string;
  for_role: WishlistForRole;
  url: string | null;
  price_hint: string | null;
  notes: string | null;
  status: WishlistStatus;
  is_secret: boolean;
  created_by: string;
  author_display_name: string;
  author_role: string;
  created_at: string;
  updated_at: string;
}

export interface SoundtrackTrack {
  id: string;
  title: string;
  artist: string;
  link_url: string | null;
  memory_date: string | null;
  why_note: string | null;
  is_favorite: boolean;
  created_by: string;
  author_display_name: string;
  author_role: PartnerRole;
  created_at: string;
  updated_at: string;
}

export interface SoundtrackTrackCreatePayload {
  title: string;
  artist: string;
  link_url?: string | null;
  memory_date?: string | null;
  why_note?: string | null;
  is_favorite?: boolean;
}

export interface SoundtrackTrackUpdatePayload {
  title?: string;
  artist?: string;
  link_url?: string | null;
  memory_date?: string | null;
  why_note?: string | null;
  is_favorite?: boolean;
}

export type TagEntityType = 'post' | 'photo' | 'item';

export interface TagSummary {
  tag: string;
  count: number;
}

export interface EntityTagsResponse {
  entity_type: TagEntityType;
  entity_id: string;
  tags: string[];
}

export type SearchResultType = 'post' | 'photo' | 'item' | 'place' | 'milestone';

export interface SearchHit {
  id: string;
  type: SearchResultType;
  title: string;
  snippet: string | null;
  date: string | null;
}

export interface GlobalSearchResponse {
  query: string;
  tag?: string | null;
  total: number;
  results: {
    posts: SearchHit[];
    photos: SearchHit[];
    items: SearchHit[];
    places: SearchHit[];
    milestones: SearchHit[];
  };
}

export type PhotoKind = 'photo' | 'sketch';
export type PhotoKindFilter = 'photo' | 'sketch' | 'all';

export interface Photo {
  id: string;
  upload_id: string;
  url: string;
  thumb_url: string;
  caption: string | null;
  taken_date: string;
  kind: PhotoKind;
  place_id: string | null;
  place_name: string | null;
  post_id: string | null;
  is_favorite: boolean;
  created_by: string;
  author_display_name: string;
  created_at: string;
  updated_at: string;
}

export interface PhotoContextLink {
  id: string;
  type: 'post' | 'milestone' | 'place' | 'capsule';
  title: string;
  snippet: string | null;
  date: string | null;
}

export interface PhotoContextResponse {
  photo_id: string;
  taken_date: string;
  posts: PhotoContextLink[];
  milestones: PhotoContextLink[];
  places: PhotoContextLink[];
  capsules: PhotoContextLink[];
}

export type CalendarCategory = 'viagem' | 'jantar' | 'show' | 'encontro' | 'outro';
export type CalendarSource = 'event' | 'milestone' | 'capsule' | 'planner' | 'place';

export interface CalendarEvent {
  id: string;
  title: string;
  event_date: string;
  event_time: string | null;
  category: CalendarCategory;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface CalendarEntry {
  id: string;
  source: CalendarSource;
  source_id: string;
  title: string;
  event_date: string;
  event_time: string | null;
  category: string;
  notes: string | null;
  editable: boolean;
  is_locked?: boolean | null;
  created_by?: string | null;
}

export interface CalendarResponse {
  month: string;
  items: CalendarEntry[];
}

export interface TripSummary {
  id: string;
  title: string;
  destination: string | null;
  start_date: string;
  end_date: string;
  cover_upload_id: string | null;
  cover_url: string | null;
  cover_thumb_url: string | null;
  checklist_list_id: string | null;
  checklist_list_name: string | null;
  notes: string | null;
  photos_count: number;
  posts_count: number;
  places_count: number;
  checklist_pending_count: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface TripPhotoItem {
  id: string;
  upload_id: string;
  url: string;
  thumb_url: string;
  caption: string | null;
  taken_date: string;
  kind: PhotoKind;
  place_id: string | null;
  place_name: string | null;
  post_id: string | null;
  is_favorite: boolean;
  created_by: string;
  author_display_name: string;
  created_at: string;
  updated_at: string;
}

export interface TripPostItem {
  id: string;
  author_id: string;
  author_role: PartnerRole;
  author_display_name: string;
  author_accent_color: string;
  kind: PostKind;
  body: string;
  photo_upload_id: string | null;
  photo_url: string | null;
  photo_thumb_url: string | null;
  taken_at: string | null;
  created_at: string;
}

export interface TripPlaceItem {
  id: string;
  name: string;
  category: string;
  location_text: string | null;
  status: string;
  visit_date: string | null;
  photo_upload_id: string | null;
  photo_url: string | null;
  photo_thumb_url: string | null;
  rating_a: number | null;
  rating_b: number | null;
  rating_avg: number | null;
  notes_a: string | null;
  notes_b: string | null;
}

export interface TripChecklistItem {
  id: string;
  list_id: string | null;
  text: string;
  is_done: boolean;
  created_by: string;
  done_by: string | null;
  created_at: string;
  done_at: string | null;
}

export interface TripDetail extends TripSummary {
  photos: TripPhotoItem[];
  posts: TripPostItem[];
  places: TripPlaceItem[];
  checklist_items: TripChecklistItem[];
}

export interface TripCreatePayload {
  title: string;
  destination?: string | null;
  start_date: string;
  end_date: string;
  cover_upload_id?: string | null;
  checklist_list_id?: string | null;
  create_checklist?: boolean;
  notes?: string | null;
}

export interface TripUpdatePayload {
  title?: string;
  destination?: string | null;
  start_date?: string;
  end_date?: string;
  cover_upload_id?: string | null;
  checklist_list_id?: string | null;
  notes?: string | null;
}

export type GoalCategory =
  | 'casa'
  | 'viagem'
  | 'financas'
  | 'saude'
  | 'carreira'
  | 'casal'
  | 'outro';

export type GoalHorizon = 'curto_prazo' | 'medio_prazo' | 'longo_prazo' | 'sonho';
export type GoalStatus = 'planejada' | 'em_andamento' | 'concluida' | 'pausada';

export interface GoalStep {
  id: string;
  goal_id: string;
  title: string;
  is_done: boolean;
  position: number;
  done_by: string | null;
  done_at: string | null;
  created_at: string;
}

export interface Goal {
  id: string;
  title: string;
  description: string | null;
  category: GoalCategory;
  horizon: GoalHorizon;
  status: GoalStatus;
  target_date: string | null;
  progress: number;
  steps: GoalStep[];
  created_by: string;
  author_display_name: string;
  created_at: string;
  updated_at: string;
}
