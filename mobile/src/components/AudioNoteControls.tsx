import { Mic, Pause, Play, Square, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { api } from '../api/client';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';

export interface RecordedAudio {
  uri: string;
  mimeType: string;
  durationSec: number;
  base64?: string | null;
}

export interface AudioRecorderProps {
  onRecorded: (audio: RecordedAudio) => void;
  onClear?: () => void;
  maxSeconds?: number;
  disabled?: boolean;
}

export interface AudioPlayerProps {
  path: string;
  durationSec?: number | null;
}

interface ExpoAudioModule {
  Audio: {
    requestPermissionsAsync: () => Promise<{ granted: boolean }>;
    setAudioModeAsync: (mode: Record<string, unknown>) => Promise<void>;
    RecordingOptionsPresets: {
      HIGH_QUALITY: Record<string, unknown>;
    };
    Recording: {
      createAsync: (options: Record<string, unknown>) => Promise<{
        recording: ExpoRecordingInstance;
      }>;
    };
    Sound: {
      createAsync: (
        source: { uri: string; headers?: Record<string, string> },
        initialStatus?: Record<string, unknown>,
        onStatusUpdate?: (status: ExpoPlaybackStatus) => void,
      ) => Promise<{ sound: ExpoSoundInstance }>;
    };
  };
}

interface ExpoRecordingInstance {
  stopAndUnloadAsync: () => Promise<void>;
  getURI: () => string | null;
}

interface ExpoSoundInstance {
  playAsync: () => Promise<void>;
  pauseAsync: () => Promise<void>;
  replayAsync: () => Promise<void>;
  unloadAsync: () => Promise<void>;
}

interface ExpoPlaybackStatus {
  isLoaded: boolean;
  isPlaying?: boolean;
  didJustFinish?: boolean;
  positionMillis?: number;
  durationMillis?: number;
}

function getExpoAudio(): ExpoAudioModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-av') as ExpoAudioModule;
    return mod?.Audio ? mod : null;
  } catch {
    return null;
  }
}

async function readNativeBase64(uri: string): Promise<string | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require('expo-file-system') as {
      readAsStringAsync: (u: string, opts: { encoding: string }) => Promise<string>;
      EncodingType: { Base64: string };
    };
    return await fs.readAsStringAsync(uri, { encoding: fs.EncodingType.Base64 });
  } catch {
    return null;
  }
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function pickWebMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return '';
}

