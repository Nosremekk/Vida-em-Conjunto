import {
  IBMPlexMono_400Regular,
  IBMPlexMono_500Medium,
  IBMPlexMono_600SemiBold,
} from '@expo-google-fonts/ibm-plex-mono';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
} from '@expo-google-fonts/inter';
import {
  Newsreader_400Regular,
  Newsreader_400Regular_Italic,
  Newsreader_500Medium,
  Newsreader_600SemiBold,
} from '@expo-google-fonts/newsreader';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import {
  BarChart3,
  BookOpen,
  Feather,
  Gamepad2,
  Lock,
  LogOut,
  Moon,
  Sun,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';

import { api } from './api/client';
import { UserPublic } from './api/types';
import { realtime } from './api/ws';
import { CapsulesScreen } from './screens/CapsulesScreen';
import { CollectionsScreen } from './screens/CollectionsScreen';
import { FeedScreen } from './screens/FeedScreen';
import { GamesScreen } from './screens/GamesScreen';
import { LoginScreen } from './screens/LoginScreen';
import { RetrospectivesScreen } from './screens/RetrospectivesScreen';
import { ThemeProvider, useTheme } from './theme/ThemeContext';
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, SPACING, TYPOGRAPHY } from './theme/tokens';

type TabKey = 'feed' | 'collections' | 'capsules' | 'retrospectives' | 'games';

function AppShell() {
  const { mode, colors, toggleTheme } = useTheme();
  const [bootstrapping, setBootstrapping] = useState(true);
  const [user, setUser] = useState<UserPublic | null>(null);
  const [tab, setTab] = useState<TabKey>('feed');

  useEffect(() => {
    api.setOnAuthExpired(() => {
      realtime.disconnect();
      setUser(null);
    });

    (async () => {
      const hasTokens = await api.hydrateTokens();
      if (hasTokens) {
        try {
          const me = await api.getMe();
          setUser(me.user);
          const token = api.getAccessToken();
          if (token) realtime.connect(token);
        } catch {
          await api.clearTokens();
        }
      }
      setBootstrapping(false);
    })();

    return () => {
      realtime.disconnect();
    };
  }, []);

  const handleLoggedIn = (loggedUser: UserPublic) => {
    setUser(loggedUser);
    const token = api.getAccessToken();
    if (token) realtime.connect(token);
  };

  const handleLogout = async () => {
    realtime.disconnect();
    await api.logout();
    setUser(null);
  };

  if (bootstrapping) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: colors.bg }]}>
        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
          CARREGANDO CADERNO...
        </Text>
      </SafeAreaView>
    );
  }

  if (!user) {
    return (
      <>
        <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
        <LoginScreen onLoggedIn={handleLoggedIn} />
      </>
    );
  }

  const tabs: { key: TabKey; label: string; Icon: typeof Feather }[] = [
    { key: 'feed', label: 'Diário', Icon: Feather },
    { key: 'collections', label: 'Estante', Icon: BookOpen },
    { key: 'capsules', label: 'Cápsulas', Icon: Lock },
    { key: 'retrospectives', label: 'Edições', Icon: BarChart3 },
    { key: 'games', label: 'Jogos', Icon: Gamepad2 },
  ];

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.bg }]}>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />

      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        <View style={styles.headerInner}>
          <View style={styles.brandRow}>
            <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary }]}>Diário</Text>
            <View
              style={[
                styles.partnerDot,
                {
                  backgroundColor:
                    user.role === 'partner_a' ? colors.partnerA : colors.partnerB,
                },
              ]}
            />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
              {user.display_name.toUpperCase()}
            </Text>
          </View>

          <View style={styles.headerActions}>
            <Pressable onPress={toggleTheme} style={styles.iconBtn} accessibilityLabel="Alternar tema">
              {mode === 'dark' ? (
                <Sun size={18} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
              ) : (
                <Moon size={18} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
              )}
            </Pressable>
            <Pressable
              onPress={() => void handleLogout()}
              style={styles.iconBtn}
              accessibilityLabel="Sair"
            >
              <LogOut size={18} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          </View>
        </View>
      </View>

      <View style={styles.bodyWrapper}>
        <View style={styles.content}>
          {tab === 'feed' ? <FeedScreen currentUser={user} /> : null}
          {tab === 'collections' ? <CollectionsScreen currentUser={user} /> : null}
          {tab === 'capsules' ? <CapsulesScreen /> : null}
          {tab === 'retrospectives' ? <RetrospectivesScreen /> : null}
          {tab === 'games' ? <GamesScreen currentUser={user} /> : null}
        </View>
      </View>

      <View
        style={[
          styles.tabBar,
          { borderTopColor: colors.border, backgroundColor: colors.surface },
        ]}
      >
        <View style={styles.tabBarInner}>
          {tabs.map(({ key, label, Icon }) => {
            const active = tab === key;
            return (
              <Pressable key={key} onPress={() => setTab(key)} style={styles.tabItem}>
                <Icon
                  size={18}
                  color={active ? colors.accent : colors.textSecondary}
                  strokeWidth={ICON_STROKE_WIDTH}
                />
                <Text
                  style={[
                    TYPOGRAPHY.monoSmall,
                    {
                      color: active ? colors.accent : colors.textSecondary,
                      marginTop: 4,
                    },
                  ]}
                >
                  {label.toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </SafeAreaView>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Newsreader_400Regular,
    Newsreader_500Medium,
    Newsreader_600SemiBold,
    Newsreader_400Regular_Italic,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    IBMPlexMono_400Regular,
    IBMPlexMono_500Medium,
    IBMPlexMono_600SemiBold,
  });

  if (!fontsLoaded) {
    return null;
  }

  return (
    <ThemeProvider>
      <AppShell />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    borderBottomWidth: 1,
    paddingHorizontal: SPACING.screen,
    paddingVertical: SPACING.md,
  },
  headerInner: {
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  partnerDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  iconBtn: {
    padding: 4,
  },
  bodyWrapper: {
    flex: 1,
    paddingHorizontal: SPACING.screen,
    paddingTop: SPACING.lg,
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: 'center',
  },
  tabBar: {
    borderTopWidth: 1,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
  },
  tabBarInner: {
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: 'center',
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    paddingHorizontal: SPACING.sm,
  },
});
