import { ChevronLeft, ChevronRight, Pause, Play, Shuffle, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Photo } from '../api/types';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { formatDateBr } from '../utils/format';
import { AuthImage } from './AuthImage';

export function PhotoSlideshowModal({
  visible,
  photos,
  onClose,
}: {
  visible: boolean;
  photos: Photo[];
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [deck, setDeck] = useState<Photo[]>(photos);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (visible) {
      setDeck(photos);
      setIndex(0);
      setPlaying(true);
    }
  }, [visible, photos]);

  const total = deck.length;
  const current = deck[index] ?? null;

  const goNext = useCallback(() => {
    if (total === 0) return;
    setIndex((i) => (i + 1) % total);
  }, [total]);

  const goPrev = useCallback(() => {
    if (total === 0) return;
    setIndex((i) => (i - 1 + total) % total);
  }, [total]);

  const handleShuffle = () => {
    if (deck.length <= 1) return;
    const copy = [...deck];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setDeck(copy);
    setIndex(0);
  };

  useEffect(() => {
    if (!visible || !playing || total <= 1) return;
    const id = setInterval(goNext, 5000);
    return () => clearInterval(id);
  }, [visible, playing, total, goNext]);

  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, onClose, goNext, goPrev]);

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={[styles.root, { backgroundColor: colors.bg }]}>
        <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
            MEMÓRIAS · {total > 0 ? `${index + 1}/${total}` : '0/0'}
          </Text>
          <Pressable onPress={onClose} style={styles.closeBtn} accessibilityLabel="Fechar">
            <X size={20} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
          </Pressable>
        </View>

        <View style={styles.stage}>
          {current ? (
            <AuthImage
              path={current.url}
              resizeMode="contain"
              style={[
                styles.heroImage,
                { borderColor: colors.border, backgroundColor: colors.surface },
              ]}
            />
          ) : (
            <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
              Nenhuma foto para exibir.
            </Text>
          )}
        </View>

        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
          {current ? (
            <View style={styles.metaBlock}>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent }]}>
                {formatDateBr(current.taken_date)}
                {current.place_name ? ` · ${current.place_name.toUpperCase()}` : ''}
              </Text>
              {current.caption ? (
                <Text
                  style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary, marginTop: 4 }]}
                  numberOfLines={2}
                >
                  {current.caption}
                </Text>
              ) : null}
            </View>
          ) : null}

          <View style={styles.controlsRow}>
            <Pressable
              onPress={goPrev}
              style={[styles.ctrlBtn, { borderColor: colors.borderStrong, backgroundColor: colors.bg }]}
            >
              <ChevronLeft size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>ANTERIOR</Text>
            </Pressable>

            <Pressable
              onPress={() => setPlaying((p) => !p)}
              style={[
                styles.ctrlBtn,
                {
                  borderColor: colors.accent,
                  backgroundColor: playing ? colors.accent : colors.bg,
                },
              ]}
            >
              {playing ? (
                <Pause size={15} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />
              ) : (
                <Play size={15} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
              )}
              <Text
                style={[
                  TYPOGRAPHY.monoSmall,
                  { color: playing ? colors.onAccent : colors.accent },
                ]}
              >
                {playing ? 'PAUSAR' : 'REPRODUZIR'}
              </Text>
            </Pressable>

            <Pressable
              onPress={goNext}
              style={[styles.ctrlBtn, { borderColor: colors.borderStrong, backgroundColor: colors.bg }]}
            >
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>PRÓXIMA</Text>
              <ChevronRight size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>

            <Pressable
              onPress={handleShuffle}
              style={[styles.ctrlBtn, { borderColor: colors.border, backgroundColor: colors.bg }]}
              accessibilityLabel="Embaralhar"
            >
              <Shuffle size={15} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.screen,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
  },
  closeBtn: {
    padding: 4,
  },
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  heroImage: {
    width: '100%',
    height: '100%',
    maxWidth: 880,
    borderWidth: 1,
    borderRadius: RADII.image,
  },
  footer: {
    borderTopWidth: 1,
    paddingHorizontal: SPACING.screen,
    paddingVertical: SPACING.md,
    gap: SPACING.md,
  },
  metaBlock: {
    alignItems: 'center',
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  ctrlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 8,
  },
});
