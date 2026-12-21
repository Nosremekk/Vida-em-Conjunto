import { Check, Crosshair, Shuffle, X } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { FONTS, ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { EditorialButton } from '../EditorialPrimitives';

interface ShipData {
  id?: string;
  size?: number;
  cells: number[][];
}

interface ShotData {
  row: number;
  col: number;
  result: 'hit' | 'miss' | 'sunk';
}

const GRID_SIZE = 8;
const FLEET_SIZES = [4, 3, 2, 2];

function generateRandomFleetClient(): ShipData[] {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const occupied = new Set<string>();
    const ships: ShipData[] = [];
    let ok = true;

    for (let idx = 0; idx < FLEET_SIZES.length; idx += 1) {
      const size = FLEET_SIZES[idx];
      let placed = false;
      for (let t = 0; t < 60; t += 1) {
        const horizontal = Math.random() < 0.5;
        const r = Math.floor(Math.random() * (horizontal ? GRID_SIZE : GRID_SIZE - size + 1));
        const c = Math.floor(Math.random() * (horizontal ? GRID_SIZE - size + 1 : GRID_SIZE));
        const cells: number[][] = [];
        for (let k = 0; k < size; k += 1) {
          cells.push(horizontal ? [r, c + k] : [r + k, c]);
        }
        if (cells.some(([cr, cc]) => occupied.has(`${cr},${cc}`))) continue;
        for (const [cr, cc] of cells) occupied.add(`${cr},${cc}`);
        ships.push({ id: `ship_${idx}`, size, cells });
        placed = true;
        break;
      }
      if (!placed) {
        ok = false;
        break;
      }
    }
    if (ok) return ships;
  }
  return [
    { id: 'ship_0', size: 4, cells: [[0, 0], [0, 1], [0, 2], [0, 3]] },
    { id: 'ship_1', size: 3, cells: [[2, 0], [2, 1], [2, 2]] },
    { id: 'ship_2', size: 2, cells: [[4, 0], [4, 1]] },
    { id: 'ship_3', size: 2, cells: [[6, 0], [6, 1]] },
  ];
}

