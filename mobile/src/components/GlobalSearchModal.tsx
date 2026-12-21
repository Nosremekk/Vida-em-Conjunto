import { BookOpen, Calendar, Feather, MapPin, Search, X } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { api } from '../api/client';
import { GlobalSearchResponse, SearchHit, SearchResultType } from '../api/types';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { formatDateBr } from '../utils/format';

type TargetTab = 'feed' | 'collections' | 'places' | 'milestones';

const TYPE_TO_TAB: Record<SearchResultType, TargetTab> = {
  post: 'feed',
  item: 'collections',
  place: 'places',
  milestone: 'milestones',
};

const GROUP_META: {
  key: keyof GlobalSearchResponse['results'];
  label: string;
  Icon: typeof Feather;
}[] = [
  { key: 'posts', label: 'Diário', Icon: Feather },
  { key: 'items', label: 'Estante', Icon: BookOpen },
  { key: 'places', label: 'Lugares', Icon: MapPin },
  { key: 'milestones', label: 'Marcos', Icon: Calendar },
];

export function GlobalSearchModal({
  visible,
  onClose,
  onNavigate,
}: {
  visible: boolean;
  onClose: () => void;
  onNavigate: (tab: TargetTab) => void;
}) {
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [data, setData] = useState<GlobalSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible) {
      setQuery('');
      setData(null);
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      setData(null);
      return;
    }
    const timer = setTimeout(() => {
      setLoading(true);
      api
        .globalSearch(trimmed)
        .then((res) => setData(res))
        .catch(() => setData(null))
        .finally(() => setLoading(false));
    }, 220);
    return () => clearTimeout(timer);
  }, [query, visible]);

  const handleSelect = (hit: SearchHit) => {
    onClose();
    onNavigate(TYPE_TO_TAB[hit.type]);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          onPress={() => {}}
          style={[
            styles.panel,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={[styles.searchRow, { borderBottomColor: colors.border }]}>
            <Search size={16} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Buscar no diário, estante, lugares e marcos"
              placeholderTextColor={colors.textMuted}
              autoFocus
              style={[TYPOGRAPHY.bodyUi, styles.input, { color: colors.textPrimary }]}
            />
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <X size={18} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          </View>

          <ScrollView style={styles.resultsScroll} contentContainerStyle={{ padding: SPACING.md }}>
            {loading ? (
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>BUSCANDO...</Text>
            ) : !query.trim() ? (
              <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
                Digite uma palavra para pesquisar em todo o caderno.
              </Text>
            ) : data && data.total === 0 ? (
              <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
                Nenhum resultado encontrado para "{query.trim()}".
              </Text>
            ) : data ? (
              GROUP_META.map(({ key, label, Icon }) => {
                const hits = data.results[key];
                if (hits.length === 0) return null;
                return (
                  <View key={key} style={{ marginBottom: SPACING.md }}>
                    <View style={styles.groupHeader}>
                      <Icon size={14} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                        {label.toUpperCase()} ({hits.length})
                      </Text>
                    </View>
                    {hits.map((hit) => (
                      <Pressable
                        key={`${hit.type}-${hit.id}`}
                        onPress={() => handleSelect(hit)}
                        style={[styles.hitRow, { borderBottomColor: colors.border }]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary }]}>
                            {hit.title}
                          </Text>
                          {hit.snippet ? (
                            <Text
                              style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, fontSize: 13 }]}
                              numberOfLines={2}
                            >
                              {hit.snippet}
                            </Text>
                          ) : null}
                        </View>
                        {hit.date ? (
                          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                            {formatDateBr(hit.date)}
                          </Text>
                        ) : null}
                      </Pressable>
                    ))}
                  </View>
                );
              })
            ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(31, 30, 28, 0.25)',
    paddingHorizontal: SPACING.screen,
    paddingTop: 64,
    alignItems: 'center',
  },
  panel: {
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH,
    maxHeight: '75%',
    borderWidth: 1,
    borderRadius: RADII.card,
    overflow: 'hidden',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  input: {
    flex: 1,
    paddingVertical: 4,
  },
  closeBtn: {
    padding: 4,
  },
  resultsScroll: {
    maxHeight: 420,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  hitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
});
