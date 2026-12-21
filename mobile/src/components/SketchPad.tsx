import { Eraser } from 'lucide-react-native';
import React, { useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';

export interface SketchStroke {
  color: string;
  points: [number, number][];
}

const INK_COLOR = '#1F1E1C';
const ACCENT_COLOR = '#B85D43';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length + 4);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  dv.setUint32(8 + data.length, crc, false);
  return out;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += chars[(triple >> 18) & 63];
    out += chars[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? chars[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? chars[triple & 63] : '=';
  }
  return out;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function encodeSketchToPngDataUri(
  strokes: SketchStroke[],
  srcWidth: number,
  srcHeight: number,
): string {
  const width = 480;
  const height = 264;
  const scaleX = width / Math.max(1, srcWidth);
  const scaleY = height / Math.max(1, srcHeight);

  // Fundo papel claro #FFFDFA (255, 253, 250)
  const stride = width * 3 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < width; x += 1) {
      const idx = rowStart + 1 + x * 3;
      raw[idx] = 255;
      raw[idx + 1] = 253;
      raw[idx + 2] = 250;
    }
  }

  const paintDot = (cx: number, cy: number, r: number, g: number, b: number) => {
    const radius = 2;
    for (let dy = -radius; dy <= radius; dy += 1) {
      const py = cy + dy;
      if (py < 0 || py >= height) continue;
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (dx * dx + dy * dy > radius * radius + 1) continue;
        const px = cx + dx;
        if (px < 0 || px >= width) continue;
        const idx = py * stride + 1 + px * 3;
        raw[idx] = r;
        raw[idx + 1] = g;
        raw[idx + 2] = b;
      }
    }
  };

  for (const stroke of strokes) {
    const [r, g, b] = hexToRgb(stroke.color);
    const pts = stroke.points;
    for (let i = 0; i < pts.length; i += 1) {
      const x1 = Math.round(pts[i][0] * scaleX);
      const y1 = Math.round(pts[i][1] * scaleY);
      if (i === 0) {
        paintDot(x1, y1, r, g, b);
        continue;
      }
      const x0 = Math.round(pts[i - 1][0] * scaleX);
      const y0 = Math.round(pts[i - 1][1] * scaleY);
      const steps = Math.max(1, Math.hypot(x1 - x0, y1 - y0));
      for (let s = 0; s <= steps; s += 1) {
        const px = Math.round(x0 + ((x1 - x0) * s) / steps);
        const py = Math.round(y0 + ((y1 - y0) * s) / steps);
        paintDot(px, py, r, g, b);
      }
    }
  }

  // Zlib stream com blocos armazenados (sem compressão, 100% padrão)
  const maxBlock = 65535;
  const blockCount = Math.ceil(raw.length / maxBlock);
  const zlibBuf = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  zlibBuf[0] = 0x78;
  zlibBuf[1] = 0x01;
  let pos = 2;
  for (let offset = 0; offset < raw.length; offset += maxBlock) {
    const len = Math.min(maxBlock, raw.length - offset);
    const isFinal = offset + len >= raw.length ? 1 : 0;
    zlibBuf[pos] = isFinal;
    zlibBuf[pos + 1] = len & 0xff;
    zlibBuf[pos + 2] = (len >> 8) & 0xff;
    const nlen = ~len & 0xffff;
    zlibBuf[pos + 3] = nlen & 0xff;
    zlibBuf[pos + 4] = (nlen >> 8) & 0xff;
    pos += 5;
    zlibBuf.set(raw.subarray(offset, offset + len), pos);
    pos += len;
  }
  const adler = adler32(raw);
  new DataView(zlibBuf.buffer).setUint32(pos, adler, false);

  const ihdr = new Uint8Array(13);
  const ihdrDv = new DataView(ihdr.buffer);
  ihdrDv.setUint32(0, width, false);
  ihdrDv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIhdr = makeChunk('IHDR', ihdr);
  const cIdat = makeChunk('IDAT', zlibBuf);
  const cIend = makeChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let p = 0;
  png.set(sig, p);
  p += sig.length;
  png.set(cIhdr, p);
  p += cIhdr.length;
  png.set(cIdat, p);
  p += cIdat.length;
  png.set(cIend, p);

  return `data:image/png;base64,${uint8ToBase64(png)}`;
}

function strokeToPath(points: [number, number][]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M ${x.toFixed(1)} ${y.toFixed(1)} L ${(x + 0.5).toFixed(1)} ${(y + 0.5).toFixed(1)}`;
  }
  return points
    .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(' ');
}

export function SketchPad({
  strokes,
  onChangeStrokes,
  onSizeChange,
}: {
  strokes: SketchStroke[];
  onChangeStrokes: (next: SketchStroke[]) => void;
  onSizeChange?: (width: number, height: number) => void;
}) {
  const { colors } = useTheme();
  const [penColor, setPenColor] = useState<string>(INK_COLOR);
  const penColorRef = useRef(penColor);
  penColorRef.current = penColor;

  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;

  const [canvasSize, setCanvasSize] = useState({ width: 320, height: 220 });

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          const next: SketchStroke[] = [
            ...strokesRef.current,
            { color: penColorRef.current, points: [[locationX, locationY]] },
          ];
          onChangeStrokes(next);
        },
        onPanResponderMove: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          const cur = strokesRef.current;
          if (cur.length === 0) return;
          const last = cur[cur.length - 1];
          const updated: SketchStroke = {
            ...last,
            points: [...last.points, [locationX, locationY]],
          };
          onChangeStrokes([...cur.slice(0, -1), updated]);
        },
      }),
    [onChangeStrokes],
  );

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setCanvasSize({ width, height });
      onSizeChange?.(width, height);
    }
  };

  return (
    <View style={styles.wrapper}>
      <View style={styles.toolbar}>
        <View style={styles.colorGroup}>
          <Pressable
            onPress={() => setPenColor(INK_COLOR)}
            style={[
              styles.colorBtn,
              {
                borderColor: penColor === INK_COLOR ? colors.textPrimary : colors.border,
                backgroundColor: penColor === INK_COLOR ? colors.surfaceMuted : colors.surface,
              },
            ]}
          >
            <View style={[styles.swatch, { backgroundColor: INK_COLOR }]} />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>TINTA</Text>
          </Pressable>

          <Pressable
            onPress={() => setPenColor(ACCENT_COLOR)}
            style={[
              styles.colorBtn,
              {
                borderColor: penColor === ACCENT_COLOR ? colors.accent : colors.border,
                backgroundColor: penColor === ACCENT_COLOR ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <View style={[styles.swatch, { backgroundColor: ACCENT_COLOR }]} />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>TERRACOTA</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => onChangeStrokes([])}
          style={[styles.clearBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
        >
          <Eraser size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>LIMPAR</Text>
        </Pressable>
      </View>

      <View
        onLayout={handleLayout}
        {...panResponder.panHandlers}
        style={[
          styles.canvas,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Svg width={canvasSize.width} height={canvasSize.height}>
          {strokes.map((s, idx) => (
            <Path
              key={idx}
              d={strokeToPath(s.points)}
              stroke={s.color}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          ))}
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: SPACING.md,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  colorGroup: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  colorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  canvas: {
    width: '100%',
    height: 220,
    borderWidth: 1,
    borderRadius: RADII.image,
    overflow: 'hidden',
  },
});
