import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { api } from './api';
import AppShell from './components/AppShell';
import { AppDataProvider } from './state/AppDataContext';
import LoginPage from './pages/LoginPage';
import OverviewPage from './pages/OverviewPage';
import ConversationsPage from './pages/ConversationsPage';
import LogsPage from './pages/LogsPage';
import GuidePage from './pages/GuidePage';
import XiaomiSettingsPage from './pages/XiaomiSettingsPage';
import DeepSeekSettingsPage from './pages/DeepSeekSettingsPage';
import BehaviorSettingsPage from './pages/BehaviorSettingsPage';
import { Box, Typography } from '@mui/material';
import BrandMark from './components/BrandMark';

type AuthState = 'checking' | 'guest' | 'authenticated';

export default function App() {
  const [auth, setAuth] = useState<AuthState>('checking');

  useEffect(() => {
    let active = true;
    void api<{ authenticated: boolean }>('/api/session')
      .then((session) => {
        if (active) setAuth(session.authenticated ? 'authenticated' : 'guest');
      })
      .catch(() => {
        if (active) setAuth('guest');
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleLogout() {
    try {
      await api('/api/logout', { method: 'POST' });
    } catch {
      // Clearing local state is still safe when the server is temporarily offline.
    }
    setAuth('guest');
  }

  if (auth === 'checking') {
    return (
      <Box className="boot-screen">
        <BrandMark />
        <div className="guest-mark" style={{ marginTop: 30, color: '#C84518' }}>
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
        <Typography sx={{ mt: 1.5, color: '#68756F', fontSize: '0.8rem' }}>正在检查管理会话…</Typography>
      </Box>
    );
  }

  if (auth === 'guest') return <LoginPage onSuccess={() => setAuth('authenticated')} />;

  return (
    <AppDataProvider onUnauthorized={() => setAuth('guest')}>
      <Routes>
        <Route element={<AppShell onLogout={handleLogout} />}>
          <Route index element={<Navigate to="/overview" replace />} />
          <Route path="overview" element={<OverviewPage />} />
          <Route path="conversations" element={<ConversationsPage />} />
          <Route path="logs" element={<LogsPage />} />
          <Route path="guide" element={<GuidePage />} />
          <Route path="settings">
            <Route index element={<Navigate to="/settings/xiaomi" replace />} />
            <Route path="xiaomi" element={<XiaomiSettingsPage />} />
            <Route path="deepseek" element={<DeepSeekSettingsPage />} />
            <Route path="behavior" element={<BehaviorSettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/overview" replace />} />
        </Route>
      </Routes>
    </AppDataProvider>
  );
}
