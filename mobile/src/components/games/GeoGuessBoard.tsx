import React, { useMemo, useState } from 'react';
import {
  GestureResponderEvent,
  LayoutChangeEvent,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, G, Line, Polygon, Rect } from 'react-native-svg';
import { Compass, Eye, ExternalLink, MapPin } from 'lucide-react-native';
import { useTheme } from '../../theme/ThemeContext';
import { FONTS, ICON_STROKE_WIDTH, RADII, SPACING } from '../../theme/tokens';

interface GeoGuessEntry {
  lat: number;
  lng: number;
  distance_km?: number;
  points?: number;
}

interface GeoTarget {
  name: string;
  city: string;
  country: string;
  continent: string;
  lat: number;
  lng: number;
}

interface GeoCurrentRound {
  round_number: number;
  clue_1: string;
  clue_2: string | null;
  clue_2_revealed: boolean;
  embed_lat: number;
  embed_lng: number;
  guessed_user_ids: string[];
  my_guess: GeoGuessEntry | null;
  partner_guessed: boolean;
  target: GeoTarget | null;
  guesses: Record<string, GeoGuessEntry>;
}

interface GeoHistoryEntry {
  round_number: number;
  name: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  guesses: Record<string, GeoGuessEntry>;
}

interface GeoGuessState {
  rounds_total: number;
  current_round: number;
  phase: 'guessing' | 'round_result' | 'finished';
  partner_a_id: string;
  partner_b_id: string;
  scores: Record<string, number>;
  current: GeoCurrentRound;
  history: GeoHistoryEntry[];
}

interface GeoGuessBoardProps {
  state: GeoGuessState;
  currentUserId: string;
  partnerNames: Record<string, string>;
  status: string;
  onMove: (payload: Record<string, unknown>) => Promise<void>;
  onResign: () => Promise<void>;
  busy?: boolean;
}

// Polígonos estilizados dos continentes em projeção equiretangular (viewBox 0 0 360 180)
// x = lng + 180, y = 90 - lat
const CONTINENT_POLYGONS: string[] = [
  // América do Norte + Central
  '15,20 45,16 78,18 110,25 125,38 112,50 100,56 96,65 86,68 95,78 102,82 96,83 84,74 72,62 60,52 50,42 35,34 18,28',
  // Groenlândia
  '124,8 156,7 162,18 148,30 132,29 124,18',
  // América do Sul
  '102,81 118,80 132,87 146,96 144,108 136,120 124,132 114,144 109,144 106,128 104,112 98,96',
  // Europa
  '170,52 178,46 186,44 196,42 204,34 214,22 224,20 232,26 226,38 220,46 210,50 202,52 194,54 186,52 176,54',
  // Ilhas Britânicas
  '172,36 178,34 180,41 174,42',
  // Islândia
  '156,24 166,24 165,28 157,28',
  // África
  '164,58 178,54 192,55 208,60 218,62 228,76 232,84 222,94 218,108 212,118 202,126 196,125 190,112 186,98 180,86 168,80 162,72',
  // Madagascar
  '225,103 230,104 228,116 223,115',
  // Ásia (principal)
  '214,22 246,18 286,18 326,22 346,28 338,42 322,50 314,58 302,68 294,76 286,84 278,76 270,68 260,78 252,78 244,68 236,66 226,64 218,62 214,54 222,46 228,36',
  // Japão
  '314,48 322,46 325,54 316,58',
  // Indonésia / Filipinas (simplificado)
  '284,88 300,90 314,94 310,98 294,95 282,92',
  // Austrália
  '294,104 314,102 330,108 334,122 324,130 308,128 294,122 292,112',
  // Nova Zelândia
  '346,126 353,128 350,138 344,136',
];

function toSvgCoords(lat: number, lng: number): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(360, lng + 180)),
    y: Math.max(0, Math.min(180, 90 - lat)),
  };
}

function formatKm(km?: number): string {
  if (km == null || Number.isNaN(km)) return '—';
  if (km < 1) return '< 1 km';
  return `${Math.round(km).toLocaleString('pt-BR')} km`;
}