function inferNativeAudioMime(uri: string): string {
  const lower = uri.toLowerCase();
  if (lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.mp4')) return 'audio/mp4';
  return 'audio/m4a';
}

function isLocalUri(path: string): boolean {
  return (
    path.startsWith('blob:') ||
    path.startsWith('file:') ||
    path.startsWith('data:') ||
    path.startsWith('content:')
  );
}

export function AudioRecorder({
  onRecorded,
  onClear,
  maxSeconds = 60,
  disabled = false,
}: AudioRecorderProps) {
  const { colors } = useTheme();
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recorded, setRecorded] = useState<RecordedAudio | null>(null);
  const [error, setError] = useState<string | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef<number>(0);
  const stoppingRef = useRef<boolean>(false);

  // Web refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const webChunksRef = useRef<Blob[]>([]);
  const ownedBlobUrlRef = useRef<string | null>(null);

  // Native ref
  const nativeRecordingRef = useRef<ExpoRecordingInstance | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const releaseWebResources = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    webChunksRef.current = [];
  }, []);

  const revokeOwnedBlobUrl = useCallback(() => {
    if (Platform.OS === 'web' && ownedBlobUrlRef.current) {
      URL.revokeObjectURL(ownedBlobUrlRef.current);
      ownedBlobUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimer();
      const mr = mediaRecorderRef.current;
      if (mr && mr.state !== 'inactive') {
        try {
          mr.stop();
        } catch {
          // Ignora erro no unmount
        }
      }
      releaseWebResources();
      if (nativeRecordingRef.current) {
        const rec = nativeRecordingRef.current;
        nativeRecordingRef.current = null;
        void rec.stopAndUnloadAsync().catch(() => undefined);
      }
      revokeOwnedBlobUrl();
    };
  }, [clearTimer, releaseWebResources, revokeOwnedBlobUrl]);

  const stopRecording = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    clearTimer();

    try {
      const durationSec = Math.min(
        maxSeconds,
        Math.max(1, Math.round(((Date.now() - startedAtRef.current) / 1000) * 10) / 10),
      );

      if (Platform.OS === 'web') {
        const mr = mediaRecorderRef.current;
        if (mr && mr.state !== 'inactive') {
          await new Promise<void>((resolve) => {
            mr.onstop = () => resolve();
            mr.stop();
          });
        }
        const rawMime = mr?.mimeType || webChunksRef.current[0]?.type || 'audio/webm';
        const cleanMime = rawMime.split(';', 1)[0].trim().toLowerCase() || 'audio/webm';
        const blob = new Blob(webChunksRef.current, { type: cleanMime });
        releaseWebResources();

        revokeOwnedBlobUrl();
        const url = URL.createObjectURL(blob);
        ownedBlobUrlRef.current = url;

        const next: RecordedAudio = {
          uri: url,
          mimeType: cleanMime,
          durationSec,
        };
        setRecorded(next);
        setElapsedSec(durationSec);
        setIsRecording(false);
        onRecorded(next);
        return;
      }

      const rec = nativeRecordingRef.current;
      nativeRecordingRef.current = null;
      if (!rec) {
        setIsRecording(false);
        return;
      }
      await rec.stopAndUnloadAsync();
      const expoAudio = getExpoAudio();
      if (expoAudio) {
        await expoAudio.Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          playsInSilentModeIOS: true,
        }).catch(() => undefined);
      }
      const uri = rec.getURI();
      if (!uri) {
        setError('Não foi possível obter o arquivo de áudio gravado.');
        setIsRecording(false);
        return;
      }
      const base64 = await readNativeBase64(uri);
      const next: RecordedAudio = {
        uri,
        mimeType: inferNativeAudioMime(uri),
        durationSec,
        base64,
      };
      setRecorded(next);
      setElapsedSec(durationSec);
      setIsRecording(false);
      onRecorded(next);
    } catch {
      setError('Falha ao finalizar a gravação.');
      setIsRecording(false);
    } finally {
      stoppingRef.current = false;
    }
  }, [clearTimer, maxSeconds, onRecorded, releaseWebResources, revokeOwnedBlobUrl]);

  const startTimer = useCallback(() => {
    startedAtRef.current = Date.now();
    setElapsedSec(0);
    clearTimer();
    timerRef.current = setInterval(() => {
      const secs = (Date.now() - startedAtRef.current) / 1000;
      if (secs >= maxSeconds) {
        setElapsedSec(maxSeconds);
        void stopRecording();
      } else {
        setElapsedSec(secs);
      }
    }, 250);
  }, [clearTimer, maxSeconds, stopRecording]);

  const startRecording = useCallback(async () => {
    if (disabled || isRecording) return;
    setError(null);
    revokeOwnedBlobUrl();
    setRecorded(null);

    try {
      if (Platform.OS === 'web') {
        if (
          typeof navigator === 'undefined' ||
          !navigator.mediaDevices ||
          !navigator.mediaDevices.getUserMedia ||
          typeof MediaRecorder === 'undefined'
        ) {
          setError('Gravação de áudio não está disponível neste navegador.');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const preferredMime = pickWebMimeType();
        const recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);
        webChunksRef.current = [];
        recorder.ondataavailable = (ev: BlobEvent) => {
          if (ev.data && ev.data.size > 0) {
            webChunksRef.current.push(ev.data);
          }
        };
        mediaRecorderRef.current = recorder;
        recorder.start(250);
        setIsRecording(true);
        startTimer();
        return;
      }

      const expoAudio = getExpoAudio();
      if (!expoAudio) {
        setError('Módulo de áudio indisponível nesta compilação.');
        return;
      }
      const permission = await expoAudio.Audio.requestPermissionsAsync();
      if (!permission.granted) {
        setError('Permissão de microfone negada.');
        return;
      }
      await expoAudio.Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });
      const { recording } = await expoAudio.Audio.Recording.createAsync(
        expoAudio.Audio.RecordingOptionsPresets.HIGH_QUALITY,
      );
      nativeRecordingRef.current = recording;
      setIsRecording(true);
      startTimer();
    } catch {
      releaseWebResources();
      setError('Não foi possível acessar o microfone.');
      setIsRecording(false);
    }
  }, [disabled, isRecording, releaseWebResources, revokeOwnedBlobUrl, startTimer]);

  const handleClear = useCallback(() => {
    clearTimer();
    revokeOwnedBlobUrl();
    setRecorded(null);
    setElapsedSec(0);
    setError(null);
    if (onClear) onClear();
  }, [clearTimer, onClear, revokeOwnedBlobUrl]);

  return (
    <View
      style={[
        styles.recorderContainer,
        {
          borderColor: isRecording ? colors.accent : colors.border,
          backgroundColor: colors.surface,
        },
      ]}
    >
      {recorded && !isRecording ? (
        <View style={styles.recordedRow}>
          <View style={styles.flex}>
            <AudioPlayer path={recorded.uri} durationSec={recorded.durationSec} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Descartar nota de voz"
            disabled={disabled}
            onPress={handleClear}
            style={[
              styles.iconButton,
              { borderColor: colors.border, backgroundColor: colors.bg },
            ]}
          >
            <Trash2 size={15} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
          </Pressable>
        </View>
      ) : (
        <View style={styles.recorderRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isRecording ? 'Parar gravação' : 'Gravar nota de voz'}
            disabled={disabled}
            onPress={() => {
              if (isRecording) {
                void stopRecording();
              } else {
                void startRecording();
              }
            }}
            style={[
              styles.recordButton,
              {
                borderColor: isRecording ? colors.accent : colors.borderStrong,
                backgroundColor: isRecording ? colors.accentSoft : colors.bg,
                opacity: disabled ? 0.5 : 1,
              },
            ]}
          >
            {isRecording ? (
              <Square size={14} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
            ) : (
              <Mic size={15} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
            )}
            <Text
              style={[
                TYPOGRAPHY.label,
                { color: isRecording ? colors.accent : colors.textPrimary },
              ]}
            >
              {isRecording ? 'Parar' : 'Gravar voz'}
            </Text>
          </Pressable>

          <Text
            style={[
              TYPOGRAPHY.mono,
              { color: isRecording ? colors.accent : colors.textMuted },
            ]}
          >
            {`${formatClock(elapsedSec)} / ${formatClock(maxSeconds)}`}
          </Text>
        </View>
      )}

      {error ? (
        <Text style={[TYPOGRAPHY.bodyUi, { color: colors.danger, fontSize: 13, marginTop: SPACING.xs }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function AudioPlayer({ path, durationSec }: AudioPlayerProps) {
  const { colors } = useTheme();
  const [isPlaying, setIsPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [positionSec, setPositionSec] = useState(0);
  const [totalSec, setTotalSec] = useState<number>(durationSec ?? 0);
  const [error, setError] = useState<string | null>(null);

  // Web refs
  const webAudioRef = useRef<HTMLAudioElement | null>(null);
  const webBlobUrlRef = useRef<string | null>(null);
  const loadedPathRef = useRef<string | null>(null);

  // Native refs
  const nativeSoundRef = useRef<ExpoSoundInstance | null>(null);
  const nativeFinishedRef = useRef<boolean>(false);

  useEffect(() => {
    setTotalSec(durationSec ?? 0);
  }, [durationSec]);

  const cleanup = useCallback(() => {
    if (webAudioRef.current) {
      webAudioRef.current.pause();
      webAudioRef.current.src = '';
      webAudioRef.current = null;
    }
    if (Platform.OS === 'web' && webBlobUrlRef.current) {
      URL.revokeObjectURL(webBlobUrlRef.current);
      webBlobUrlRef.current = null;
    }
    if (nativeSoundRef.current) {
      const sound = nativeSoundRef.current;
      nativeSoundRef.current = null;
      void sound.unloadAsync().catch(() => undefined);
    }
    loadedPathRef.current = null;
    nativeFinishedRef.current = false;
    setIsPlaying(false);
    setPositionSec(0);
  }, []);

  useEffect(() => {
    cleanup();
    setError(null);
    return cleanup;
  }, [path, cleanup]);

  const togglePlay = useCallback(async () => {
    setError(null);

    if (Platform.OS === 'web') {
      if (webAudioRef.current && loadedPathRef.current === path) {
        if (isPlaying) {
          webAudioRef.current.pause();
          setIsPlaying(false);
        } else {
          if (webAudioRef.current.ended) {
            webAudioRef.current.currentTime = 0;
          }
          try {
            await webAudioRef.current.play();
            setIsPlaying(true);
          } catch {
            setError('Não foi possível reproduzir o áudio.');
          }
        }
        return;
      }

      setLoading(true);
      try {
        let audioSrc = path;
        if (!isLocalUri(path)) {
          const fullUrl = api.buildUrl(path);
          const token = api.getAccessToken();
          const res = await fetch(fullUrl, {
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          });
          if (!res.ok) {
            setError('Áudio indisponível no momento.');
            return;
          }
          const blob = await res.blob();
          if (webBlobUrlRef.current) {
            URL.revokeObjectURL(webBlobUrlRef.current);
          }
          audioSrc = URL.createObjectURL(blob);
          webBlobUrlRef.current = audioSrc;
        }

        const audioEl = new Audio(audioSrc);
        audioEl.onloadedmetadata = () => {
          if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
            setTotalSec(audioEl.duration);
          }
        };
        audioEl.ontimeupdate = () => {
          setPositionSec(audioEl.currentTime || 0);
        };
        audioEl.onended = () => {
          setIsPlaying(false);
          setPositionSec(0);
        };
        audioEl.onerror = () => {
          setIsPlaying(false);
          setError('Não foi possível reproduzir o áudio.');
        };
        webAudioRef.current = audioEl;
        loadedPathRef.current = path;
        await audioEl.play();
        setIsPlaying(true);
      } catch {
        setError('Erro ao carregar o áudio.');
      } finally {
        setLoading(false);
      }
      return;
    }

    const expoAudio = getExpoAudio();
    if (!expoAudio) {
      setError('Reprodução indisponível nesta compilação.');
      return;
    }

    if (nativeSoundRef.current && loadedPathRef.current === path) {
      try {
        if (isPlaying) {
          await nativeSoundRef.current.pauseAsync();
          setIsPlaying(false);
        } else if (nativeFinishedRef.current) {
          nativeFinishedRef.current = false;
          await nativeSoundRef.current.replayAsync();
          setIsPlaying(true);
        } else {
          await nativeSoundRef.current.playAsync();
          setIsPlaying(true);
        }
      } catch {
        setError('Não foi possível reproduzir o áudio.');
      }
      return;
    }

    setLoading(true);
    try {
      const local = isLocalUri(path);
      const token = api.getAccessToken();
      const source = local
        ? { uri: path }
        : {
            uri: api.buildUrl(path),
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          };

      const { sound } = await expoAudio.Audio.Sound.createAsync(
        source,
        { shouldPlay: true },
        (status) => {
          if (!status.isLoaded) return;
          if (typeof status.positionMillis === 'number') {
            setPositionSec(status.positionMillis / 1000);
          }
          if (typeof status.durationMillis === 'number' && status.durationMillis > 0) {
            setTotalSec(status.durationMillis / 1000);
          }
          if (status.didJustFinish) {
            nativeFinishedRef.current = true;
            setIsPlaying(false);
            setPositionSec(0);
          } else {
            setIsPlaying(Boolean(status.isPlaying));
          }
        },
      );
      nativeSoundRef.current = sound;
      loadedPathRef.current = path;
      setIsPlaying(true);
    } catch {
      setError('Erro ao carregar o áudio.');
    } finally {
      setLoading(false);
    }
  }, [isPlaying, path]);

  const progress =
    totalSec > 0 ? Math.min(1, Math.max(0, positionSec / totalSec)) : 0;

  return (
    <View style={styles.playerWrapper}>
      <View
        style={[
          styles.playerContainer,
          { borderColor: colors.border, backgroundColor: colors.bg },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Pausar áudio' : 'Reproduzir áudio'}
          onPress={() => void togglePlay()}
          style={[
            styles.playButton,
            { borderColor: colors.borderStrong, backgroundColor: colors.surface },
          ]}
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : isPlaying ? (
            <Pause size={14} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
          ) : (
            <Play size={14} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
          )}
        </Pressable>

        <View style={styles.progressColumn}>
          <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
            <View
              style={[
                styles.progressFill,
                {
                  backgroundColor: colors.accent,
                  width: `${Math.round(progress * 100)}%`,
                },
              ]}
            />
          </View>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary, marginTop: 4 }]}>
            {`${formatClock(positionSec)} / ${formatClock(totalSec)}`}
          </Text>
        </View>
      </View>

      {error ? (
        <Text style={[TYPOGRAPHY.bodyUi, { color: colors.danger, fontSize: 12, marginTop: 4 }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  recorderContainer: {
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: SPACING.sm,
  },
  recorderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  recordedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  recordButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingVertical: SPACING.xs + 2,
    paddingHorizontal: SPACING.md,
  },
  iconButton: {
    width: 34,
    height: 34,
    borderWidth: 1,
    borderRadius: RADII.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
  },
  playerWrapper: {
    width: '100%',
  },
  playerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm + 2,
  },
  playButton: {
    width: 32,
    height: 32,
    borderWidth: 1,
    borderRadius: RADII.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressColumn: {
    flex: 1,
    justifyContent: 'center',
  },
  progressTrack: {
    height: 2,
    width: '100%',
    borderRadius: 1,
    overflow: 'hidden',
  },
  progressFill: {
    height: 2,
  },
});
