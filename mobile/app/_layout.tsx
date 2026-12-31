import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { I18nManager, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { BarProvider } from '@/src/Bar';
import { TalkProvider, useTalk } from '@/src/Talk';
import { useColors } from '@/src/theme';

SplashScreen.preventAutoHideAsync();
// Red is always on the left, also on a phone set to Persian or Arabic. This call covers the native
// parts from the next launch on, `direction` below covers our own layout from the first.
I18nManager.allowRTL(false);

export default function Layout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <BarProvider>
        <TalkProvider>
          <Screens />
        </TalkProvider>
      </BarProvider>
    </GestureHandlerRootView>
  );
}

function Screens() {
  const { booted } = useTalk();
  const colors = useColors();

  useEffect(() => {
    if (booted) SplashScreen.hide();
  }, [booted]);

  if (!booted) return null;
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.ground, direction: 'ltr' } }}>
        <Stack.Screen name="show/[turn]" options={{ animation: 'fade' }} />
      </Stack>
    </>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, direction: 'ltr' } });
