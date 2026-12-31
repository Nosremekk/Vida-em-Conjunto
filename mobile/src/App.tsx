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
  CalendarDays,
  CheckSquare,
  Compass,
  Feather,
  Gamepad2,
  Gift,
  Image as ImageIcon,
  Lock,
  MapPin,
  MoreHorizontal,
  Music,
  Search,
  Target,
  User,
  X,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import {
  Modal,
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
import { AvatarBadge, HairlineDivider } from './components/EditorialPrimitives';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { CalendarScreen } from './screens/CalendarScreen';
import { CapsulesScreen } from './screens/CapsulesScreen';
import { ChecklistScreen } from './screens/ChecklistScreen';
import { CollectionsScreen } from './screens/CollectionsScreen';
import { FeedScreen } from './screens/FeedScreen';
import { GamesScreen } from './screens/GamesScreen';
import { GoalsScreen } from './screens/GoalsScreen';
import { LoginScreen } from './screens/LoginScreen';
import { MilestonesScreen } from './screens/MilestonesScreen';
import { PhotosScreen } from './screens/PhotosScreen';
import { PlacesScreen } from './screens/PlacesScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { RetrospectivesScreen } from './screens/RetrospectivesScreen';
import { SoundtrackScreen } from './screens/SoundtrackScreen';
import { TripsScreen } from './screens/TripsScreen';
import { WishlistScreen } from './screens/WishlistScreen';
import { ThemeProvider, useTheme } from './theme/ThemeContext';
import { ICON_STROKE_WIDTH, FONTS, RADII, SPACING, TYPOGRAPHY } from './theme/tokens';

type TabKey =
  | 'feed'
  | 'calendar'
  | 'photos'
  | 'collections'
  | 'places'
  | 'trips'
  | 'milestones'
  | 'goals'
  | 'checklist'
  | 'capsules'
  | 'retrospectives'
  | 'wishlist'
  | 'soundtrack'
  | 'games'
  | 'profile';

const DESKTOP_NAV_ITEMS: { key: Exclude<TabKey, 'profile'>; label: string; Icon: typeof Feather }[] =
  [
    { key: 'feed', label: 'Diário', Icon: Feather },
    { key: 'photos', label: 'Fotos', Icon: ImageIcon },
    { key: 'collections', label: 'Estante', Icon: BookOpen },
    { key: 'checklist', label: 'Lista', Icon: CheckSquare },
    { key: 'calendar', label: 'Agenda', Icon: CalendarDays },
    { key: 'capsules', label: 'Cápsulas', Icon: Lock },
    { key: 'games', label: 'Jogos', Icon: Gamepad2 },
  ];

const MOBILE_PRIMARY_TABS: { key: TabKey; label: string; Icon: typeof Feather }[] = [
  { key: 'feed', label: 'Diário', Icon: Feather },
  { key: 'collections', label: 'Estante', Icon: BookOpen },
  { key: 'games', label: 'Jogos', Icon: Gamepad2 },
  { key: 'capsules', label: 'Cápsulas', Icon: Lock },
];

const MORE_ITEMS: { key: TabKey; label: string; Icon: typeof Feather }[] = [
  { key: 'calendar', label: 'Agenda', Icon: CalendarDays },
  { key: 'photos', label: 'Fotos', Icon: ImageIcon },
  { key: 'checklist', label: 'Lista', Icon: CheckSquare },
  { key: 'places', label: 'Lugares', Icon: MapPin },
  { key: 'trips', label: 'Viagens', Icon: Compass },
  { key: 'milestones', label: 'Marcos', Icon: Calendar },
  { key: 'goals', label: 'Metas', Icon: Target },
  { key: 'retrospectives', label: 'Edições', Icon: BarChart3 },
  { key: 'wishlist', label: 'Desejos', Icon: Gift },
  { key: 'soundtrack', label: 'Trilha', Icon: Music },
  { key: 'profile', label: 'Perfil', Icon: User },
];

const DESKTOP_MORE_KEYS = new Set<TabKey>([
  'places',
  'trips',
  'milestones',
  'goals',
  'retrospectives',
  'wishlist',
  'soundtrack',
  'profile',
]);

const DESKTOP_MORE_ITEMS = MORE_ITEMS.filter((item) => DESKTOP_MORE_KEYS.has(item.key));

const MORE_TAB_KEYS = new Set<TabKey>([
  'calendar',
  'photos',
  'checklist',
  'places',
  'trips',
  'milestones',
  'goals',
  'retrospectives',
  'wishlist',
  'soundtrack',
  'profile',
]);

function AppShell() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isDesktop = width > 768;

  const [bootstrapping, setBootstrapping] = useState(true);
  const [user, setUser] = useState<UserPublic | null>(null);
  const [tab, setTab] = useState<TabKey>('feed');
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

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

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (ev.event === 'profile.updated') {
        api
          .getMe()
          .then((me) => setUser(me.user))
          .catch(() => {});
      }
    });
  }, []);

  const handleLoggedIn = (loggedUser: UserPublic) => {
    setUser(loggedUser);
    const token = api.getAccessToken();
    if (token) realtime.connect(token);
  };

  const handleLogout = async () => {
    setMoreOpen(false);
    realtime.disconnect();
    await api.logout();
    setUser(null);
  };

  if (bootstrapping) {
    return (
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>CARREGANDO...</Text>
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
  const isMoreActive = MORE_TAB_KEYS.has(tab);
  const isDesktopMoreActive = DESKTOP_MORE_KEYS.has(tab);
  const activeMoreItems = isDesktop ? DESKTOP_MORE_ITEMS : MORE_ITEMS;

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
              {DESKTOP_NAV_ITEMS.map(({ key, label, Icon }) => {
                const active = tab === key;
                return (
                  <Pressable
                    key={key}
                    onPress={() => setTab(key)}
                    style={[
                      styles.desktopNavItem,
                      { borderBottomColor: active ? colors.accent : 'transparent' },
                    ]}
                  >
                    <Icon
                      size={14}
                      color={active ? colors.accent : colors.textSecondary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        TYPOGRAPHY.monoSmall,
                        { color: active ? colors.accent : colors.textSecondary, fontSize: 10 },
                      ]}
                    >
                      {label.toUpperCase()}
                    </Text>
                  </Pressable>
                );
              })}

              <Pressable
                onPress={() => setMoreOpen(true)}
                accessibilityLabel="Abrir mais seções"
                style={[
                  styles.desktopNavItem,
                  { borderBottomColor: isDesktopMoreActive ? colors.accent : 'transparent' },
                ]}
              >
                <MoreHorizontal
                  size={14}
                  color={isDesktopMoreActive ? colors.accent : colors.textSecondary}
                  strokeWidth={ICON_STROKE_WIDTH}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    TYPOGRAPHY.monoSmall,
                    {
                      color: isDesktopMoreActive ? colors.accent : colors.textSecondary,
                      fontSize: 10,
                    },
                  ]}
                >
                  MAIS
                </Text>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.headerRight}>
            <Pressable
              onPress={() => setSearchOpen(true)}
              style={styles.iconBtn}
              accessibilityLabel="Buscar"
            >
              <Search size={18} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>

            <Pressable
              onPress={() => setTab('profile')}
              style={styles.profileTrigger}
              accessibilityLabel="Abrir perfil"
            >
              <AvatarBadge
                name={user.display_name}
                avatarUrl={user.avatar_url}
                accentColor={partnerColor}
                size={26}
              />
              <View style={styles.profileNameWrap}>
                <Text
                  numberOfLines={1}
                  style={[
                    TYPOGRAPHY.monoSmall,
                    { color: tab === 'profile' ? colors.accent : colors.textSecondary },
                  ]}
                >
                  {user.display_name.toUpperCase()}
                </Text>
                {user.status_note ? (
                  <Text
                    style={[
                      styles.profileStatus,
                      { color: colors.textMuted },
                    ]}
                    numberOfLines={1}
                  >
                    {user.status_note}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          </View>
        </View>
      </View>

      <View style={styles.bodyWrapper}>
        <View style={styles.content}>
          {tab === 'feed' ? (
            <FeedScreen currentUser={user} onNavigate={(target) => setTab(target)} />
          ) : null}
          {tab === 'calendar' ? <CalendarScreen /> : null}
          {tab === 'photos' ? <PhotosScreen onNavigate={(target) => setTab(target)} /> : null}
          {tab === 'collections' ? <CollectionsScreen currentUser={user} /> : null}
          {tab === 'places' ? <PlacesScreen currentUser={user} /> : null}
          {tab === 'trips' ? <TripsScreen /> : null}
          {tab === 'checklist' ? <ChecklistScreen /> : null}
          {tab === 'milestones' ? <MilestonesScreen /> : null}
          {tab === 'goals' ? <GoalsScreen /> : null}
          {tab === 'capsules' ? <CapsulesScreen /> : null}
          {tab === 'retrospectives' ? <RetrospectivesScreen /> : null}
          {tab === 'wishlist' ? <WishlistScreen currentUser={user} /> : null}
          {tab === 'soundtrack' ? <SoundtrackScreen /> : null}
          {tab === 'games' ? <GamesScreen currentUser={user} /> : null}
          {tab === 'profile' ? (
            <ProfileScreen
              currentUser={user}
              onUserUpdated={setUser}
              onLogout={() => void handleLogout()}
            />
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
          <View style={styles.mobileTabRow}>
            {MOBILE_PRIMARY_TABS.map(({ key, label, Icon }) => {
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
                        fontSize: 10,
                      },
                    ]}
                  >
                    {label.toUpperCase()}
                  </Text>
                </Pressable>
              );
            })}

            <Pressable onPress={() => setMoreOpen(true)} style={styles.tabItem}>
              <MoreHorizontal
                size={18}
                color={isMoreActive ? colors.accent : colors.textSecondary}
                strokeWidth={ICON_STROKE_WIDTH}
              />
              <Text
                style={[
                  TYPOGRAPHY.monoSmall,
                  {
                    color: isMoreActive ? colors.accent : colors.textSecondary,
                    marginTop: 4,
                    fontSize: 10,
                  },
                ]}
              >
                MAIS
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <GlobalSearchModal
        visible={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={(target) => setTab(target)}
      />

      <Modal
        visible={moreOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMoreOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setMoreOpen(false)}>
          <Pressable
            onPress={() => {}}
            style={[
              styles.moreSheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom, SPACING.lg),
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>MAIS</Text>
              <Pressable onPress={() => setMoreOpen(false)} style={styles.iconBtn}>
                <X size={18} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
              </Pressable>
            </View>
            <HairlineDivider />
            <ScrollView style={{ maxHeight: 440 }} showsVerticalScrollIndicator={false}>
              {activeMoreItems.map(({ key, label, Icon }) => {
                const active = tab === key;
                return (
                  <Pressable
                    key={key}
                    onPress={() => {
                      setTab(key);
                      setMoreOpen(false);
                    }}
                    style={[styles.moreRow, { borderBottomColor: colors.border }]}
                  >
                    <Icon
                      size={18}
                      color={active ? colors.accent : colors.textPrimary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                    <Text
                      style={[
                        TYPOGRAPHY.bodyUi,
                        { color: active ? colors.accent : colors.textPrimary },
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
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
    maxWidth: 1180,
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
    gap: 10,
    flexShrink: 1,
  },
  desktopNavItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 8,
    borderBottomWidth: 2,
    flexShrink: 0,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  profileTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  profileNameWrap: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: 1,
  },
  profileStatus: {
    fontFamily: FONTS.serifItalic,
    fontSize: 10,
    lineHeight: 12,
    maxWidth: 110,
  },
  iconBtn: {
    padding: 4,
  },
  bodyWrapper: {
    flex: 1,
    width: '100%',
  },
  content: {
    flex: 1,
    width: '100%',
  },
  tabBar: {
    borderTopWidth: 1,
    paddingTop: SPACING.sm,
  },
  mobileTabRow: {
    flexDirection: 'row',
    width: '100%',
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(31, 30, 28, 0.25)',
    justifyContent: 'flex-end',
  },
  moreSheet: {
    borderTopWidth: 1,
    borderTopLeftRadius: RADII.card,
    borderTopRightRadius: RADII.card,
    paddingHorizontal: SPACING.screen,
    paddingTop: SPACING.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: SPACING.sm,
  },
  moreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
});
