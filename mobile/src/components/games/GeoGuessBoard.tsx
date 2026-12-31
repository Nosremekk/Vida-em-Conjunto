import React, { useEffect, useMemo, useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Check,
  Compass,
  ExternalLink,
  HelpCircle,
  MapPin,
  Search,
  Send,
  Shuffle,
  X,
} from 'lucide-react-native';

import { api } from '../../api/client';
import { useTheme } from '../../theme/ThemeContext';
import { FONTS, ICON_STROKE_WIDTH, RADII, SPACING } from '../../theme/tokens';

interface GeoPlace {
  name: string;
  lat: number | null;
  lng: number | null;
  note?: string | null;
}

interface GeoQuestion {
  q: string;
  answer: 'sim' | 'nao' | null;
  note: string | null;
}

interface GeoGuessItem {
  text: string;
  status: 'pending' | 'correct' | 'wrong';
}

interface GeoCurrentRound {
  round_number: number;
  setter_id: string;
  guesser_id: string;
  place: GeoPlace | null;
  place_set: boolean;
  questions: GeoQuestion[];
  guesses: GeoGuessItem[];
  won: boolean | null;
}

interface GeoHistoryItem {
  round_number: number;
  setter_id: string;
  guesser_id: string;
  place: GeoPlace | null;
  won: boolean | null;
  guesses_used: number;
  questions_count: number;
}

interface GeoGuessState {
  rounds_total: number;
  current_round: number;
  phase: 'picking' | 'playing' | 'round_result' | 'finished';
  partner_a_id: string;
  partner_b_id: string;
  setter_id: string;
  guesser_id: string;
  max_guesses: number;
  guesses_remaining: number;
  scores: Record<string, number>;
  current: GeoCurrentRound;
  history: GeoHistoryItem[];
}

interface SearchPlaceResult {
  name: string;
  display_name: string;
  lat: number;
  lng: number;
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

const ANSWER_LABELS: Record<'sim' | 'nao', string> = {
  sim: 'SIM',
  nao: 'NÃO',
};

function buildGoogleMapsUrl(place: GeoPlace | null): string {
  if (!place) return 'https://www.google.com/maps';
  if (place.lat != null && place.lng != null) {
    return `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.name)}`;
}

function buildInteractivePickerHtml(lat: number | null, lng: number | null): string {
  const initLat = lat ?? 15;
  const initLng = lng ?? 0;
  const initZoom = lat != null && lng != null ? 13 : 2;
  const hasMarker = lat != null && lng != null ? 'true' : 'false';
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html, body, #map { margin:0; padding:0; width:100%; height:100%; background:#EFEAE0; font-family: sans-serif; }
  .hint-bar {
    position: absolute; bottom: 8px; left: 8px; z-index: 1000;
    background: rgba(255,253,250,0.94); border: 1px solid #E2DBD0;
    padding: 4px 8px; border-radius: 3px; font-size: 11px; color: #1F1E1C;
  }
</style>
</head>
<body>
<div id="map"></div>
<div class="hint-bar">Arraste, dê zoom e clique em qualquer lugar do mapa para selecionar</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var map = L.map('map').setView([${initLat}, ${initLng}], ${initZoom});
  var streets = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap'
  });
  var satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 18,
    attribution: 'Tiles &copy; Esri'
  });
  streets.addTo(map);
  L.control.layers({ 'Mapa': streets, 'Satélite': satellite }, null, { position: 'topright' }).addTo(map);

  var marker = null;
  if (${hasMarker}) {
    marker = L.marker([${initLat}, ${initLng}]).addTo(map);
  }

  map.on('click', function(e) {
    var la = Number(e.latlng.lat.toFixed(5));
    var ln = Number(e.latlng.lng.toFixed(5));
    if (marker) { marker.setLatLng([la, ln]); }
    else { marker = L.marker([la, ln]).addTo(map); }
    window.parent.postMessage({ type: 'diario-map-pick', lat: la, lng: ln }, '*');
    fetch('https://nominatim.openstreetmap.org/reverse?format=json&accept-language=pt-BR&lat=' + la + '&lon=' + ln)
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (data && data.display_name) {
          var parts = data.display_name.split(',').map(function(s) { return s.trim(); });
          var nice = data.name || parts.slice(0, 2).join(', ');
          window.parent.postMessage({ type: 'diario-map-pick', lat: la, lng: ln, name: nice }, '*');
        }
      })
      .catch(function() {});
  });
