import * as ImagePicker from 'expo-image-picker';
import { Feather, Image as ImageIcon, MessageSquare, Send, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { Post, PostComment, PostKind, UserPublic, WidgetLatestResponse } from '../api/types';
import { realtime } from '../api/ws';
import { AuthImage } from '../components/AuthImage';
import {
  AvatarBadge,
  EditorialButton,
  EditorialCard,
  EditorialInput,
  EmptyState,
  ErrorBanner,
  HairlineDivider,
  TagBadge,
} from '../components/EditorialPrimitives';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { formatDateTime } from '../utils/format';

export function FeedScreen({ currentUser }: { currentUser: UserPublic }) {
  const { colors } = useTheme();
  const [posts, setPosts] = useState<Post[]>([]);
  const [widgetLatest, setWidgetLatest] = useState<WidgetLatestResponse | null>(null);
  const [filterKind, setFilterKind] = useState<PostKind | 'all'>('all');
  const [kind, setKind] = useState<PostKind>('note');
  const [body, setBody] = useState('');
  const [sendToWidget, setSendToWidget] = useState(false);
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostComment[]>>({});
  const [commentDraft, setCommentDraft] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [feedRes, widgetRes] = await Promise.all([
        api.listPosts(filterKind === 'all' ? { limit: 40 } : { kind: filterKind, limit: 40 }),
        api.getWidgetLatest('latest_any'),
      ]);
      setPosts(feedRes.items);
      setWidgetLatest(widgetRes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar o diário.');
    }
  }, [filterKind]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (ev.event === 'post.created' || ev.event === 'widget.updated') {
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
    if (!body.trim()) {
      setError('Escreva um texto ou recado antes de publicar.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      let photoUploadId: string | null = null;
      if (pickedUri) {
        const up = await api.uploadImage(pickedUri, 'post');
        photoUploadId = up.id;
      }
      await api.createPost({
        kind,
        body: body.trim(),
        photo_upload_id: photoUploadId,
        send_to_widget: sendToWidget,
      });
      setBody('');
      setPickedUri(null);
      setSendToWidget(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao publicar registro.');
    } finally {
      setSubmitting(false);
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

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Diário e Recados</Text>
      <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginBottom: SPACING.lg }]}>
        Registros fotográficos do dia a dia e bilhetes rápidos para a tela inicial.
      </Text>

      <ErrorBanner message={error} />

      {widgetLatest?.post ? (
        <EditorialCard style={{ marginBottom: SPACING.lg }}>
          <View style={styles.rowBetween}>
            <TagBadge label="Em destaque no widget" tone="accent" />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
              {formatDateTime(widgetLatest.updated_at)}
            </Text>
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
            onPress={handlePickPhoto}
          />
        </View>

        <EditorialInput
          label={kind === 'note' ? 'Bilhete curto' : 'Entrada de diário'}
          value={body}
          onChangeText={setBody}
          multiline
          numberOfLines={3}
          placeholder="Escreva uma memória ou deixe um recado..."
          style={{ minHeight: 84, textAlignVertical: 'top' }}
        />

        <Pressable
          onPress={() => setSendToWidget((v) => !v)}
          style={[
            styles.toggleRow,
            {
              borderColor: sendToWidget ? colors.accent : colors.border,
              backgroundColor: sendToWidget ? colors.accentSoft : colors.surfaceMuted,
            },
          ]}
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
          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary }]}>
            Enviar para o widget da tela inicial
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
        {(['all', 'diary', 'note'] as const).map((item) => (
          <Pressable
            key={item}
            onPress={() => setFilterKind(item)}
            style={[
              styles.filterTab,
              {
                borderColor: filterKind === item ? colors.borderStrong : colors.border,
                backgroundColor: filterKind === item ? colors.surface : 'transparent',
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.label,
                { color: filterKind === item ? colors.textPrimary : colors.textSecondary },
              ]}
            >
              {item === 'all' ? 'TODOS' : item === 'diary' ? 'DIÁRIO' : 'RECADOS'}
            </Text>
          </Pressable>
        ))}
      </View>

      {posts.length === 0 ? (
        <EmptyState
          icon={<Feather size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title="O caderno ainda está em branco."
          subtitle="Registre uma foto ou um recado rápido acima."
        />
      ) : (
        posts.map((post) => {
          const partnerColor =
            post.author_role === 'partner_a' ? colors.partnerA : colors.partnerB;
          const isExpanded = expandedPostId === post.id;
          const comments = commentsByPost[post.id] ?? [];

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
                  style={[styles.postPhoto, { borderColor: colors.border }]}
                />
              ) : null}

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

              <HairlineDivider style={{ marginVertical: SPACING.md }} />

              <View style={styles.rowBetween}>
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

                {post.author_id === currentUser.id ? (
                  <Pressable onPress={() => void handleDeletePost(post.id)}>
                    <Trash2 size={16} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                  </Pressable>
                ) : null}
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
    height: 260,
    borderWidth: 1,
    borderRadius: RADII.image,
    marginTop: SPACING.md,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: SPACING.md,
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
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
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
});
