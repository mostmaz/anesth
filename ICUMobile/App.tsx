/**
 * ICU Manager Mobile — bedside-first redesign.
 */

import React, { useEffect } from 'react';
import { ActivityIndicator, StatusBar, View, useColorScheme } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeProvider, useTokens } from './src/theme/ThemeContext';
import { useICU } from './src/data/mockICU';
import { LoginScreen } from './src/screens/LoginScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { PatientDetailScreen } from './src/screens/PatientDetailScreen';
import { TweaksScreen } from './src/screens/TweaksScreen';
import { ChangePasswordScreen } from './src/screens/ChangePasswordScreen';
import { Toasts } from './src/components/Toasts';
import { OfflineBanner } from './src/components/OfflineBanner';
import { initFcm } from './src/notifications/fcm';
import { installErrorReporter } from './src/offline/errorReporter';

// Unexpected errors are reported to our own server (no patient data).
installErrorReporter();

function AppShell() {
  const t = useTokens();
  const view = useICU(s => s.view);
  const isAuthed = useICU(s => !!s.user);
  const user = useICU(s => s.user);
  const mode = useICU(s => s.mode);
  const mustChangePassword = useICU(s => s.mustChangePassword);
  const restoring = useICU(s => s.restoring);
  const restoreSession = useICU(s => s.restoreSession);
  const pushToast = useICU(s => s.pushToast);
  const tickVitals = useICU(s => s.tickVitals);
  const insets = useSafeAreaInsets();
  const isDark = useColorScheme() === 'dark';

  // At launch: sign back in if this device was asked to remember the session.
  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  // Live vitals ticker — 1.5s drift
  useEffect(() => {
    if (!isAuthed) return;
    const handle = setInterval(() => tickVitals(), 1500);
    return () => clearInterval(handle);
  }, [isAuthed, tickVitals]);

  // Register for push notifications once signed in (live mode only).
  useEffect(() => {
    if (!user || mode !== 'live') return;
    initFcm(user.id, (title, body) => pushToast({ tone: 'info', msg: body ? `${title}: ${body}` : title }));
  }, [user, mode, pushToast]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={t.surface}
      />
      <OfflineBanner />
      {(() => {
        if (restoring) {
          return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.accent} /></View>;
        }
        if (!isAuthed) return <LoginScreen />;
        // An account still on the shared default password must set its own
        // before anything else is shown.
        if (mode === 'live' && mustChangePassword) return <ChangePasswordScreen forced />;
        if (mode === 'live' && view === 'password') return <ChangePasswordScreen />;
        if (view === 'patient') return <PatientDetailScreen />;
        if (view === 'tweaks') return <TweaksScreen />;
        return <DashboardScreen />;
      })()}
      <Toasts />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppShell />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