export const GeoGuessBoard: React.FC<GeoGuessBoardProps> = ({
  state,
  currentUserId,
  partnerNames,
  status,
  onMove,
  onResign,
  busy = false,
}) => {
  const { colors } = useTheme();
  const [draftPin, setDraftPin] = useState<{ lat: number; lng: number } | null>(null);
  const [mapLayout, setMapLayout] = useState<{ width: number; height: number }>({
    width: 360,
    height: 180,
  });

  const cur = state.current;
  const isGuessing = state.phase === 'guessing' && status === 'active';
  const isRoundResult = state.phase === 'round_result';
  const isFinished = state.phase === 'finished' || status !== 'active';
  const hasGuessed = Boolean(cur.my_guess);

  const nameA = partnerNames[state.partner_a_id] || 'Jogador 1';
  const nameB = partnerNames[state.partner_b_id] || 'Jogador 2';
  const scoreA = state.scores[state.partner_a_id] ?? 0;
  const scoreB = state.scores[state.partner_b_id] ?? 0;

  const satelliteEmbedUrl = useMemo(() => {
    const lat = cur.embed_lat.toFixed(5);
    const lng = cur.embed_lng.toFixed(5);
    // Satellite view (t=k) sem pino/query para não revelar o nome do lugar
    return `https://maps.google.com/maps?ll=${lat},${lng}&t=k&z=16&ie=UTF8&iwloc=&output=embed`;
  }, [cur.embed_lat, cur.embed_lng]);

  const satelliteExternalUrl = `https://www.google.com/maps/@${cur.embed_lat.toFixed(5)},${cur.embed_lng.toFixed(5)},16z/data=!3m1!1e3`;
  const streetViewUrl = cur.target
    ? `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${cur.target.lat.toFixed(5)},${cur.target.lng.toFixed(5)}`
    : null;

  const handleMapLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setMapLayout({ width, height });
    }
  };

  const handleMapPress = (e: GestureResponderEvent) => {
    if (!isGuessing || hasGuessed || busy) return;
    const native = e.nativeEvent as GestureResponderEvent['nativeEvent'] & {
      offsetX?: number;
      offsetY?: number;
    };
    const px =
      Platform.OS === 'web' && typeof native.offsetX === 'number'
        ? native.offsetX
        : native.locationX;
    const py =
      Platform.OS === 'web' && typeof native.offsetY === 'number'
        ? native.offsetY
        : native.locationY;
    if (mapLayout.width <= 0 || mapLayout.height <= 0) return;

    const lng = Math.max(-180, Math.min(180, (px / mapLayout.width) * 360 - 180));
    const lat = Math.max(-85, Math.min(85, 90 - (py / mapLayout.height) * 180));
    setDraftPin({ lat: Number(lat.toFixed(4)), lng: Number(lng.toFixed(4)) });
  };

  const handleConfirmGuess = async () => {
    if (!draftPin || busy) return;
    const pin = draftPin;
    setDraftPin(null);
    await onMove({ action: 'guess', lat: pin.lat, lng: pin.lng });
  };

  const handleRevealClue = async () => {
    if (busy || cur.clue_2_revealed || !isGuessing) return;
    await onMove({ action: 'reveal_clue' });
  };

  const handleNextRound = async () => {
    if (busy || !isRoundResult) return;
    setDraftPin(null);
    await onMove({ action: 'next_round' });
  };

  const targetSvg = cur.target ? toSvgCoords(cur.target.lat, cur.target.lng) : null;
  const guessA = cur.guesses[state.partner_a_id];
  const guessB = cur.guesses[state.partner_b_id];
  const guessASvg = guessA ? toSvgCoords(guessA.lat, guessA.lng) : null;
  const guessBSvg = guessB ? toSvgCoords(guessB.lat, guessB.lng) : null;
  const activePin = cur.my_guess || draftPin;
  const activePinSvg = activePin ? toSvgCoords(activePin.lat, activePin.lng) : null;
  const myColor =
    currentUserId === state.partner_a_id ? colors.partnerA : colors.partnerB;

  return (
    <View style={styles.root}>
      {/* Placar e rodada */}
      <View style={[styles.scoreBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.scoreCol}>
          <Text style={[styles.scoreName, { color: colors.partnerA }]}>{nameA}</Text>
          <Text style={[styles.scoreVal, { color: colors.textPrimary }]}>
            {scoreA.toLocaleString('pt-BR')}
          </Text>
        </View>
        <View style={styles.roundBadge}>
          <Text style={[styles.roundText, { color: colors.textSecondary }]}>
            RODADA {state.current_round}/{state.rounds_total}
          </Text>
        </View>
        <View style={[styles.scoreCol, { alignItems: 'flex-end' }]}>
          <Text style={[styles.scoreName, { color: colors.partnerB }]}>{nameB}</Text>
          <Text style={[styles.scoreVal, { color: colors.textPrimary }]}>
            {scoreB.toLocaleString('pt-BR')}
          </Text>
        </View>
      </View>

      {/* Vista Satélite (Google Maps) */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.cardHeaderRow}>
          <View style={styles.cardHeaderLeft}>
            <Compass size={15} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
            <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
              VISTA SATÉLITE · GOOGLE MAPS
            </Text>
          </View>
          <Pressable
            onPress={() => Linking.openURL(satelliteExternalUrl)}
            style={[styles.smallBtn, { borderColor: colors.border }]}
          >
            <ExternalLink size={12} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
            <Text style={[styles.smallBtnText, { color: colors.textSecondary }]}>
              Abrir mapa
            </Text>
          </Pressable>
        </View>

        {Platform.OS === 'web' ? (
          <View style={[styles.iframeWrap, { borderColor: colors.border }]}>
            {React.createElement('iframe', {
              key: `sat-${state.current_round}-${cur.embed_lat}`,
              src: satelliteEmbedUrl,
              title: 'Vista satélite do Google Maps',
              loading: 'lazy',
              referrerPolicy: 'no-referrer-when-downgrade',
              style: {
                width: '100%',
                height: 240,
                border: 'none',
                display: 'block',
              },
            })}
          </View>
        ) : (
          <Pressable
            onPress={() => Linking.openURL(satelliteExternalUrl)}
            style={[styles.mobileSatBox, { backgroundColor: colors.bg, borderColor: colors.border }]}
          >
            <Compass size={22} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
            <Text style={[styles.mobileSatTitle, { color: colors.textPrimary }]}>
              Explorar vista satélite no Google Maps
            </Text>
            <Text style={[styles.mobileSatSub, { color: colors.textSecondary }]}>
              Abre a imagem aérea sem marcador de nome. Depois volte para marcar no mapa abaixo.
            </Text>
          </Pressable>
        )}

        {/* Pistas */}
        <View style={[styles.cluesBox, { borderTopColor: colors.border }]}>
          <Text style={[styles.clueText, { color: colors.textPrimary }]}>{cur.clue_1}</Text>
          {cur.clue_2 ? (
            <Text style={[styles.clueTextSecondary, { color: colors.textSecondary }]}>
              {cur.clue_2}
            </Text>
          ) : isGuessing ? (
            <Pressable
              onPress={handleRevealClue}
              disabled={busy}
              style={[styles.clueBtn, { borderColor: colors.border }]}
            >
              <Eye size={13} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
              <Text style={[styles.clueBtnText, { color: colors.textSecondary }]}>
                Ver pista extra
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Resultado da rodada (quando revelado) */}
      {(isRoundResult || isFinished) && cur.target ? (
        <View style={[styles.resultCard, { backgroundColor: colors.surface, borderColor: colors.accent }]}>
          <View style={styles.resultTop}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.resultPlace, { color: colors.textPrimary }]}>
                {cur.target.name}
              </Text>
              <Text style={[styles.resultCity, { color: colors.textSecondary }]}>
                {cur.target.city}, {cur.target.country} · {cur.target.continent}
              </Text>
            </View>
            {streetViewUrl ? (
              <Pressable
                onPress={() => Linking.openURL(streetViewUrl)}
                style={[styles.smallBtn, { borderColor: colors.border }]}
              >
                <ExternalLink size={12} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
                <Text style={[styles.smallBtnText, { color: colors.accent }]}>Street View</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={[styles.resultRows, { borderTopColor: colors.border }]}>
            <View style={styles.resultRow}>
              <Text style={[styles.resultPlayer, { color: colors.partnerA }]}>{nameA}</Text>
              <Text style={[styles.resultMetrics, { color: colors.textPrimary }]}>
                {formatKm(guessA?.distance_km)} · +{guessA?.points ?? 0} pts
              </Text>
            </View>
            <View style={styles.resultRow}>
              <Text style={[styles.resultPlayer, { color: colors.partnerB }]}>{nameB}</Text>
              <Text style={[styles.resultMetrics, { color: colors.textPrimary }]}>
                {formatKm(guessB?.distance_km)} · +{guessB?.points ?? 0} pts
              </Text>
            </View>
          </View>

          {isRoundResult && status === 'active' ? (
            <Pressable
              onPress={handleNextRound}
              disabled={busy}
              style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
            >
              <Text style={styles.primaryBtnText}>
                {state.current_round < state.rounds_total
                  ? 'Próxima rodada'
                  : 'Encerrar partida'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Mapa Mundi Interativo (Papel e Tinta) */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.cardHeaderRow}>
          <View style={styles.cardHeaderLeft}>
            <MapPin size={15} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
            <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
              {isGuessing
                ? hasGuessed
                  ? 'PALPITE ENVIADO · AGUARDANDO PARCEIRO'
                  : 'TOQUE NO MAPA PARA MARCAR SEU PALPITE'
                : 'DISTÂNCIAS NO MAPA'}
            </Text>
          </View>
          {isGuessing && cur.partner_guessed && !hasGuessed ? (
            <Text style={[styles.partnerDoneTag, { color: colors.accent }]}>
              Parceiro já marcou
            </Text>
          ) : null}
        </View>

        <Pressable
          onPress={handleMapPress}
          onLayout={handleMapLayout}
          style={[styles.mapWrap, { borderColor: colors.border }]}
        >
          <Svg width="100%" height="100%" viewBox="0 0 360 180" preserveAspectRatio="none">
            <Rect x={0} y={0} width={360} height={180} fill="#F3EFE6" />
            {/* Grade de paralelos e meridianos */}
            <G stroke="#E2DBD0" strokeWidth={0.5}>
              <Line x1={0} y1={90} x2={360} y2={90} strokeDasharray="2,2" />
              <Line x1={0} y1={66.5} x2={360} y2={66.5} />
              <Line x1={0} y1={113.5} x2={360} y2={113.5} />
              <Line x1={60} y1={0} x2={60} y2={180} />
              <Line x1={120} y1={0} x2={120} y2={180} />
              <Line x1={180} y1={0} x2={180} y2={180} />
              <Line x1={240} y1={0} x2={240} y2={180} />
              <Line x1={300} y1={0} x2={300} y2={180} />
            </G>
            {/* Continentes */}
            <G fill="#E4DDD0" stroke="#BFB5A4" strokeWidth={0.6}>
              {CONTINENT_POLYGONS.map((pts, idx) => (
                <Polygon key={idx} points={pts} />
              ))}
            </G>

            {/* Linhas de distância e pinos quando revelado */}
            {targetSvg && guessASvg ? (
              <Line
                x1={guessASvg.x}
                y1={guessASvg.y}
                x2={targetSvg.x}
                y2={targetSvg.y}
                stroke={colors.partnerA}
                strokeWidth={1.1}
                strokeDasharray="3,2"
              />
            ) : null}
            {targetSvg && guessBSvg ? (
              <Line
                x1={guessBSvg.x}
                y1={guessBSvg.y}
                x2={targetSvg.x}
                y2={targetSvg.y}
                stroke={colors.partnerB}
                strokeWidth={1.1}
                strokeDasharray="3,2"
              />
            ) : null}

            {/* Pino do alvo (terracota) */}
            {targetSvg ? (
              <G>
                <Circle cx={targetSvg.x} cy={targetSvg.y} r={5.2} fill={colors.accent} opacity={0.22} />
                <Circle cx={targetSvg.x} cy={targetSvg.y} r={3} fill={colors.accent} stroke="#FFFDFA" strokeWidth={0.9} />
              </G>
            ) : null}

            {/* Pinos revelados de ambos */}
            {targetSvg && guessASvg ? (
              <Circle cx={guessASvg.x} cy={guessASvg.y} r={2.8} fill={colors.partnerA} stroke="#FFFDFA" strokeWidth={0.8} />
            ) : null}
            {targetSvg && guessBSvg ? (
              <Circle cx={guessBSvg.x} cy={guessBSvg.y} r={2.8} fill={colors.partnerB} stroke="#FFFDFA" strokeWidth={0.8} />
            ) : null}

            {/* Pino em rascunho ou já enviado durante fase guessing */}
            {!targetSvg && activePinSvg ? (
              <G>
                <Circle cx={activePinSvg.x} cy={activePinSvg.y} r={5} fill={myColor} opacity={0.2} />
                <Circle cx={activePinSvg.x} cy={activePinSvg.y} r={2.8} fill={myColor} stroke="#FFFDFA" strokeWidth={0.9} />
              </G>
            ) : null}
          </Svg>
        </Pressable>

        {isGuessing && !hasGuessed ? (
          <View style={styles.confirmRow}>
            <Text style={[styles.coordText, { color: colors.textSecondary }]}>
              {draftPin
                ? `${draftPin.lat.toFixed(2)}°, ${draftPin.lng.toFixed(2)}°`
                : 'Nenhum ponto marcado'}
            </Text>
            <Pressable
              onPress={handleConfirmGuess}
              disabled={!draftPin || busy}
              style={[
                styles.confirmBtn,
                {
                  backgroundColor: draftPin ? colors.accent : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.confirmBtnText,
                  { color: draftPin ? '#FFFDFA' : colors.textSecondary },
                ]}
              >
                Confirmar palpite
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* Histórico de rodadas */}
      {state.history.length > 0 ? (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
            RODADAS ANTERIORES
          </Text>
          {state.history.map((item) => {
            const ga = item.guesses[state.partner_a_id];
            const gb = item.guesses[state.partner_b_id];
            return (
              <View
                key={item.round_number}
                style={[styles.histRow, { borderTopColor: colors.border }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.histTitle, { color: colors.textPrimary }]}>
                    {item.round_number}. {item.city}, {item.country}
                  </Text>
                  <Text style={[styles.histSub, { color: colors.textSecondary }]}>
                    {item.name}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[styles.histPts, { color: colors.partnerA }]}>
                    {nameA}: +{ga?.points ?? 0}
                  </Text>
                  <Text style={[styles.histPts, { color: colors.partnerB }]}>
                    {nameB}: +{gb?.points ?? 0}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {status === 'active' ? (
        <Pressable
          onPress={onResign}
          disabled={busy}
          style={[styles.resignBtn, { borderColor: colors.border }]}
        >
          <Text style={[styles.resignText, { color: colors.textSecondary }]}>
            Desistir da partida
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    gap: SPACING.sm,
  },
  scoreBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: RADII.card,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  scoreCol: {
    flex: 1,
  },
  scoreName: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
  },
  scoreVal: {
    fontFamily: FONTS.monoRegular,
    fontSize: 16,
  },
  roundBadge: {
    paddingHorizontal: SPACING.sm,
  },
  roundText: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
    letterSpacing: 0.6,
  },
  card: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.xs,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  sectionLabel: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
    letterSpacing: 0.6,
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  smallBtnText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 11,
  },
  iframeWrap: {
    borderWidth: 1,
    borderRadius: RADII.image,
    overflow: 'hidden',
  },
  mobileSatBox: {
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: SPACING.md,
    alignItems: 'center',
    gap: 6,
  },
  mobileSatTitle: {
    fontFamily: FONTS.serifMedium,
    fontSize: 15,
    textAlign: 'center',
  },
  mobileSatSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  cluesBox: {
    borderTopWidth: 1,
    paddingTop: SPACING.sm,
    gap: 6,
  },
  clueText: {
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 18,
  },
  clueTextSecondary: {
    fontFamily: FONTS.serifRegular,
    fontSize: 14,
    lineHeight: 20,
  },
  clueBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 2,
  },
  clueBtnText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
  },
  resultCard: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  resultTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  resultPlace: {
    fontFamily: FONTS.serifMedium,
    fontSize: 18,
  },
  resultCity: {
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    marginTop: 2,
  },
  resultRows: {
    borderTopWidth: 1,
    paddingTop: SPACING.sm,
    gap: 4,
  },
  resultRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  resultPlayer: {
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
  },
  resultMetrics: {
    fontFamily: FONTS.monoRegular,
    fontSize: 12,
  },
  primaryBtn: {
    borderRadius: RADII.control,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
    color: '#FFFDFA',
  },
  partnerDoneTag: {
    fontFamily: FONTS.monoRegular,
    fontSize: 10,
  },
  mapWrap: {
    width: '100%',
    aspectRatio: 2,
    borderWidth: 1,
    borderRadius: RADII.image,
    overflow: 'hidden',
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  coordText: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
  },
  confirmBtn: {
    borderRadius: RADII.control,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  confirmBtnText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
  },
  histRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: SPACING.xs,
    gap: SPACING.sm,
  },
  histTitle: {
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
  },
  histSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
  },
  histPts: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
  },
  resignBtn: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingVertical: 9,
    alignItems: 'center',
  },
  resignText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
  },
});
