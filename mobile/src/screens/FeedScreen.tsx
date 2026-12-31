import * as ImagePicker from 'expo-image-picker';
import {
  Bookmark,
  Calendar,
  ChevronRight,
  Feather,
  Gamepad2,
  Heart,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Mic,
  PenTool,
  Pencil,
  Pin,
  Quote,
  Send,
  Star,
  Trash2,
  Unlock,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { api, ApiError } from '../api/client';
import {
  Capsule,
  Milestone,
  OnThisDayPost,
  Post,
  PostComment,
  PostKind,
  PostReactionKind,
  PostReactionSummary,
  UserPublic,
  WidgetLatestResponse,
} from '../api/types';
import { realtime } from '../api/ws';
import { AudioPlayer, AudioRecorder, RecordedAudio } from '../components/AudioNoteControls';
import { AuthImage } from '../components/AuthImage';
import { TagSelector } from '../components/TagSelector';

type FeedFilter = PostKind | 'all' | 'favorites';

const REACTION_OPTIONS: { kind: PostReactionKind; label: string }[] = [
  { kind: 'heart', label: 'Curtir registro' },
  { kind: 'bookmark', label: 'Guardar memória' },
  { kind: 'quote', label: 'Marcar citação' },
];

function applyOptimisticReaction(
  current: PostReactionSummary[],
  kind: PostReactionKind,
  userId: string,
): PostReactionSummary[] {
  const existing = current.find((r) => r.kind === kind);
  if (existing && existing.reacted_by_me) {
    const nextUsers = existing.user_ids.filter((id) => id !== userId);
    if (nextUsers.length === 0) {
      return current.filter((r) => r.kind !== kind);
    }
    return current.map((r) =>
      r.kind === kind
        ? { ...r, count: Math.max(0, r.count - 1), reacted_by_me: false, user_ids: nextUsers }
        : r,
    );
  }
  if (existing) {
    return current.map((r) =>
      r.kind === kind
        ? {
            ...r,
            count: r.count + 1,
            reacted_by_me: true,
            user_ids: existing.user_ids.includes(userId)
              ? existing.user_ids
              : [...existing.user_ids, userId],
          }
        : r,
    );
  }
  return [...current, { kind, count: 1, reacted_by_me: true, user_ids: [userId] }];
}

import {
  AvatarBadge,
  EditorialButton,
  EditorialCard,
  EditorialInput,
  EmptyState,
  ErrorBanner,
  HairlineDivider,
  OfflineBanner,
  StatusBanner,
  TagBadge,
} from '../components/EditorialPrimitives';
import { encodeSketchToPngDataUri, SketchPad, SketchStroke } from '../components/SketchPad';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { getCached, isNetworkFailure, setCached } from '../utils/cache';
import { formatDateTime } from '../utils/format';
import { refreshAndroidWidgets } from '../widgets/registerWidgets';

export function FeedScreen({
  currentUser,
  onNavigate,
}: {
  currentUser: UserPublic;
  onNavigate?: (target: 'games' | 'milestones' | 'capsules') => void;
}) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const isDesktop = width > 768;
  const [posts, setPosts] = useState<Post[]>([]);
  const [tagsByPost, setTagsByPost] = useState<Record<string, string[]>>({});
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [widgetLatest, setWidgetLatest] = useState<WidgetLatestResponse | null>(null);
  const [onThisDay, setOnThisDay] = useState<OnThisDayPost[]>([]);
  const [activeGamesCount, setActiveGamesCount] = useState(0);
  const [nextMilestone, setNextMilestone] = useState<Milestone | null>(null);
  const [highlightCapsule, setHighlightCapsule] = useState<Capsule | null>(null);
  const [filterKind, setFilterKind] = useState<FeedFilter>('all');
  const [kind, setKind] = useState<PostKind>('note');
  const [body, setBody] = useState('');
  const [sendToWidget, setSendToWidget] = useState(false);
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [showSketch, setShowSketch] = useState(false);
  const [sketchStrokes, setSketchStrokes] = useState<SketchStroke[]>([]);
  const [sketchSize, setSketchSize] = useState({ width: 320, height: 220 });
  const [showAudio, setShowAudio] = useState(false);
  const [recordedAudio, setRecordedAudio] = useState<RecordedAudio | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editPostDraft, setEditPostDraft] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = setTimeout(() => {
      setStatusMessage(null);
      statusTimerRef.current = null;
    }, 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostComment[]>>({});
  const [commentDraft, setCommentDraft] = useState('');

  const loadData = useCallback(async () => {
    try {
      const feedPromise =
        filterKind === 'favorites'
          ? api.listPosts({ favorite: true, limit: 40 })
          : api.listPosts(
              filterKind === 'all' ? { limit: 40 } : { kind: filterKind, limit: 40 },
            );

      const [feedRes, widgetRes] = await Promise.all([
        feedPromise,
        api.getWidgetLatest('latest_any'),
      ]);
      setPosts(feedRes.items);
      setWidgetLatest(widgetRes);
      setOfflineMode(false);
      setError(null);
      await setCached(`feed_${filterKind}`, {
        posts: feedRes.items.slice(0, 20),
        widgetLatest: widgetRes,
      });

      const postIds = feedRes.items.map((p) => p.id);
      const [gamesRes, milestonesRes, capsulesRes, onThisDayRes, tagsBatchRes, allTagsRes] =
        await Promise.allSettled([
          api.listGames({ status: 'active', limit: 20 }),
          api.listMilestones(),
          api.listCapsules(),
          api.getOnThisDay(),
          postIds.length > 0
            ? api.getTagsByEntities('post', postIds)
            : Promise.resolve({} as Record<string, string[]>),
          api.listTags(),
        ]);

      if (tagsBatchRes.status === 'fulfilled') {
        setTagsByPost(tagsBatchRes.value);
      }
      if (allTagsRes.status === 'fulfilled') {
        setAvailableTags(allTagsRes.value.map((t) => t.tag));
      }

      if (onThisDayRes.status === 'fulfilled') {
        setOnThisDay(onThisDayRes.value);
      }

      if (gamesRes.status === 'fulfilled') {
        setActiveGamesCount(gamesRes.value.items.length);
      }

      if (milestonesRes.status === 'fulfilled') {
        const upcoming = milestonesRes.value
          .filter((m) => (m.kind === 'upcoming' || m.kind === 'recurring_annual') && m.days_count >= 0)
          .sort((a, b) => a.days_count - b.days_count);
        setNextMilestone(upcoming[0] ?? null);
      }

      if (capsulesRes.status === 'fulfilled') {
        const capsules = capsulesRes.value;
        const unopenedUnlocked = capsules.find((c) => c.is_unlocked && !c.opened_at);
        if (unopenedUnlocked) {
          setHighlightCapsule(unopenedUnlocked);
        } else {
          const nextLocked = capsules
            .filter((c) => !c.is_unlocked && c.seconds_remaining > 0)
            .sort((a, b) => a.seconds_remaining - b.seconds_remaining)[0];
          setHighlightCapsule(nextLocked ?? null);
        }
      }
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<{
          posts: Post[];
          widgetLatest: WidgetLatestResponse | null;
        }>(`feed_${filterKind}`);
        if (cached) {
          setPosts(cached.posts);
          setWidgetLatest(cached.widgetLatest);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar o diário.');
    }
  }, [filterKind]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (
        ev.event === 'post.created' ||
        ev.event === 'post.updated' ||
        ev.event === 'widget.updated' ||
        ev.event === 'game.moved' ||
        ev.event === 'game.finished' ||
        ev.event === 'capsule.created' ||
        ev.event === 'capsule.unlocked'
      ) {
        if (ev.event === 'widget.updated') {
          void refreshAndroidWidgets();
        }
        void loadData();
      }
    });
  }, [loadData]);

  const handlePickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (!res.canceled && res.assets[0]) {
      setPickedUri(res.assets[0].uri);
      setKind('diary');
    }
  };

  const handlePublish = async () => {
    const hasSketch = showSketch && sketchStrokes.length > 0;
    const hasAudio = Boolean(recordedAudio);
    if (!body.trim() && !hasSketch && !hasAudio) {
      setError('Escreva um texto, desenhe um rabisco ou grave uma nota de voz.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      let photoUploadId: string | null = null;
      if (hasSketch) {
        const pngDataUri = encodeSketchToPngDataUri(
          sketchStrokes,
          sketchSize.width,
          sketchSize.height,
        );
        const up = await api.uploadImageBase64(pngDataUri, 'post');
        photoUploadId = up.id;
      } else if (pickedUri) {
        const up = await api.uploadImage(pickedUri, 'post');
        photoUploadId = up.id;
      }
      let audioUploadId: string | null = null;
      if (recordedAudio) {
        const audioUp = await api.uploadAudio(
          recordedAudio.uri,
          recordedAudio.mimeType,
          recordedAudio.durationSec,
          { base64: recordedAudio.base64 },
        );
        audioUploadId = audioUp.id;
      }
      await api.createPost({
        kind,
        body: body.trim() || (hasSketch ? 'Rabisco' : 'Nota de voz'),
        photo_upload_id: photoUploadId,
        audio_upload_id: audioUploadId,
        send_to_widget: sendToWidget,
      });
      setBody('');
      setPickedUri(null);
      setShowSketch(false);
      setSketchStrokes([]);
      setShowAudio(false);
      setRecordedAudio(null);
      setSendToWidget(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao publicar registro.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePostEdit = async (postId: string) => {
    if (!editPostDraft.trim()) return;
    setError(null);
    try {
      await api.updatePost(postId, { body: editPostDraft.trim() });
      setEditingPostId(null);
      setEditPostDraft('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao editar registro.');
    }
  };

  const handleToggleComments = async (postId: string) => {
    if (expandedPostId === postId) {
      setExpandedPostId(null);
      return;
    }
    setExpandedPostId(postId);
    try {
      const detail = await api.getPostDetail(postId);
      setCommentsByPost((prev) => ({ ...prev, [postId]: detail.comments }));
    } catch {
      // noop
    }
  };

  const handleAddComment = async (postId: string) => {
    if (!commentDraft.trim()) return;
    try {
      const added = await api.addComment(postId, commentDraft.trim());
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: [...(prev[postId] ?? []), added],
      }));
      setCommentDraft('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao comentar.');
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await api.deletePost(postId);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover.');
    }
  };

  const handleToggleFavorite = async (post: Post) => {
    const isFav = Boolean(post.is_favorite);
    const nextFav = !isFav;
    setError(null);
    setPosts((prev) =>
      prev.map((p) => (p.id === post.id ? { ...p, is_favorite: nextFav } : p)),
    );
    try {
      const updated = await api.updatePost(post.id, {
        is_favorite: nextFav,
      });
      setPosts((prev) => {
        const mapped = prev.map((p) => (p.id === post.id ? { ...p, ...updated } : p));
        if (filterKind === 'favorites' && !updated.is_favorite) {
          return mapped.filter((p) => p.id !== post.id);
        }
        return mapped;
      });
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, is_favorite: isFav } : p)),
      );
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar favorito.');
    }
  };

  const handleToggleReaction = async (
    post: Post,
    reactionKind: PostReactionKind,
  ) => {
    const previousReactions = post.reactions ?? [];
    const optimisticReactions = applyOptimisticReaction(
      previousReactions,
      reactionKind,
      currentUser.id,
    );
    setError(null);
    setPosts((prev) =>
      prev.map((p) => (p.id === post.id ? { ...p, reactions: optimisticReactions } : p)),
    );
    try {
      const updated = await api.togglePostReaction(post.id, reactionKind);
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, reactions: updated } : p)),
      );
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, reactions: previousReactions } : p)),
      );
      setError(err instanceof ApiError ? err.message : 'Erro ao registrar reação.');
    }
  };

  const handlePinToWidget = async (post: Post) => {
    setError(null);
    try {
      if (widgetLatest?.post?.id === post.id) {
        const widgetRes = await api.unpinWidget();
        setWidgetLatest(widgetRes);
        setPosts((prev) =>
          prev.map((p) => (p.id === post.id ? { ...p, send_to_widget: false } : p)),
        );
        void refreshAndroidWidgets();
        showStatus('Removido do widget da tela inicial.');
        return;
      }
      const widgetRes = await api.pinPostToWidget(post.id);
      setWidgetLatest(widgetRes);
      void refreshAndroidWidgets();
      showStatus('Enviado para o widget da tela inicial.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar o widget.');
    }
  };

  const handleUnpinCurrentWidget = async () => {
    if (!widgetLatest?.post) return;
    const pinnedId = widgetLatest.post.id;
    setError(null);
    try {
      const widgetRes = await api.unpinWidget();
      setWidgetLatest(widgetRes);
      setPosts((prev) =>
        prev.map((p) => (p.id === pinnedId ? { ...p, send_to_widget: false } : p)),
      );
      void refreshAndroidWidgets();
      showStatus('Removido do widget da tela inicial.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover do widget.');
    }
  };

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void handleRefresh()}
          tintColor={colors.accent}
          colors={[colors.accent]}
        />
      }
    >
      {isDesktop ? (
        <Text
          style={[TYPOGRAPHY.display, { color: colors.textPrimary, marginBottom: SPACING.lg }]}
        >
          Diário
        </Text>
      ) : null}

      <OfflineBanner visible={offlineMode} />
      <StatusBanner message={statusMessage} />
      <ErrorBanner message={error} />

      {onThisDay.length > 0 ? (
        <EditorialCard style={{ marginBottom: SPACING.lg }}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent }]}>
            NESTE DIA · HÁ {onThisDay[0].years_ago}{' '}
            {onThisDay[0].years_ago === 1 ? 'ANO' : 'ANOS'}
          </Text>
          {onThisDay[0].photo_url ? (
            <AuthImage
              path={onThisDay[0].photo_url}
              resizeMode="contain"
              style={[
                styles.postPhoto,
                { borderColor: colors.border, backgroundColor: colors.surface },
              ]}
            />
          ) : null}
          {onThisDay[0].audio_url ? (
            <View style={{ marginTop: SPACING.md }}>
              <AudioPlayer
                path={onThisDay[0].audio_url}
                durationSec={onThisDay[0].audio_duration_sec}
              />
            </View>
          ) : null}
          {!(onThisDay[0].audio_url && onThisDay[0].body.trim() === 'Nota de voz') ? (
            <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary, marginTop: 6 }]}>
              {onThisDay[0].body}
            </Text>
          ) : null}
        </EditorialCard>
      ) : null}

      {activeGamesCount > 0 || nextMilestone || highlightCapsule ? (
        <View
          style={[
            styles.stripBox,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {activeGamesCount > 0 ? (
            <Pressable
              onPress={() => onNavigate?.('games')}
              style={styles.stripRow}
            >
              <View style={[styles.row, { gap: SPACING.sm, flex: 1 }]}>
                <Gamepad2 size={15} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
                <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary }]} numberOfLines={1}>
                  {activeGamesCount === 1
                    ? '1 partida em andamento'
                    : `${activeGamesCount} partidas em andamento`}
                </Text>
              </View>
              <ChevronRight size={15} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          ) : null}

          {nextMilestone ? (
            <Pressable
              onPress={() => onNavigate?.('milestones')}
              style={[
                styles.stripRow,
                activeGamesCount > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null,
              ]}
            >
              <View style={[styles.row, { gap: SPACING.sm, flex: 1 }]}>
                <Calendar size={15} color={colors.partnerA} strokeWidth={ICON_STROKE_WIDTH} />
                <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary }]} numberOfLines={1}>
                  {nextMilestone.counter_label}: {nextMilestone.title}
                </Text>
              </View>
              <ChevronRight size={15} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          ) : null}

          {highlightCapsule ? (
            <Pressable
              onPress={() => onNavigate?.('capsules')}
              style={[
                styles.stripRow,
                activeGamesCount > 0 || nextMilestone
                  ? { borderTopWidth: 1, borderTopColor: colors.border }
                  : null,
              ]}
            >
              <View style={[styles.row, { gap: SPACING.sm, flex: 1 }]}>
                {highlightCapsule.is_unlocked ? (
                  <Unlock size={15} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
                ) : (
                  <Lock size={15} color={colors.partnerB} strokeWidth={ICON_STROKE_WIDTH} />
                )}
                <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary }]} numberOfLines={1}>
                  {highlightCapsule.is_unlocked
                    ? `Cápsula liberada: ${highlightCapsule.title}`
                    : `Cápsula "${highlightCapsule.title}" em ${Math.max(
                        1,
                        Math.ceil(highlightCapsule.seconds_remaining / 86400),
                      )}d`}
                </Text>
              </View>
              <ChevronRight size={15} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {widgetLatest?.post ? (
        <EditorialCard style={{ marginBottom: SPACING.lg }}>
          <View style={styles.rowBetween}>
            <TagBadge label="Em destaque no widget" tone="accent" />
            <View style={[styles.row, { gap: SPACING.sm }]}>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                {formatDateTime(widgetLatest.updated_at)}
              </Text>
              <Pressable
                onPress={() => void handleUnpinCurrentWidget()}
                hitSlop={8}
                accessibilityLabel="Retirar do widget"
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent }]}>RETIRAR</Text>
              </Pressable>
            </View>
          </View>
          <View
            style={[
              styles.noteBar,
              {
                borderLeftColor:
                  widgetLatest.post.author_role === 'partner_a'
                    ? colors.partnerA
                    : colors.partnerB,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
              {widgetLatest.post.author_display_name.toUpperCase()}
            </Text>
            <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary, marginTop: 4 }]}>
              {widgetLatest.post.body}
            </Text>
          </View>
        </EditorialCard>
      ) : null}

      <EditorialCard style={{ marginBottom: SPACING.xl }}>
        <View style={[styles.row, { marginBottom: SPACING.md, gap: SPACING.sm }]}>
          <EditorialButton
            label="Recado"
            variant={kind === 'note' ? 'primary' : 'secondary'}
            onPress={() => setKind('note')}
          />
          <EditorialButton
            label="Diário"
            variant={kind === 'diary' ? 'primary' : 'secondary'}
            onPress={() => setKind('diary')}
          />
          <EditorialButton
            label={pickedUri ? 'Foto anexada' : 'Foto'}
            variant="secondary"
            icon={<ImageIcon size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={() => {
              setShowSketch(false);
              void handlePickPhoto();
            }}
          />
          <EditorialButton
            label="Rabisco"
            variant={showSketch ? 'primary' : 'secondary'}
            icon={
              <PenTool
                size={15}
                color={showSketch ? colors.onAccent : colors.textPrimary}
                strokeWidth={ICON_STROKE_WIDTH}
              />
            }
            onPress={() => {
              setShowSketch((v) => !v);
              setPickedUri(null);
            }}
          />
          <EditorialButton
            label={recordedAudio ? 'Áudio anexado' : 'Áudio'}
            variant={showAudio ? 'primary' : 'secondary'}
            icon={
              <Mic
                size={15}
                color={showAudio ? colors.onAccent : colors.textPrimary}
                strokeWidth={ICON_STROKE_WIDTH}
              />
            }
            onPress={() => setShowAudio((v) => !v)}
          />
        </View>

        {showSketch ? (
          <SketchPad
            strokes={sketchStrokes}
            onChangeStrokes={setSketchStrokes}
            onSizeChange={(w, h) => setSketchSize({ width: w, height: h })}
          />
        ) : null}

        {showAudio ? (
          <View style={{ marginBottom: SPACING.md }}>
            <AudioRecorder
              onRecorded={(audio) => setRecordedAudio(audio)}
              onClear={() => setRecordedAudio(null)}
              disabled={submitting}
            />
          </View>
        ) : null}

        <EditorialInput
          value={body}
          onChangeText={setBody}
          multiline
          numberOfLines={3}
          placeholder="Escreva algo..."
          style={{ minHeight: 80, textAlignVertical: 'top', backgroundColor: colors.bg }}
        />

        <Pressable
          onPress={() => setSendToWidget((v) => !v)}
          style={styles.toggleRow}
        >
          <View
            style={[
              styles.checkbox,
              {
                borderColor: sendToWidget ? colors.accent : colors.borderStrong,
                backgroundColor: sendToWidget ? colors.accent : 'transparent',
              },
            ]}
          />
          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
            Mostrar no widget
          </Text>
        </Pressable>

        <EditorialButton
          label={submitting ? 'Publicando...' : 'Publicar'}
          onPress={handlePublish}
          disabled={submitting}
          icon={<Send size={16} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />}
        />
      </EditorialCard>

      <View style={[styles.row, { marginBottom: SPACING.md, gap: SPACING.sm }]}>
        {(['all', 'diary', 'note', 'favorites'] as const).map((item) => {
          const isActive = filterKind === item;
          const isFavTab = item === 'favorites';
          return (
            <Pressable
              key={item}
              onPress={() => setFilterKind(item)}
              style={[
                styles.filterTab,
                {
                  borderColor: isActive
                    ? isFavTab
                      ? colors.accent
                      : colors.borderStrong
                    : colors.border,
                  backgroundColor: isActive
                    ? isFavTab
                      ? colors.accentSoft
                      : colors.surface
                    : 'transparent',
                },
              ]}
            >
              {isFavTab ? (
                <Star
                  size={12}
                  color={isActive ? colors.accent : colors.textSecondary}
                  fill={isActive ? colors.accent : 'transparent'}
                  strokeWidth={ICON_STROKE_WIDTH}
                />
              ) : null}
              <Text
                style={[
                  TYPOGRAPHY.label,
                  { color: isActive ? colors.textPrimary : colors.textSecondary },
                ]}
              >
                {item === 'all'
                  ? 'TODOS'
                  : item === 'diary'
                    ? 'DIÁRIO'
                    : item === 'note'
                      ? 'RECADOS'
                      : 'FAVORITOS'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {posts.length === 0 ? (
        <EmptyState
          icon={<Feather size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title={
            filterKind === 'favorites'
              ? 'Nenhum registro favoritado ainda.'
              : 'O caderno ainda está em branco.'
          }
        />
      ) : (
        posts.map((post) => {
          const partnerColor =
            post.author_role === 'partner_a' ? colors.partnerA : colors.partnerB;
          const isExpanded = expandedPostId === post.id;
          const comments = commentsByPost[post.id] ?? [];
          const isFav = Boolean(post.is_favorite);

          return (
            <EditorialCard key={post.id} style={{ marginBottom: SPACING.md }}>
              <View style={styles.rowBetween}>
                <View style={[styles.row, { gap: SPACING.sm }]}>
                  <AvatarBadge
                    name={post.author_display_name}
                    avatarUrl={post.author_avatar_url}
                    accentColor={partnerColor}
                    size={26}
                  />
                  <Text style={[TYPOGRAPHY.label, { color: colors.textPrimary }]}>
                    {post.author_display_name.toUpperCase()}
                  </Text>
                  <TagBadge label={post.kind === 'note' ? 'Recado' : 'Diário'} />
                  {post.send_to_widget ? <TagBadge label="No widget" tone="accent" /> : null}
                </View>
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                  {formatDateTime(post.taken_at ?? post.created_at)}
                </Text>
              </View>

              {post.photo_url ? (
                <AuthImage
                  path={post.photo_url}
                  resizeMode="contain"
                  style={[
                    styles.postPhoto,
                    { borderColor: colors.border, backgroundColor: colors.surface },
                  ]}
                />
              ) : null}

              {post.audio_url ? (
                <View style={{ marginTop: SPACING.md }}>
                  <AudioPlayer path={post.audio_url} durationSec={post.audio_duration_sec} />
                </View>
              ) : null}

              {editingPostId === post.id ? (
                <View style={{ marginTop: SPACING.md }}>
                  <EditorialInput
                    value={editPostDraft}
                    onChangeText={setEditPostDraft}
                    multiline
                    placeholder=""
                    style={{ minHeight: 72, textAlignVertical: 'top' }}
                  />
                  <View style={[styles.row, { gap: SPACING.sm }]}>
                    <EditorialButton
                      label="Salvar"
                      onPress={() => void handleSavePostEdit(post.id)}
                    />
                    <EditorialButton
                      label="Cancelar"
                      variant="secondary"
                      onPress={() => setEditingPostId(null)}
                    />
                  </View>
                </View>
              ) : (post.photo_url && post.body.trim() === 'Rabisco') ||
                (post.audio_url && post.body.trim() === 'Nota de voz') ? null : (
                <View
                  style={
                    post.kind === 'note'
                      ? [styles.noteBar, { borderLeftColor: partnerColor }]
                      : { marginTop: SPACING.md }
                  }
                >
                  <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary }]}>
                    {post.body}
                  </Text>
                </View>
              )}

              <HairlineDivider style={{ marginVertical: SPACING.md }} />

              <View style={{ marginBottom: SPACING.sm }}>
                <TagSelector
                  entityType="post"
                  entityId={post.id}
                  initialTags={tagsByPost[post.id] ?? []}
                  availableTags={availableTags}
                  onChange={(nextTags) => {
                    setTagsByPost((prev) => ({ ...prev, [post.id]: nextTags }));
                    setAvailableTags((prev) => {
                      const merged = new Set([...prev, ...nextTags]);
                      return Array.from(merged);
                    });
                  }}
                />
              </View>

              <View style={styles.footerRow}>
                <View style={[styles.row, { gap: SPACING.md }]}>
                  <Pressable
                    onPress={() => void handleToggleComments(post.id)}
                    style={[styles.row, { gap: 6 }]}
                  >
                    <MessageSquare
                      size={16}
                      color={colors.textSecondary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                      {post.comments_count} COMENTÁRIO{post.comments_count === 1 ? '' : 'S'}
                    </Text>
                  </Pressable>

                  <View style={[styles.row, { gap: SPACING.sm }]}>
                    {REACTION_OPTIONS.map(({ kind: reactionKind, label }) => {
                      const summary = (post.reactions ?? []).find(
                        (r) => r.kind === reactionKind,
                      );
                      const count = summary?.count ?? 0;
                      const active = Boolean(summary?.reacted_by_me);
                      const iconColor = active ? colors.accent : colors.textMuted;
                      const iconFill = active ? colors.accent : 'transparent';

                      return (
                        <Pressable
                          key={reactionKind}
                          onPress={() => void handleToggleReaction(post, reactionKind)}
                          hitSlop={6}
                          accessibilityLabel={label}
                          style={[
                            styles.reactionButton,
                            {
                              borderColor: active ? colors.accent : colors.border,
                              backgroundColor: active ? colors.accentSoft : 'transparent',
                            },
                          ]}
                        >
                          {reactionKind === 'heart' ? (
                            <Heart
                              size={14}
                              color={iconColor}
                              fill={iconFill}
                              strokeWidth={ICON_STROKE_WIDTH}
                            />
                          ) : reactionKind === 'bookmark' ? (
                            <Bookmark
                              size={14}
                              color={iconColor}
                              fill={iconFill}
                              strokeWidth={ICON_STROKE_WIDTH}
                            />
                          ) : (
                            <Quote
                              size={14}
                              color={iconColor}
                              fill={iconFill}
                              strokeWidth={ICON_STROKE_WIDTH}
                            />
                          )}
                          {count > 0 ? (
                            <Text
                              style={[
                                TYPOGRAPHY.monoSmall,
                                { color: active ? colors.accent : colors.textSecondary },
                              ]}
                            >
                              {count}
                            </Text>
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={[styles.row, { gap: SPACING.md }]}>
                  <Pressable
                    onPress={() => void handlePinToWidget(post)}
                    hitSlop={8}
                    accessibilityLabel={
                      widgetLatest?.post?.id === post.id
                        ? 'Retirar do widget'
                        : 'Lembrar no widget'
                    }
                    style={[styles.row, { gap: 4 }]}
                  >
                    <Pin
                      size={15}
                      color={
                        widgetLatest?.post?.id === post.id
                          ? colors.accent
                          : colors.textMuted
                      }
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                    <Text
                      style={[
                        TYPOGRAPHY.monoSmall,
                        {
                          color:
                            widgetLatest?.post?.id === post.id
                              ? colors.accent
                              : colors.textMuted,
                        },
                      ]}
                    >
                      {widgetLatest?.post?.id === post.id
                        ? 'Retirar do widget'
                        : 'Lembrar no widget'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleToggleFavorite(post)}
                    hitSlop={8}
                    accessibilityLabel={
                      isFav ? 'Remover dos favoritos' : 'Favoritar registro'
                    }
                  >
                    <Star
                      size={16}
                      color={isFav ? colors.accent : colors.textMuted}
                      fill={isFav ? colors.accent : 'transparent'}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                  </Pressable>
                  {post.author_id === currentUser.id ? (
                    <>
                      <Pressable
                        onPress={() => {
                          setEditingPostId(post.id);
                          setEditPostDraft(post.body);
                        }}
                      >
                        <Pencil
                          size={16}
                          color={colors.textSecondary}
                          strokeWidth={ICON_STROKE_WIDTH}
                        />
                      </Pressable>
                      <Pressable onPress={() => void handleDeletePost(post.id)}>
                        <Trash2 size={16} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                      </Pressable>
                    </>
                  ) : null}
                </View>
              </View>

              {isExpanded ? (
                <View style={{ marginTop: SPACING.md }}>
                  {comments.map((c) => (
                    <View
                      key={c.id}
                      style={[styles.commentItem, { borderTopColor: colors.border }]}
                    >
                      <View style={[styles.row, { gap: 6 }]}>
                        <AvatarBadge
                          name={c.author_display_name}
                          avatarUrl={c.author_avatar_url}
                          accentColor={
                            c.author_role === 'partner_a' ? colors.partnerA : colors.partnerB
                          }
                          size={20}
                        />
                        <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
                          {c.author_display_name} · {formatDateTime(c.created_at)}
                        </Text>
                      </View>
                      <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary, marginTop: 4 }]}>
                        {c.body}
                      </Text>
                    </View>
                  ))}
                  <View style={[styles.row, { gap: SPACING.sm, marginTop: SPACING.sm }]}>
                    <TextInput
                      value={commentDraft}
                      onChangeText={setCommentDraft}
                      placeholder="Escrever comentário..."
                      placeholderTextColor={colors.textMuted}
                      style={[
                        TYPOGRAPHY.bodyUi,
                        styles.commentInput,
                        {
                          backgroundColor: colors.surfaceMuted,
                          borderColor: colors.border,
                          color: colors.textPrimary,
                        },
                      ]}
                    />
                    <EditorialButton
                      label="Enviar"
                      variant="secondary"
                      onPress={() => void handleAddComment(post.id)}
                    />
                  </View>
                </View>
              ) : null}
            </EditorialCard>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH + SPACING.screen * 2,
    alignSelf: 'center',
    paddingHorizontal: SPACING.screen,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.xxxl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  reactionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minHeight: 28,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  noteBar: {
    borderLeftWidth: 3,
    paddingLeft: SPACING.md,
    marginTop: SPACING.md,
  },
  postPhoto: {
    width: '100%',
    aspectRatio: 480 / 264,
    borderWidth: 1,
    borderRadius: RADII.image,
    marginTop: SPACING.md,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  checkbox: {
    width: 14,
    height: 14,
    borderWidth: 1,
    borderRadius: 2,
  },
  filterTab: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
  },
  commentItem: {
    borderTopWidth: 1,
    paddingVertical: SPACING.sm,
  },
  commentInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 8,
  },
  stripBox: {
    borderWidth: 1,
    borderRadius: RADII.card,
    marginBottom: SPACING.lg,
    overflow: 'hidden',
  },
  stripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    gap: SPACING.sm,
  },
});