export function BattleshipBoard({
  phase,
  myShips,
  myReady,
  opponentReady,
  myShots,
  opponentShots,
  opponentSunkShips,
  isMyTurn,
  isActive,
  onPlaceFleet,
  onFire,
}: {
  phase: 'setup' | 'playing';
  myShips: ShipData[];
  myReady: boolean;
  opponentReady: boolean;
  myShots: ShotData[];
  opponentShots: ShotData[];
  opponentSunkShips: ShipData[];
  isMyTurn: boolean;
  isActive: boolean;
  onPlaceFleet: (ships: ShipData[]) => void;
  onFire: (row: number, col: number) => void;
}) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const isWide = width > 768;

  const [draftShips, setDraftShips] = useState<ShipData[]>(() => generateRandomFleetClient());
  const [mobileBoardTab, setMobileBoardTab] = useState<'attack' | 'fleet'>(
    phase === 'setup' ? 'fleet' : 'attack',
  );

  const activeShips = myReady ? myShips : draftShips;

  const myShipCells = useMemo(() => {
    const s = new Set<string>();
    for (const ship of activeShips) {
      for (const [r, c] of ship.cells) s.add(`${r},${c}`);
    }
    return s;
  }, [activeShips]);

  const myShotMap = useMemo(() => {
    const m = new Map<string, ShotData['result']>();
    for (const s of myShots) m.set(`${s.row},${s.col}`, s.result);
    return m;
  }, [myShots]);

  const oppShotMap = useMemo(() => {
    const m = new Map<string, ShotData['result']>();
    for (const s of opponentShots) m.set(`${s.row},${s.col}`, s.result);
    return m;
  }, [opponentShots]);

  const oppSunkCells = useMemo(() => {
    const s = new Set<string>();
    for (const ship of opponentSunkShips) {
      for (const [r, c] of ship.cells) s.add(`${r},${c}`);
    }
    return s;
  }, [opponentSunkShips]);

  const renderGrid = (mode: 'attack' | 'fleet') => {
    const isAttack = mode === 'attack';
    return (
      <View style={styles.boardBox}>
        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary, marginBottom: 6 }]}>
          {isAttack
            ? `ATACAR · AFUNDADOS ${opponentSunkShips.length}/${FLEET_SIZES.length}`
            : 'MINHA FROTA'}
        </Text>
        <View style={[styles.gridFrame, { borderColor: colors.borderStrong }]}>
          {Array.from({ length: GRID_SIZE }).map((_, r) => (
            <View key={r} style={styles.gridRow}>
              {Array.from({ length: GRID_SIZE }).map((__, c) => {
                const key = `${r},${c}`;
                if (isAttack) {
                  const shot = myShotMap.get(key);
                  const isSunk = oppSunkCells.has(key);
                  const isHit = shot === 'hit' || shot === 'sunk' || isSunk;
                  const isMiss = shot === 'miss';
                  const canShoot =
                    phase === 'playing' && isActive && isMyTurn && !shot;

                  return (
                    <Pressable
                      key={c}
                      disabled={!canShoot}
                      onPress={() => onFire(r, c)}
                      style={[
                        styles.cell,
                        {
                          borderColor: colors.border,
                          backgroundColor: isHit ? colors.accent : colors.bg,
                        },
                      ]}
                    >
                      {isHit ? (
                        <X size={13} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />
                      ) : isMiss ? (
                        <View style={[styles.missDot, { backgroundColor: colors.textMuted }]} />
                      ) : null}
                    </Pressable>
                  );
                }

                const hasShip = myShipCells.has(key);
                const incoming = oppShotMap.get(key);
                const isHit = incoming === 'hit' || incoming === 'sunk';
                const isMiss = incoming === 'miss';

                return (
                  <View
                    key={c}
                    style={[
                      styles.cell,
                      {
                        borderColor: colors.border,
                        backgroundColor: isHit
                          ? colors.accent
                          : hasShip
                            ? colors.partnerA
                            : colors.bg,
                      },
                    ]}
                  >
                    {isHit ? (
                      <X size={13} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />
                    ) : isMiss ? (
                      <View style={[styles.missDot, { backgroundColor: colors.textMuted }]} />
                    ) : null}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </View>
    );
  };

  if (phase === 'setup') {
    return (
      <View style={styles.wrapper}>
        <View style={styles.metaRow}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
            PREPARAÇÃO · FROTA 4, 3, 2, 2
          </Text>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
            {opponentReady ? 'PARCEIRO PRONTO' : 'AGUARDANDO PARCEIRO'}
          </Text>
        </View>

        {renderGrid('fleet')}

        {!myReady && isActive ? (
          <View style={styles.setupActions}>
            <EditorialButton
              label="Posicionar aleatório"
              variant="secondary"
              icon={<Shuffle size={15} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
              onPress={() => setDraftShips(generateRandomFleetClient())}
            />
            <EditorialButton
              label="Confirmar frota"
              icon={<Check size={15} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />}
              onPress={() => onPlaceFleet(draftShips)}
            />
          </View>
        ) : (
          <Text
            style={[
              TYPOGRAPHY.monoSmall,
              { color: colors.textSecondary, marginTop: SPACING.md, textAlign: 'center' },
            ]}
          >
            FROTA CONFIRMADA. AGUARDANDO O PARCEIRO POSICIONAR OS NAVIOS.
          </Text>
        )}
      </View>
    );
  }

  return (
    <View style={styles.wrapper}>
      {!isWide ? (
        <View style={styles.tabRow}>
          <Pressable
            onPress={() => setMobileBoardTab('attack')}
            style={[
              styles.tabBtn,
              {
                borderColor:
                  mobileBoardTab === 'attack' ? colors.accent : colors.borderStrong,
                backgroundColor:
                  mobileBoardTab === 'attack' ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Crosshair
              size={14}
              color={mobileBoardTab === 'attack' ? colors.accent : colors.textSecondary}
              strokeWidth={ICON_STROKE_WIDTH}
            />
            <Text
              style={[
                TYPOGRAPHY.monoSmall,
                { color: mobileBoardTab === 'attack' ? colors.accent : colors.textSecondary },
              ]}
            >
              ATACAR
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setMobileBoardTab('fleet')}
            style={[
              styles.tabBtn,
              {
                borderColor:
                  mobileBoardTab === 'fleet' ? colors.accent : colors.borderStrong,
                backgroundColor:
                  mobileBoardTab === 'fleet' ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.monoSmall,
                { color: mobileBoardTab === 'fleet' ? colors.accent : colors.textSecondary },
              ]}
            >
              MINHA FROTA
            </Text>
          </Pressable>
        </View>
      ) : null}

      {isWide ? (
        <View style={styles.sideBySide}>
          {renderGrid('attack')}
          {renderGrid('fleet')}
        </View>
      ) : mobileBoardTab === 'attack' ? (
        renderGrid('attack')
      ) : (
        renderGrid('fleet')
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    alignSelf: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
    flexWrap: 'wrap',
    gap: 6,
  },
  tabRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingVertical: 9,
  },
  sideBySide: {
    flexDirection: 'row',
    gap: SPACING.lg,
  },
  boardBox: {
    flex: 1,
    maxWidth: 360,
    width: '100%',
    alignSelf: 'center',
  },
  gridFrame: {
    width: '100%',
    aspectRatio: 1,
    borderWidth: 1,
    borderRadius: RADII.image,
    overflow: 'hidden',
  },
  gridRow: {
    flex: 1,
    flexDirection: 'row',
  },
  cell: {
    flex: 1,
    borderWidth: 0.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  setupActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.md,
    justifyContent: 'center',
  },
  coordText: {
    fontFamily: FONTS.monoRegular,
    fontSize: 10,
  },
});
