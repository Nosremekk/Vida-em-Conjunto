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
  Calendar,
  Feather,
  Gamepad2,
  Lock,
  LogOut,
  MapPin,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from './api/client';
import { UserPublic } from './api/types';
import { realtime } from './api/ws';
import { AvatarBadge } from './components/EditorialPrimitives';
import { CapsulesScreen } from './screens/CapsulesScreen';
import { CollectionsScreen } from './screens/CollectionsScreen';
import { FeedScreen } from './screens/FeedScreen';
import { GamesScreen } from './screens/GamesScreen';
import { LoginScreen } from './screens/LoginScreen';
import { MilestonesScreen } from './screens/MilestonesScreen';
import { PlacesScreen } from './screens/PlacesScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { RetrospectivesScreen } from './screens/RetrospectivesScreen';
import { ThemeProvider, useTheme } from './theme/ThemeContext';
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, SPACING, TYPOGRAPHY } from './theme/tokens';

type TabKey =
  | 'feed'
  | 'collections'
  | 'places'
  | 'milestones'
  | 'capsules'
  | 'retrospectives'
  | 'games'
  | 'profile';

const NAV_ITEMS: { key: Exclude<TabKey, 'profile'>; label: string; Icon: typeof Feather }[] = [
  { key: 'feed', label: 'Diário', Icon: Feather },
  { key: 'collections', label: 'Estante', Icon: BookOpen },
  { key: 'places', label: 'Lugares', Icon: MapPin },
  { key: 'milestones', label: 'Marcos', Icon: Calendar },
  { key: 'capsules', label: 'Cápsulas', Icon: Lock },
  { key: 'retrospectives', label: 'Edições', Icon: BarChart3 },
  { key: 'games', label: 'Jogos', Icon: Gamepad2 },
];

function AppShell() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isDesktop = width > 768;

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
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
          CARREGANDO CADERNO...
        </Text>
      </View>
    );
  }

  if (!user) {
    return (
      <>
        <StatusBar style="dark" />
        <LoginScreen onLoggedIn={handleLoggedIn} />
      </>
    );
  }

  const partnerColor = user.role === 'partner_a' ? colors.partnerA : colors.partnerB;

  return (
    <View style={[styles.root, { backgroundColor: colors.bg, paddingTop: insets.top }]}>
      <StatusBar style="dark" />

      <View
        style={[
          styles.header,
          { borderBottomColor: colors.border, backgroundColor: colors.surface },
        ]}
      >
        <View style={styles.headerInner}>
          <Pressable onPress={() => setTab('feed')} style={styles.brandRow}>
            <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary }]}>Diário</Text>
          </Pressable>

          {isDesktop ? (
            <View style={styles.desktopNav}>
              {NAV_ITEMS.map(({ key, label, Icon }) => {
                const active = tab === key;
                return (
                  <Pressable
                    key={key}
                    onPress={() => setTab(key)}
                    style={[
                      styles.desktopNavItem,
                      {
                        borderBottomColor: active ? colors.accent : 'transparent',
                      },
                    ]}
                  >
                    <Icon
                      size={15}
                      color={active ? colors.accent : colors.textSecondary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                    <Text
                      style={[
                        TYPOGRAPHY.monoSmall,
                        { color: active ? colors.accent : colors.textSecondary },
                      ]}
                    >
                      {label.toUpperCase()}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <View style={styles.headerActions}>
            <Pressable
              onPress={() => setTab('profile')}
              style={[
                styles.profileChip,
                {
                  borderColor: tab === 'profile' ? colors.accent : colors.border,
                  backgroundColor: tab === 'profile' ? colors.accentSoft : colors.bg,
                },
              ]}
              accessibilityLabel="Abrir perfil"
            >
              <AvatarBadge
                name={user.display_name}
                avatarUrl={user.avatar_url}
                accentColor={partnerColor}
                size={24}
              />
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                {user.display_name.toUpperCase()}
              </Text>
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
          {tab === 'places' ? <PlacesScreen currentUser={user} /> : null}
          {tab === 'milestones' ? <MilestonesScreen /> : null}
          {tab === 'capsules' ? <CapsulesScreen /> : null}
          {tab === 'retrospectives' ? <RetrospectivesScreen /> : null}
          {tab === 'games' ? <GamesScreen currentUser={user} /> : null}
          {tab === 'profile' ? (
            <ProfileScreen currentUser={user} onUserUpdated={setUser} />
          ) : null}
        </View>
      </View>

      {!isDesktop ? (
        <View
          style={[
            styles.tabBar,
            {
              borderTopColor: colors.border,
              backgroundColor: colors.surface,
              paddingBottom: Math.max(insets.bottom, 10),
            },
          ]}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.mobileTabScroll}
          >
            {NAV_ITEMS.map(({ key, label, Icon }) => {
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
          </ScrollView>
        </View>
      ) : null}
    </View>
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
    <SafeAreaProvider>
      <ThemeProvider>
        <AppShell />
      </ThemeProvider>
    </SafeAreaProvider>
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
    paddingVertical: SPACING.sm,
  },
  headerInner: {
    width: '100%',
    maxWidth: 1080,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  desktopNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  desktopNavItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 8,
    borderBottomWidth: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  profileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  iconBtn: {
    padding: 6,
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
    paddingTop: SPACING.sm,
  },
  mobileTabScroll: {
    flexGrow: 1,
    justifyContent: 'space-around',
    paddingHorizontal: SPACING.sm,
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    paddingHorizontal: SPACING.md,
    minWidth: 68,
  },
});
