export interface ColorPalette {
  bg: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  partnerA: string;
  partnerB: string;
  danger: string;
  success: string;
  boardLight: string;
  boardDark: string;
  onAccent: string;
}

export const LIGHT_COLORS: ColorPalette = {
  bg: '#F7F4EE',
  surface: '#FFFDFA',
  surfaceMuted: '#EFEAE0',
  border: '#E2DBD0',
  borderStrong: '#CFC5B6',
  textPrimary: '#1F1E1C',
  textSecondary: '#6B665E',
  textMuted: '#918B82',
  accent: '#B85D43',
  accentSoft: '#F3E6E1',
  partnerA: '#4A6B82',
  partnerB: '#C28E36',
  danger: '#9E3E37',
  success: '#4B6B54',
  boardLight: '#EFEAE0',
  boardDark: '#C6B9A6',
  onAccent: '#FFFDFA',
};

export const DARK_COLORS: ColorPalette = {
  bg: '#161513',
  surface: '#201E1B',
  surfaceMuted: '#282521',
  border: '#302D28',
  borderStrong: '#433F38',
  textPrimary: '#EDE8DF',
  textSecondary: '#A9A297',
  textMuted: '#777168',
  accent: '#C96F55',
  accentSoft: '#31231F',
  partnerA: '#6D93AD',
  partnerB: '#D4A451',
  danger: '#C25B52',
  success: '#6F9679',
  boardLight: '#3A3630',
  boardDark: '#26231F',
  onAccent: '#FFFDFA',
};

export const FONTS = {
  serifRegular: 'Newsreader_400Regular',
  serifMedium: 'Newsreader_500Medium',
  serifSemiBold: 'Newsreader_600SemiBold',
  serifItalic: 'Newsreader_400Regular_Italic',
  sansRegular: 'Inter_400Regular',
  sansMedium: 'Inter_500Medium',
  sansSemiBold: 'Inter_600SemiBold',
  monoRegular: 'IBMPlexMono_400Regular',
  monoMedium: 'IBMPlexMono_500Medium',
  monoSemiBold: 'IBMPlexMono_600SemiBold',
} as const;

export const TYPOGRAPHY = {
  display: {
    fontFamily: FONTS.serifMedium,
    fontSize: 30,
    lineHeight: 36,
  },
  title: {
    fontFamily: FONTS.serifMedium,
    fontSize: 22,
    lineHeight: 28,
  },
  heading: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 17,
    lineHeight: 24,
  },
  bodyEditorial: {
    fontFamily: FONTS.serifRegular,
    fontSize: 16,
    lineHeight: 25,
  },
  bodyUi: {
    fontFamily: FONTS.sansRegular,
    fontSize: 15,
    lineHeight: 22,
  },
  label: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.6,
  },
  mono: {
    fontFamily: FONTS.monoRegular,
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ['tabular-nums'] as ('tabular-nums')[],
  },
  monoSmall: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
    lineHeight: 14,
    fontVariant: ['tabular-nums'] as ('tabular-nums')[],
  },
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  screen: 20,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const RADII = {
  image: 2,
  badge: 2,
  control: 4,
  card: 4,
} as const;

export const ICON_STROKE_WIDTH = 1.5;
export const MAX_CONTENT_WIDTH = 840;
