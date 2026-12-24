import { Check, Plus, X } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';

export type TagEntityType = 'post' | 'photo' | 'item';

interface EntityTagsResponse {
  entity_type: TagEntityType;
  entity_id: string;
  tags: string[];
}

export interface TagSelectorProps {
  entityType: TagEntityType;
  entityId: string;
  initialTags?: string[];
  onChange?: (tags: string[]) => void;
  availableTags?: string[];
}

const MAX_TAGS = 12;
const TAG_RE = /^[a-z0-9à-ú_-]{1,32}$/;

function normalizeTagLocal(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
}

export function TagSelector({
  entityType,
  entityId,
  initialTags,
  onChange,
  availableTags = [],
}: TagSelectorProps) {
  const { colors } = useTheme();
  const [tags, setTags] = useState<string[]>(initialTags ?? []);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initialKey = (initialTags ?? []).join('\0');

  useEffect(() => {
    setTags(initialTags ?? []);
    setError(null);
  }, [entityId, initialKey]);

  const suggestions = useMemo(() => {
    const selected = new Set(tags);
    const seen = new Set<string>();
    const out: string[] = [];
    const filter = normalizeTagLocal(draft);
    for (const raw of availableTags) {
      const normalized = normalizeTagLocal(raw);
      if (!normalized || selected.has(normalized) || seen.has(normalized)) continue;
      if (filter && !normalized.includes(filter)) continue;
      seen.add(normalized);
      out.push(normalized);
      if (out.length >= 8) break;
    }
    return out;
  }, [availableTags, draft, tags]);

  const persistTags = async (nextTags: string[]): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      const res = await api.request<EntityTagsResponse>(
        `/api/v1/tags/${entityType}/${encodeURIComponent(entityId)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ tags: nextTags }),
        },
      );
      setTags(res.tags);
      onChange?.(res.tags);
      return true;
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Não foi possível salvar as etiquetas.');
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleAddTag = async (rawValue: string) => {
    const normalized = normalizeTagLocal(rawValue);
    if (!normalized) return;
    if (!TAG_RE.test(normalized)) {
      setError('Use até 32 caracteres: letras, números, hífen ou sublinhado.');
      return;
    }
    if (tags.includes(normalized)) {
      setDraft('');
      setError(null);
      return;
    }
    if (tags.length >= MAX_TAGS) {
      setError(`Limite de ${MAX_TAGS} etiquetas por item.`);
      return;
    }
    const ok = await persistTags([...tags, normalized]);
    if (ok) {
      setDraft('');
    }
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    await persistTags(tags.filter((t) => t !== tagToRemove));
  };

  return (
    <View style={styles.container}>
      <View style={styles.chipsRow}>
        {tags.map((tag) => (
          <View
            key={tag}
            style={[
              styles.chip,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
              #{tag}
            </Text>
            {editing ? (
              <Pressable
                onPress={() => void handleRemoveTag(tag)}
                disabled={saving}
                hitSlop={6}
                accessibilityLabel={`Remover etiqueta ${tag}`}
                style={styles.removeBtn}
              >
                <X size={11} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
              </Pressable>
            ) : null}
          </View>
        ))}

        <Pressable
          onPress={() => {
            setEditing((prev) => !prev);
            setError(null);
            setDraft('');
          }}
          style={[
            styles.toggleBtn,
            {
              backgroundColor: editing ? colors.accentSoft : colors.surface,
              borderColor: editing ? colors.accent : colors.border,
            },
          ]}
        >
          {editing ? (
            <X size={11} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
          ) : (
            <Plus size={11} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
          )}
          <Text
            style={[
              TYPOGRAPHY.monoSmall,
              { color: editing ? colors.accent : colors.textSecondary },
            ]}
          >
            {editing ? 'fechar' : 'tag'}
          </Text>
        </Pressable>

        {saving ? (
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>SALVANDO...</Text>
        ) : null}
      </View>

      {editing ? (
        <View style={styles.editor}>
          <View
            style={[
              styles.inputRow,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>#</Text>
            <TextInput
              value={draft}
              onChangeText={(text) => {
                setDraft(text);
                if (error) setError(null);
              }}
              onSubmitEditing={() => void handleAddTag(draft)}
              placeholder="nova-etiqueta"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              editable={!saving}
              style={[TYPOGRAPHY.monoSmall, styles.input, { color: colors.textPrimary }]}
            />
            <Pressable
              onPress={() => void handleAddTag(draft)}
              disabled={saving || !draft.trim()}
              style={[
                styles.confirmBtn,
                {
                  borderColor: colors.border,
                  opacity: saving || !draft.trim() ? 0.45 : 1,
                },
              ]}
              accessibilityLabel="Adicionar etiqueta"
            >
              <Check size={12} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          </View>

          {suggestions.length > 0 ? (
            <View style={styles.suggestionsRow}>
              {suggestions.map((suggestion) => (
                <Pressable
                  key={suggestion}
                  onPress={() => void handleAddTag(suggestion)}
                  disabled={saving}
                  style={[
                    styles.suggestionChip,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
                  ]}
                >
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                    + #{suggestion}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {error ? (
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.danger }]}>{error}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.xs,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderWidth: 1,
    borderRadius: RADII.badge,
  },
  removeBtn: {
    padding: 1,
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderWidth: 1,
    borderRadius: RADII.badge,
  },
  editor: {
    gap: 6,
    marginTop: 2,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingLeft: SPACING.sm,
    paddingRight: 4,
    paddingVertical: 4,
    maxWidth: 260,
  },
  input: {
    flex: 1,
    paddingVertical: 2,
  },
  confirmBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderWidth: 1,
    borderRadius: RADII.badge,
  },
  suggestionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  suggestionChip: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderWidth: 1,
    borderRadius: RADII.badge,
  },
});
