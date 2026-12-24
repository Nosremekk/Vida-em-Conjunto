import {
  Check,
  ExternalLink,
  Gift,
  Lock,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { api, ApiError } from '../api/client';
import { UserPublic } from '../api/types';
import { realtime } from '../api/ws';
import {
  EditorialButton,
  EditorialCard,
  EditorialInput,
  EmptyState,
  ErrorBanner,
  OfflineBanner,
  StatusBanner,
  TagBadge,
} from '../components/EditorialPrimitives';
import { useTheme } from '../theme/ThemeContext';
import {
  ICON_STROKE_WIDTH,
  MAX_CONTENT_WIDTH,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/tokens';
import { getCached, isNetworkFailure, setCached } from '../utils/cache';
import { formatDateBr } from '../utils/format';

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

type WishlistFilter = 'all' | WishlistForRole | 'secret';

const STATUS_OPTIONS: WishlistStatus[] = ['aberto', 'comprado', 'entregue'];

const STATUS_LABELS: Record<WishlistStatus, string> = {
  aberto: 'Aberto',
  comprado: 'Comprado',
  entregue: 'Entregue',
};

const WISHLIST_PUBLIC_CACHE_KEY = 'wishlist_public';

function isValidHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

function getLinkHostLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return 'Abrir link';
  }
}