</script>
</body>
</html>`;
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

  // Picking state (setter)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchPlaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [placeName, setPlaceName] = useState('');
  const [placeCoords, setPlaceCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [mapKey, setMapKey] = useState(0);

  // Playing state (guesser & setter)
  const [questionText, setQuestionText] = useState('');
  const [guessText, setGuessText] = useState('');

  const isSetter = currentUserId === state.setter_id;
  const isGuesser = currentUserId === state.guesser_id;
  const cur = state.current;

  const nameA = partnerNames[state.partner_a_id] || 'Jogador 1';
  const nameB = partnerNames[state.partner_b_id] || 'Jogador 2';
  const setterName = partnerNames[state.setter_id] || 'Parceiro';
  const guesserName = partnerNames[state.guesser_id] || 'Parceiro';
  const scoreA = state.scores[state.partner_a_id] ?? 0;
  const scoreB = state.scores[state.partner_b_id] ?? 0;

  // Limpa inputs locais sempre que a rodada muda (inclusive via WS pelo parceiro)
  useEffect(() => {
    setPlaceName('');
    setPlaceCoords(null);
    setSearchQuery('');
    setSearchResults([]);
    setQuestionText('');
    setGuessText('');
    setMapKey((k) => k + 1);
  }, [state.current_round]);

  // Escuta cliques no iframe do mapa interativo na Web
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const handler = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        lat?: number;
        lng?: number;
        name?: string;
      } | null;
      if (!data || data.type !== 'diario-map-pick') return;
      if (typeof data.lat === 'number' && typeof data.lng === 'number') {
        setPlaceCoords({ lat: data.lat, lng: data.lng });
      }
      if (typeof data.name === 'string' && data.name.trim()) {
        setPlaceName(data.name.trim());
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  const pickerHtml = useMemo(
    () => buildInteractivePickerHtml(placeCoords?.lat ?? null, placeCoords?.lng ?? null),
    // Só recria o iframe quando o usuário busca/seleciona um resultado ou pede aleatório (mapKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapKey],
  );

  const revealEmbedUrl = useMemo(() => {
    if (!cur.place) return null;
    if (cur.place.lat != null && cur.place.lng != null) {
      return `https://maps.google.com/maps?q=${cur.place.lat},${cur.place.lng}&z=14&ie=UTF8&output=embed`;
    }
    return `https://maps.google.com/maps?q=${encodeURIComponent(cur.place.name)}&z=13&ie=UTF8&output=embed`;
  }, [cur.place]);

  const handleSearchPlaces = async () => {
    const q = searchQuery.trim();
    if (q.length < 2) return;
    setSearching(true);
    try {
      const res = await api.searchGeoGuessPlaces(q);
      setSearchResults(res);
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handlePickRandom = async () => {
    try {
      const rnd = await api.getRandomGeoGuessPlace();
      setPlaceName(rnd.name);
      setPlaceCoords({ lat: rnd.lat, lng: rnd.lng });
      setSearchResults([]);
      setMapKey((k) => k + 1);
    } catch {
      // ignore
    }
  };

  const handleSelectSearchResult = (item: SearchPlaceResult) => {
    setPlaceName(item.name);
    setPlaceCoords({ lat: item.lat, lng: item.lng });
    setSearchResults([]);
    setMapKey((k) => k + 1);
  };

  const handleConfirmPlace = async () => {
    if (!placeName.trim() || busy) return;
    await onMove({
      action: 'pick_place',
      name: placeName.trim(),
      lat: placeCoords?.lat ?? null,
      lng: placeCoords?.lng ?? null,
    });
    setPlaceName('');
    setPlaceCoords(null);
    setSearchQuery('');
    setSearchResults([]);
  };

  const handleAsk = async () => {
    if (!questionText.trim() || busy) return;
    const q = questionText.trim();
    setQuestionText('');
    await onMove({ action: 'ask', question: q });
  };

  const handleAnswer = async (qIdx: number, answer: 'sim' | 'nao') => {
    if (busy) return;
    await onMove({ action: 'answer', question_index: qIdx, answer });
  };

  const handleGuess = async () => {
    if (!guessText.trim() || busy) return;
    const g = guessText.trim();
    setGuessText('');
    await onMove({ action: 'guess', guess: g });
  };

  const handleJudge = async (gIdx: number, correct: boolean) => {
    if (busy) return;
    await onMove({ action: 'judge_guess', guess_index: gIdx, correct });
  };

  const handleNextRound = async () => {
    if (busy) return;
    setPlaceName('');
    setPlaceCoords(null);
    setSearchQuery('');
    setSearchResults([]);
    setMapKey((k) => k + 1);
    await onMove({ action: 'next_round' });
  };

  const pendingGuessIdx = cur.guesses.findIndex((g) => g.status === 'pending');

  return (
    <View style={styles.root}>
      {/* Placar e rodada */}
      <View style={[styles.scoreBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.scoreCol}>
          <Text style={[styles.scoreName, { color: colors.partnerA }]}>{nameA}</Text>
          <Text style={[styles.scoreVal, { color: colors.textPrimary }]}>{scoreA}</Text>
        </View>
        <View style={styles.roundBadge}>
          <Text style={[styles.roundText, { color: colors.textSecondary }]}>
            RODADA {state.current_round}/{state.rounds_total}
          </Text>
          <Text style={[styles.roleText, { color: colors.textMuted }]}>
            {setterName} escolhe
          </Text>
        </View>
        <View style={[styles.scoreCol, { alignItems: 'flex-end' }]}>
          <Text style={[styles.scoreName, { color: colors.partnerB }]}>{nameB}</Text>
          <Text style={[styles.scoreVal, { color: colors.textPrimary }]}>{scoreB}</Text>
        </View>
      </View>

      {/* FASE 1: ESCOLHENDO O LUGAR */}
      {state.phase === 'picking' && status === 'active' ? (
        isSetter ? (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardHeaderLeft}>
                <MapPin size={15} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
                <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                  ESCOLHA UM LUGAR SECRETO
                </Text>
              </View>
              <View style={styles.headerBtnGroup}>
                <Pressable
                  onPress={() => void handlePickRandom()}
                  style={[styles.smallBtn, { borderColor: colors.border }]}
                >
                  <Shuffle size={12} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
                  <Text style={[styles.smallBtnText, { color: colors.textSecondary }]}>
                    Aleatório
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void Linking.openURL('https://www.google.com/maps').catch(() => {})}
                  style={[styles.smallBtn, { borderColor: colors.border }]}
                >
                  <ExternalLink size={12} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
                  <Text style={[styles.smallBtnText, { color: colors.textSecondary }]}>
                    Google Maps
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Busca de lugar */}
            <View style={styles.inputRow}>
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                onSubmitEditing={() => void handleSearchPlaces()}
                placeholder="Pesquisar lugar no mapa..."
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.textInput,
                  { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.bg },
                ]}
              />
              <Pressable
                onPress={() => void handleSearchPlaces()}
                disabled={searching}
                style={[styles.iconActionBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
              >
                <Search size={15} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
              </Pressable>
            </View>

            {searchResults.length > 0 ? (
              <View style={[styles.resultsList, { borderColor: colors.border, backgroundColor: colors.bg }]}>
                {searchResults.map((item, idx) => (
                  <Pressable
                    key={`${item.lat}-${item.lng}-${idx}`}
                    onPress={() => handleSelectSearchResult(item)}
                    style={[
                      styles.resultItem,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.resultItemTitle, { color: colors.textPrimary }]}>
                      {item.name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[styles.resultItemSub, { color: colors.textSecondary }]}
                    >
                      {item.display_name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {/* Mapa interativo embutido na Web */}
            {Platform.OS === 'web' ? (
              <View style={[styles.iframeWrap, { borderColor: colors.border }]}>
                {React.createElement('iframe', {
                  key: `picker-${mapKey}`,
                  srcDoc: pickerHtml,
                  title: 'Mapa interativo para escolher lugar',
                  style: {
                    width: '100%',
                    height: 270,
                    border: 'none',
                    display: 'block',
                  },
                })}
              </View>
            ) : null}

            {/* Nome confirmado do lugar */}
            <View style={{ gap: 6 }}>
              <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                LUGAR ESCOLHIDO (OCULTO PARA {guesserName.toUpperCase()})
              </Text>
              <TextInput
                value={placeName}
                onChangeText={setPlaceName}
                placeholder="Nome do lugar..."
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.textInput,
                  { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.bg },
                ]}
              />
              {placeCoords ? (
                <Text style={[styles.coordText, { color: colors.textMuted }]}>
                  {placeCoords.lat.toFixed(4)}°, {placeCoords.lng.toFixed(4)}°
                </Text>
              ) : null}
            </View>

            <Pressable
              onPress={() => void handleConfirmPlace()}
              disabled={!placeName.trim() || busy}
              style={[
                styles.primaryBtn,
                { backgroundColor: placeName.trim() ? colors.accent : colors.border },
              ]}
            >
              <Text
                style={[
                  styles.primaryBtnText,
                  { color: placeName.trim() ? colors.onAccent : colors.textSecondary },
                ]}
              >
                Confirmar lugar secreto
              </Text>
            </Pressable>
          </View>
        ) : (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.waitBox}>
              <Compass size={22} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
              <Text style={[styles.waitTitle, { color: colors.textPrimary }]}>
                {setterName} está escolhendo um lugar no mapa
              </Text>
              <Text style={[styles.waitSub, { color: colors.textSecondary }]}>
                Assim que confirmar, você poderá fazer perguntas e terá {state.max_guesses} chutes.
              </Text>
            </View>
          </View>
        )
      ) : null}

      {/* FASE 2: PERGUNTAS E 3 CHUTES */}
      {state.phase === 'playing' && status === 'active' ? (
        <>
          {/* Barra de contexto da rodada */}
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {isSetter && cur.place ? (
              <View style={styles.cardHeaderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                    SEU LUGAR SECRETO
                  </Text>
                  <Text style={[styles.secretPlaceTitle, { color: colors.textPrimary }]}>
                    {cur.place.name}
                  </Text>
                </View>
                <Pressable
                  onPress={() => void Linking.openURL(buildGoogleMapsUrl(cur.place)).catch(() => {})}
                  style={[styles.smallBtn, { borderColor: colors.border }]}
                >
                  <ExternalLink size={12} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
                  <Text style={[styles.smallBtnText, { color: colors.accent }]}>Ver no Maps</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.cardHeaderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sectionLabel, { color: colors.accent }]}>
                    CHUTES RESTANTES: {state.guesses_remaining}/{state.max_guesses}
                  </Text>
                  <Text style={[styles.waitSub, { color: colors.textSecondary, marginTop: 2 }]}>
                    Faça perguntas para {setterName} ou arrisque um chute.
                  </Text>
                </View>
                <Pressable
                  onPress={() => void Linking.openURL('https://www.google.com/maps').catch(() => {})}
                  style={[styles.smallBtn, { borderColor: colors.border }]}
                >
                  <ExternalLink size={12} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
                  <Text style={[styles.smallBtnText, { color: colors.textSecondary }]}>
                    Abrir Maps
                  </Text>
                </Pressable>
              </View>
            )}
          </View>

          {/* Chute pendente aguardando julgamento do setter */}
          {pendingGuessIdx >= 0 && isSetter ? (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.accent },
              ]}
            >
              <Text style={[styles.sectionLabel, { color: colors.accent }]}>
                CHUTE {pendingGuessIdx + 1}/{state.max_guesses} DE {guesserName.toUpperCase()}
              </Text>
              <Text style={[styles.pendingGuessText, { color: colors.textPrimary }]}>
                “{cur.guesses[pendingGuessIdx].text}”
              </Text>
              <View style={styles.judgeRow}>
                <Pressable
                  onPress={() => void handleJudge(pendingGuessIdx, true)}
                  disabled={busy}
                  style={[styles.judgeBtn, { backgroundColor: colors.success, flex: 1 }]}
                >
                  <Check size={14} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />
                  <Text style={styles.primaryBtnText}>Acertou</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleJudge(pendingGuessIdx, false)}
                  disabled={busy}
                  style={[
                    styles.judgeBtn,
                    { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, flex: 1 },
                  ]}
                >
                  <X size={14} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
                  <Text style={[styles.judgeBtnSecondaryText, { color: colors.textPrimary }]}>
                    Errou
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* Controles do adivinhador: Perguntar e Chutar */}
          {isGuesser ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                FAZER PERGUNTA
              </Text>
              <View style={styles.inputRow}>
                <TextInput
                  value={questionText}
                  onChangeText={setQuestionText}
                  onSubmitEditing={() => void handleAsk()}
                  placeholder="Escreva uma pergunta..."
                  placeholderTextColor={colors.textMuted}
                  style={[
                    styles.textInput,
                    { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.bg },
                  ]}
                />
                <Pressable
                  onPress={() => void handleAsk()}
                  disabled={!questionText.trim() || busy}
                  style={[
                    styles.iconActionBtn,
                    { borderColor: colors.border, backgroundColor: colors.surface },
                  ]}
                >
                  <Send size={15} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
                </Pressable>
              </View>

              <View style={[styles.divider, { backgroundColor: colors.border }]} />

              <Text style={[styles.sectionLabel, { color: colors.accent }]}>
                ARRISCAR CHUTE ({state.guesses_remaining} RESTANTE{state.guesses_remaining === 1 ? '' : 'S'})
              </Text>
              <View style={styles.inputRow}>
                <TextInput
                  value={guessText}
                  onChangeText={setGuessText}
                  onSubmitEditing={() => void handleGuess()}
                  editable={pendingGuessIdx < 0 && state.guesses_remaining > 0}
                  placeholder={
                    pendingGuessIdx >= 0
                      ? 'Aguardando confirmação do chute...'
                      : 'Qual é o lugar?'
                  }
                  placeholderTextColor={colors.textMuted}
                  style={[
                    styles.textInput,
                    { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.bg },
                  ]}
                />
                <Pressable
                  onPress={() => void handleGuess()}
                  disabled={!guessText.trim() || pendingGuessIdx >= 0 || state.guesses_remaining <= 0 || busy}
                  style={[
                    styles.guessSubmitBtn,
                    {
                      backgroundColor:
                        guessText.trim() && pendingGuessIdx < 0 && state.guesses_remaining > 0
                          ? colors.accent
                          : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.smallBtnText,
                      {
                        color:
                          guessText.trim() && pendingGuessIdx < 0 && state.guesses_remaining > 0
                            ? colors.onAccent
                            : colors.textSecondary,
                      },
                    ]}
                  >
                    Chutar
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* Lista de Perguntas e Respostas */}
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.cardHeaderLeft}>
              <HelpCircle size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
              <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                PERGUNTAS ({cur.questions.length})
              </Text>
            </View>

            {cur.questions.length === 0 ? (
              <Text style={[styles.emptySmall, { color: colors.textMuted }]}>
                Nenhuma pergunta feita ainda.
              </Text>
            ) : (
              cur.questions.map((item, idx) => (
                <View
                  key={idx}
                  style={[styles.qaRow, { borderTopColor: colors.border }]}
                >
                  <Text style={[styles.qaQuestion, { color: colors.textPrimary }]}>
                    {idx + 1}. {item.q}
                  </Text>
                  {item.answer ? (
                    <View style={styles.answerPillWrap}>
                      <Text
                        style={[
                          styles.answerBadge,
                          {
                            color: item.answer === 'sim' ? colors.success : colors.danger,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        {ANSWER_LABELS[item.answer]}
                      </Text>
                    </View>
                  ) : isSetter ? (
                    <View style={styles.answerBtnsRow}>
                      {(['sim', 'nao'] as const).map((ans) => (
                        <Pressable
                          key={ans}
                          onPress={() => void handleAnswer(idx, ans)}
                          disabled={busy}
                          style={[styles.ansBtn, { borderColor: colors.border, backgroundColor: colors.bg }]}
                        >
                          <Text style={[styles.ansBtnText, { color: colors.textPrimary }]}>
                            {ANSWER_LABELS[ans]}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : (
                    <Text style={[styles.waitingTag, { color: colors.textMuted }]}>
                      AGUARDANDO RESPOSTA
                    </Text>
                  )}
                </View>
              ))
            )}
          </View>

          {/* Chutes já feitos */}
          {cur.guesses.length > 0 ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                CHUTES ({cur.guesses.length}/{state.max_guesses})
              </Text>
              {cur.guesses.map((g, idx) => (
                <View key={idx} style={[styles.guessRow, { borderTopColor: colors.border }]}>
                  <Text style={[styles.guessRowText, { color: colors.textPrimary }]}>
                    {idx + 1}. {g.text}
                  </Text>
                  <Text
                    style={[
                      styles.guessStatus,
                      {
                        color:
                          g.status === 'correct'
                            ? colors.success
                            : g.status === 'wrong'
                              ? colors.danger
                              : colors.accent,
                      },
                    ]}
                  >
                    {g.status === 'correct'
                      ? 'ACERTOU'
                      : g.status === 'wrong'
                        ? 'ERROU'
                        : 'AVALIANDO'}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </>
      ) : null}

      {/* FASE 3: REVELAÇÃO DA RODADA */}
      {(state.phase === 'round_result' || state.phase === 'finished') && cur.place ? (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.accent }]}>
          <View style={styles.cardHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.sectionLabel,
                  { color: cur.won ? colors.success : colors.accent },
                ]}
              >
                {cur.won
                  ? `${guesserName.toUpperCase()} ACERTOU EM ${cur.guesses.length} CHUTE${cur.guesses.length === 1 ? '' : 'S'}`
                  : `${guesserName.toUpperCase()} USOU OS ${state.max_guesses} CHUTES`}
              </Text>
              <Text style={[styles.revealPlace, { color: colors.textPrimary }]}>
                {cur.place.name}
              </Text>
            </View>
            <Pressable
              onPress={() => Linking.openURL(buildGoogleMapsUrl(cur.place))}
              style={[styles.smallBtn, { borderColor: colors.border }]}
            >
              <ExternalLink size={12} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
              <Text style={[styles.smallBtnText, { color: colors.accent }]}>Google Maps</Text>
            </Pressable>
          </View>

          {Platform.OS === 'web' && revealEmbedUrl ? (
            <View style={[styles.iframeWrap, { borderColor: colors.border }]}>
              {React.createElement('iframe', {
                key: `reveal-${state.current_round}-${cur.place.name}`,
                src: revealEmbedUrl,
                title: cur.place.name,
                loading: 'lazy',
                style: { width: '100%', height: 220, border: 'none', display: 'block' },
              })}
            </View>
          ) : null}

          {state.phase === 'round_result' && status === 'active' ? (
            <Pressable
              onPress={() => void handleNextRound()}
              disabled={busy}
              style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
            >
              <Text style={styles.primaryBtnText}>
                {state.current_round < state.rounds_total
                  ? 'Próxima rodada (inverter papéis)'
                  : 'Encerrar partida'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Histórico de rodadas */}
      {state.history.length > 0 ? (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
            RODADAS ANTERIORES
          </Text>
          {state.history.map((h) => (
            <View key={h.round_number} style={[styles.histRow, { borderTopColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.histTitle, { color: colors.textPrimary }]}>
                  {h.round_number}. {h.place?.name ?? '—'}
                </Text>
                <Text style={[styles.histSub, { color: colors.textSecondary }]}>
                  {partnerNames[h.guesser_id] || 'Parceiro'} · {h.questions_count} pergunta(s) ·{' '}
                  {h.guesses_used} chute(s)
                </Text>
              </View>
              <Text
                style={[
                  styles.guessStatus,
                  { color: h.won ? colors.success : colors.textMuted },
                ]}
              >
                {h.won ? 'ACERTOU' : 'NÃO ACERTOU'}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {status === 'active' ? (
        <Pressable
          onPress={() => void onResign()}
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
    fontSize: 18,
  },
  roundBadge: {
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
  },
  roundText: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
    letterSpacing: 0.6,
  },
  roleText: {
    fontFamily: FONTS.sansRegular,
    fontSize: 11,
    marginTop: 2,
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
    flexWrap: 'wrap',
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerBtnGroup: {
    flexDirection: 'row',
    gap: 6,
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
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  textInput: {
    flex: 1,
    height: 38,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
  },
  iconActionBtn: {
    width: 38,
    height: 38,
    borderWidth: 1,
    borderRadius: RADII.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guessSubmitBtn: {
    height: 38,
    borderRadius: RADII.control,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultsList: {
    borderWidth: 1,
    borderRadius: RADII.control,
    overflow: 'hidden',
  },
  resultItem: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  resultItemTitle: {
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
  },
  resultItemSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 11,
    marginTop: 1,
  },
  iframeWrap: {
    borderWidth: 1,
    borderRadius: RADII.image,
    overflow: 'hidden',
  },
  coordText: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
  },
  primaryBtn: {
    borderRadius: RADII.control,
    paddingVertical: 10,
    alignItems: 'center',
  },
  primaryBtnText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
    color: '#FFFDFA',
  },
  waitBox: {
    alignItems: 'center',
    paddingVertical: SPACING.md,
    gap: 6,
  },
  waitTitle: {
    fontFamily: FONTS.serifMedium,
    fontSize: 16,
    textAlign: 'center',
  },
  waitSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  secretPlaceTitle: {
    fontFamily: FONTS.serifMedium,
    fontSize: 18,
    marginTop: 2,
  },
  pendingGuessText: {
    fontFamily: FONTS.serifMedium,
    fontSize: 17,
  },
  judgeRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  judgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: RADII.control,
    paddingVertical: 9,
  },
  judgeBtnSecondaryText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
  },
  divider: {
    height: 1,
    marginVertical: 2,
  },
  emptySmall: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
  },
  qaRow: {
    borderTopWidth: 1,
    paddingTop: SPACING.xs,
    gap: 6,
  },
  qaQuestion: {
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 19,
  },
  answerPillWrap: {
    flexDirection: 'row',
  },
  answerBadge: {
    fontFamily: FONTS.monoRegular,
    fontSize: 10,
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  answerBtnsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  ansBtn: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  ansBtnText: {
    fontFamily: FONTS.monoRegular,
    fontSize: 10,
  },
  waitingTag: {
    fontFamily: FONTS.monoRegular,
    fontSize: 10,
  },
  guessRow: {
    borderTopWidth: 1,
    paddingTop: SPACING.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  guessRowText: {
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    flex: 1,
  },
  guessStatus: {
    fontFamily: FONTS.monoRegular,
    fontSize: 10,
  },
  revealPlace: {
    fontFamily: FONTS.serifMedium,
    fontSize: 20,
    marginTop: 2,
  },
  histRow: {
    borderTopWidth: 1,
    paddingTop: SPACING.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  histTitle: {
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
  },
  histSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 11,
    marginTop: 1,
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