export function WishlistScreen({ currentUser }: { currentUser: UserPublic }) {
  const { colors } = useTheme();
  const [partner, setPartner] = useState<UserPublic | null>(null);
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [filter, setFilter] = useState<WishlistFilter>('all');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Formulário recolhível de criação
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [forRole, setForRole] = useState<WishlistForRole>('both');
  const [url, setUrl] = useState('');
  const [priceHint, setPriceHint] = useState('');
  const [notes, setNotes] = useState('');
  const [isSecret, setIsSecret] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Edição inline
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editForRole, setEditForRole] = useState<WishlistForRole>('both');
  const [editUrl, setEditUrl] = useState('');
  const [editPriceHint, setEditPriceHint] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editIsSecret, setEditIsSecret] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const partnerAName = useMemo(
    () =>
      (currentUser.role === 'partner_a' ? currentUser.display_name : partner?.display_name) ??
      'Parceiro A',
    [currentUser, partner],
  );
  const partnerBName = useMemo(
    () =>
      (currentUser.role === 'partner_b' ? currentUser.display_name : partner?.display_name) ??
      'Parceiro B',
    [currentUser, partner],
  );

  const recipientLabel = useCallback(
    (role: WishlistForRole): string => {
      if (role === 'partner_a') return partnerAName;
      if (role === 'partner_b') return partnerBName;
      return 'Nós dois';
    },
    [partnerAName, partnerBName],
  );

  const loadPartner = useCallback(async () => {
    try {
      const meRes = await api.getMe();
      setPartner(meRes.partner);
    } catch {
      // Mantém nomes padrão caso offline
    }
  }, []);

  const loadItems = useCallback(
    async (activeFilter: WishlistFilter) => {
      const query = new URLSearchParams();
      if (activeFilter === 'secret') {
        query.set('secret_only', '1');
      } else if (activeFilter !== 'all') {
        query.set('for_role', activeFilter);
      }
      const qs = query.toString();

      try {
        const list = await api.request<WishlistItem[]>(
          `/api/v1/wishlist${qs ? `?${qs}` : ''}`,
        );
        setItems(list);
        setOfflineMode(false);
        setError(null);

        // Privacidade: nunca persistir itens secretos no cache local.
        if (activeFilter === 'all') {
          await setCached(
            WISHLIST_PUBLIC_CACHE_KEY,
            list.filter((item) => !item.is_secret),
          );
        }
      } catch (err) {
        if (isNetworkFailure(err)) {
          if (activeFilter === 'secret') {
            setItems([]);
            setOfflineMode(true);
            setError('Itens secretos ficam disponíveis apenas online.');
            return;
          }
          const cached = await getCached<WishlistItem[]>(WISHLIST_PUBLIC_CACHE_KEY);
          if (cached) {
            const safePublic = cached.filter((item) => !item.is_secret);
            const filtered =
              activeFilter === 'all'
                ? safePublic
                : safePublic.filter((item) => item.for_role === activeFilter);
            setItems(filtered);
            setOfflineMode(true);
            setError(null);
            return;
          }
        }
        setError(
          err instanceof ApiError ? err.message : 'Erro ao carregar a lista de desejos.',
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadPartner();
  }, [loadPartner]);

  useEffect(() => {
    setLoading(true);
    void loadItems(filter);
  }, [filter, loadItems]);

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (ev.event === 'wishlist.updated') {
        void loadItems(filter);
      }
    });
  }, [filter, loadItems]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadPartner(), loadItems(filter)]);
    setRefreshing(false);
  };

  const resetCreateForm = () => {
    setTitle('');
    setForRole('both');
    setUrl('');
    setPriceHint('');
    setNotes('');
    setIsSecret(false);
  };

  const handleCreate = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Informe o título do desejo.');
      return;
    }
    const cleanUrl = url.trim();
    if (cleanUrl && !isValidHttpUrl(cleanUrl)) {
      setError('O link deve começar com http:// ou https://.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      await api.request<WishlistItem>('/api/v1/wishlist', {
        method: 'POST',
        body: JSON.stringify({
          title: cleanTitle,
          for_role: forRole,
          url: cleanUrl || null,
          price_hint: priceHint.trim() || null,
          notes: notes.trim() || null,
          is_secret: isSecret,
        }),
      });
      const wasSecret = isSecret;
      resetCreateForm();
      setShowForm(false);
      setStatusMsg(wasSecret ? 'Desejo salvo em segredo.' : 'Desejo adicionado.');
      await loadItems(filter);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar desejo.');
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (item: WishlistItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditForRole(item.for_role);
    setEditUrl(item.url ?? '');
    setEditPriceHint(item.price_hint ?? '');
    setEditNotes(item.notes ?? '');
    setEditIsSecret(item.is_secret);
    setError(null);
    setStatusMsg(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
  };

  const handleSaveEdit = async (itemId: string) => {
    const cleanTitle = editTitle.trim();
    if (!cleanTitle) {
      setError('O título do desejo não pode ficar vazio.');
      return;
    }
    const cleanUrl = editUrl.trim();
    if (cleanUrl && !isValidHttpUrl(cleanUrl)) {
      setError('O link deve começar com http:// ou https://.');
      return;
    }

    setSavingEdit(true);
    setError(null);
    setStatusMsg(null);
    try {
      await api.request<WishlistItem>(`/api/v1/wishlist/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: cleanTitle,
          for_role: editForRole,
          url: cleanUrl || null,
          price_hint: editPriceHint.trim() || null,
          notes: editNotes.trim() || null,
          is_secret: editIsSecret,
        }),
      });
      setEditingId(null);
      setStatusMsg('Desejo atualizado.');
      await loadItems(filter);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar desejo.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleStatusChange = async (item: WishlistItem, nextStatus: WishlistStatus) => {
    if (item.status === nextStatus) return;
    setError(null);
    setStatusMsg(null);
    try {
      await api.request<WishlistItem>(`/api/v1/wishlist/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadItems(filter);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao alterar status.');
    }
  };

  const handleDelete = async (itemId: string) => {
    setError(null);
    setStatusMsg(null);
    try {
      await api.request<void>(`/api/v1/wishlist/${itemId}`, {
        method: 'DELETE',
      });
      if (editingId === itemId) setEditingId(null);
      setStatusMsg('Desejo removido.');
      await loadItems(filter);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover desejo.');
    }
  };

  const handleOpenUrl = async (targetUrl: string) => {
    if (!isValidHttpUrl(targetUrl)) {
      setError('Link inválido.');
      return;
    }
    try {
      await Linking.openURL(targetUrl);
    } catch {
      setError('Não foi possível abrir o link.');
    }
  };

  const filterChips: { key: WishlistFilter; label: string; isSecret?: boolean }[] = [
    { key: 'all', label: 'TODOS' },
    { key: 'partner_a', label: partnerAName.toUpperCase() },
    { key: 'partner_b', label: partnerBName.toUpperCase() },
    { key: 'both', label: 'NÓS DOIS' },
    { key: 'secret', label: 'SECRETOS', isSecret: true },
  ];

  const renderRecipientSelector = (
    selected: WishlistForRole,
    onSelect: (next: WishlistForRole) => void,
  ) => {
    const options: { value: WishlistForRole; label: string; activeColor: string }[] = [
      { value: 'partner_a', label: partnerAName, activeColor: colors.partnerA },
      { value: 'partner_b', label: partnerBName, activeColor: colors.partnerB },
      { value: 'both', label: 'Nós dois', activeColor: colors.accent },
    ];
    return (
      <View style={{ marginBottom: SPACING.md }}>
        <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: 6 }]}>
          DESTINATÁRIO
        </Text>
        <View style={[styles.row, { gap: SPACING.sm }]}>
          {options.map((opt) => {
            const active = selected === opt.value;
            return (
              <Pressable
                key={opt.value}
                onPress={() => onSelect(opt.value)}
                style={[
                  styles.optionPill,
                  {
                    borderColor: active ? opt.activeColor : colors.border,
                    backgroundColor: active ? colors.surface : colors.surfaceMuted,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.monoSmall,
                    { color: active ? opt.activeColor : colors.textSecondary },
                  ]}
                >
                  {opt.label.toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  };

  const renderSecretToggle = (checked: boolean, onToggle: () => void) => (
    <Pressable
      onPress={onToggle}
      style={[
        styles.secretToggleRow,
        {
          borderColor: checked ? colors.accent : colors.border,
          backgroundColor: checked ? colors.accentSoft : colors.bg,
        },
      ]}
    >
      <View
        style={[
          styles.checkbox,
          {
            borderColor: checked ? colors.accent : colors.borderStrong,
            backgroundColor: checked ? colors.accent : 'transparent',
          },
        ]}
      >
        {checked ? <Check size={12} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} /> : null}
      </View>
      <Lock
        size={14}
        color={checked ? colors.accent : colors.textSecondary}
        strokeWidth={ICON_STROKE_WIDTH}
      />
      <Text
        style={[
          TYPOGRAPHY.bodyUi,
          { color: checked ? colors.accent : colors.textPrimary, flex: 1 },
        ]}
      >
        Manter em segredo (só eu vejo)
      </Text>
    </Pressable>
  );

  const getRecipientTone = (role: WishlistForRole): 'partnerA' | 'partnerB' | 'neutral' => {
    if (role === 'partner_a') return 'partnerA';
    if (role === 'partner_b') return 'partnerB';
    return 'neutral';
  };

  return (
    <ScrollView
      style={styles.scroll}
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
      <View style={styles.rowBetween}>
        <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Desejos</Text>
        <EditorialButton
          label={showForm ? 'Fechar' : '+ Novo desejo'}
          variant="secondary"
          onPress={() => {
            if (showForm) resetCreateForm();
            setShowForm((v) => !v);
            setError(null);
            setStatusMsg(null);
          }}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filtersScroll}
        contentContainerStyle={styles.filtersRow}
      >
        {filterChips.map((chip) => {
          const active = filter === chip.key;
          return (
            <Pressable
              key={chip.key}
              onPress={() => {
                setFilter(chip.key);
                setStatusMsg(null);
              }}
              style={[
                styles.filterChip,
                {
                  borderColor: active ? colors.accent : colors.border,
                  backgroundColor: active ? colors.accentSoft : colors.surface,
                },
              ]}
            >
              {chip.isSecret ? (
                <Lock
                  size={12}
                  color={active ? colors.accent : colors.textSecondary}
                  strokeWidth={ICON_STROKE_WIDTH}
                />
              ) : null}
              <Text
                numberOfLines={1}
                style={[
                  TYPOGRAPHY.monoSmall,
                  { color: active ? colors.accent : colors.textSecondary },
                ]}
              >
                {chip.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <OfflineBanner visible={offlineMode} />
      <ErrorBanner message={error} />
      <StatusBanner message={statusMsg} />

      {showForm ? (
        <EditorialCard style={{ marginBottom: SPACING.lg }}>
          <View style={[styles.row, { gap: SPACING.sm, marginBottom: SPACING.md }]}>
            <Plus size={15} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
            <Text style={[TYPOGRAPHY.label, { color: colors.textPrimary }]}>NOVO DESEJO</Text>
          </View>

          <EditorialInput
            label="Título"
            value={title}
            onChangeText={setTitle}
            placeholder="O que deseja ganhar ou comprar"
          />

          {renderRecipientSelector(forRole, setForRole)}

          <EditorialInput
            label="Link opcional"
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="https://"
          />

          <EditorialInput
            label="Faixa de preço opcional"
            value={priceHint}
            onChangeText={setPriceHint}
            mono
            placeholder="R$ 150 a R$ 200"
          />

          <EditorialInput
            label="Observação"
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={3}
            style={{ minHeight: 72, textAlignVertical: 'top' }}
            placeholder="Cor, tamanho, edição ou detalhe importante"
          />

          {renderSecretToggle(isSecret, () => setIsSecret((v) => !v))}

          <View style={[styles.row, { gap: SPACING.sm, marginTop: SPACING.md }]}>
            <EditorialButton
              label={submitting ? 'Salvando...' : 'Salvar desejo'}
              disabled={submitting}
              onPress={() => void handleCreate()}
            />
            <EditorialButton
              label="Cancelar"
              variant="ghost"
              onPress={() => {
                resetCreateForm();
                setShowForm(false);
              }}
            />
          </View>
        </EditorialCard>
      ) : null}

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : items.length === 0 ? (
        <EmptyState
          icon={
            filter === 'secret' ? (
              <Lock size={26} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
            ) : (
              <Gift size={26} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
            )
          }
          title={
            filter === 'secret'
              ? 'Nenhum desejo secreto.'
              : 'Nenhum desejo registrado.'
          }
          subtitle={
            filter === 'secret'
              ? 'Itens marcados em segredo aparecem apenas para você.'
              : 'Anote ideias de presentes, livros e coisas para nós dois.'
          }
        />
      ) : (
        items.map((item) => {
          const isEditing = editingId === item.id;
          return (
            <EditorialCard
              key={item.id}
              accentBorder={item.is_secret}
              style={{ marginBottom: SPACING.md }}
            >
              {isEditing ? (
                <View>
                  <EditorialInput
                    label="Título"
                    value={editTitle}
                    onChangeText={setEditTitle}
                  />

                  {renderRecipientSelector(editForRole, setEditForRole)}

                  <EditorialInput
                    label="Link opcional"
                    value={editUrl}
                    onChangeText={setEditUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    placeholder="https://"
                  />

                  <EditorialInput
                    label="Faixa de preço opcional"
                    value={editPriceHint}
                    onChangeText={setEditPriceHint}
                    mono
                  />

                  <EditorialInput
                    label="Observação"
                    value={editNotes}
                    onChangeText={setEditNotes}
                    multiline
                    numberOfLines={3}
                    style={{ minHeight: 72, textAlignVertical: 'top' }}
                  />

                  {renderSecretToggle(editIsSecret, () => setEditIsSecret((v) => !v))}

                  <View style={[styles.row, { gap: SPACING.sm, marginTop: SPACING.md }]}>
                    <EditorialButton
                      label={savingEdit ? 'Salvando...' : 'Salvar'}
                      disabled={savingEdit}
                      onPress={() => void handleSaveEdit(item.id)}
                    />
                    <EditorialButton
                      label="Cancelar"
                      variant="ghost"
                      onPress={cancelEdit}
                    />
                  </View>
                </View>
              ) : (
                <View>
                  <View style={styles.rowBetween}>
                    <View style={[styles.row, { gap: SPACING.xs, flex: 1 }]}>
                      <TagBadge
                        label={recipientLabel(item.for_role)}
                        tone={getRecipientTone(item.for_role)}
                      />
                      {item.is_secret ? (
                        <View
                          style={[
                            styles.secretBadge,
                            {
                              borderColor: colors.accent,
                              backgroundColor: colors.accentSoft,
                            },
                          ]}
                        >
                          <Lock
                            size={10}
                            color={colors.accent}
                            strokeWidth={ICON_STROKE_WIDTH}
                          />
                          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent }]}>
                            SECRETO
                          </Text>
                        </View>
                      ) : null}
                      {item.price_hint ? (
                        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                          {item.price_hint}
                        </Text>
                      ) : null}
                    </View>

                    <View style={[styles.row, { gap: SPACING.md }]}>
                      <Pressable
                        onPress={() => startEdit(item)}
                        accessibilityLabel="Editar desejo"
                        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                      >
                        <Pencil
                          size={15}
                          color={colors.textSecondary}
                          strokeWidth={ICON_STROKE_WIDTH}
                        />
                      </Pressable>
                      <Pressable
                        onPress={() => void handleDelete(item.id)}
                        accessibilityLabel="Remover desejo"
                        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                      >
                        <Trash2
                          size={15}
                          color={colors.textMuted}
                          strokeWidth={ICON_STROKE_WIDTH}
                        />
                      </Pressable>
                    </View>
                  </View>

                  <Text
                    style={[
                      TYPOGRAPHY.heading,
                      {
                        color:
                          item.status === 'entregue'
                            ? colors.textMuted
                            : colors.textPrimary,
                        textDecorationLine:
                          item.status === 'entregue' ? 'line-through' : 'none',
                        marginTop: SPACING.sm,
                      },
                    ]}
                  >
                    {item.title}
                  </Text>

                  {item.notes ? (
                    <Text
                      style={[
                        TYPOGRAPHY.bodyUi,
                        { color: colors.textSecondary, marginTop: 4 },
                      ]}
                    >
                      {item.notes}
                    </Text>
                  ) : null}

                  {item.url ? (
                    <Pressable
                      onPress={() => void handleOpenUrl(item.url!)}
                      style={({ pressed }) => [
                        styles.linkRow,
                        {
                          borderColor: colors.border,
                          backgroundColor: colors.bg,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <ExternalLink
                        size={13}
                        color={colors.accent}
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                      <Text
                        numberOfLines={1}
                        style={[TYPOGRAPHY.monoSmall, { color: colors.accent, flexShrink: 1 }]}
                      >
                        {getLinkHostLabel(item.url)}
                      </Text>
                    </Pressable>
                  ) : null}

                  <View
                    style={[
                      styles.cardFooter,
                      { borderTopColor: colors.border },
                    ]}
                  >
                    <View style={[styles.row, { gap: 6 }]}>
                      {STATUS_OPTIONS.map((st) => {
                        const active = item.status === st;
                        const activeColor =
                          st === 'entregue'
                            ? colors.success
                            : st === 'comprado'
                              ? colors.accent
                              : colors.textPrimary;
                        return (
                          <Pressable
                            key={st}
                            onPress={() => void handleStatusChange(item, st)}
                            style={[
                              styles.statusPill,
                              {
                                borderColor: active ? activeColor : colors.border,
                                backgroundColor: active ? colors.surfaceMuted : 'transparent',
                              },
                            ]}
                          >
                            <Text
                              style={[
                                TYPOGRAPHY.monoSmall,
                                { color: active ? activeColor : colors.textMuted },
                              ]}
                            >
                              {STATUS_LABELS[st].toUpperCase()}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                      {item.author_display_name} · {formatDateBr(item.created_at)}
                    </Text>
                  </View>
                </View>
              )}
            </EditorialCard>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    width: '100%',
  },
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
  filtersScroll: {
    marginTop: SPACING.md,
    marginBottom: SPACING.md,
    flexGrow: 0,
  },
  filtersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  filterChip: {
    height: 34,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderRadius: RADII.control,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  optionPill: {
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  secretToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderWidth: 1,
    borderRadius: RADII.badge,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secretBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  linkRow: {
    marginTop: SPACING.sm,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  cardFooter: {
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  loadingWrap: {
    paddingVertical: SPACING.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
