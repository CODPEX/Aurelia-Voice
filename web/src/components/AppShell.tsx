import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AppBar,
  Box,
  Button,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import SpaceDashboardOutlined from '@mui/icons-material/SpaceDashboardOutlined';
import ForumOutlined from '@mui/icons-material/ForumOutlined';
import SubjectRounded from '@mui/icons-material/SubjectRounded';
import SpeakerOutlined from '@mui/icons-material/SpeakerOutlined';
import MemoryOutlined from '@mui/icons-material/MemoryOutlined';
import TuneRounded from '@mui/icons-material/TuneRounded';
import MenuBookOutlined from '@mui/icons-material/MenuBookOutlined';
import MenuRounded from '@mui/icons-material/MenuRounded';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import SyncRounded from '@mui/icons-material/SyncRounded';
import BrandMark from './BrandMark';
import StatusPill from './StatusPill';
import { useAppData } from '../state/AppDataContext';
import { formatClock, presentStatus } from '../utils';

const DRAWER_WIDTH = 248;

const navigation = [
  {
    label: '监控',
    items: [
      { to: '/overview', label: '运行总览', icon: SpaceDashboardOutlined },
      { to: '/conversations', label: '最近对话', icon: ForumOutlined },
      { to: '/logs', label: '运行日志', icon: SubjectRounded },
    ],
  },
  {
    label: '接入配置',
    items: [
      { to: '/settings/xiaomi', label: '小米音箱', icon: SpeakerOutlined },
      { to: '/settings/deepseek', label: 'DeepSeek 模型', icon: MemoryOutlined },
      { to: '/settings/behavior', label: '对话与播报', icon: TuneRounded },
    ],
  },
  {
    label: '使用',
    items: [{ to: '/guide', label: '使用说明', icon: MenuBookOutlined }],
  },
];

const pageTitles: Record<string, string> = {
  '/overview': '运行总览',
  '/conversations': '最近对话',
  '/logs': '运行日志',
  '/settings/xiaomi': '小米音箱',
  '/settings/deepseek': 'DeepSeek 模型',
  '/settings/behavior': '对话与播报',
  '/guide': '使用说明',
};

interface AppShellProps {
  onLogout: () => Promise<void>;
}

export default function AppShell({ onLogout }: AppShellProps) {
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { status, offline, lastSyncAt, refreshStatus, loading, draft, reloadConfig, notify } = useAppData();
  const meta = presentStatus(status, offline);
  const pageTitle = pageTitles[location.pathname] || '控制台';

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const nav = (
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column' }}>
      <Box sx={{ px: 2.5, pt: 3.2, pb: 2.2 }}>
        <BrandMark inverse />
      </Box>
      <Box sx={{ flex: 1, overflowY: 'auto', pb: 2 }}>
        {navigation.map((group) => (
          <Box key={group.label}>
            <Typography className="nav-group-label">{group.label}</Typography>
            <List disablePadding>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to;
                return (
                  <ListItemButton
                    key={item.to}
                    component={NavLink}
                    to={item.to}
                    selected={active}
                    className={`nav-item${active ? ' is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                  >
                    <ListItemIcon>
                      <Icon sx={{ fontSize: 20 }} />
                    </ListItemIcon>
                    <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontSize: 'inherit', fontWeight: 'inherit' } } }} />
                  </ListItemButton>
                );
              })}
            </List>
          </Box>
        ))}
      </Box>
      <Box sx={{ mx: 2, mb: 2.2, pt: 1.7, borderTop: '1px solid rgba(255,255,255,0.11)' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <span className={`tone-dot is-${meta.tone}`} aria-hidden="true" />
          <Typography sx={{ color: '#D8E2DC', fontSize: '0.76rem', fontWeight: 650 }}>
            {meta.headline}
          </Typography>
        </Box>
        <Typography sx={{ mt: 1.2, color: '#81968D', fontSize: '0.67rem', lineHeight: 1.65 }}>
          单台音箱 · 数据留在 NAS
          <br />
          v2.0 / CODPEX
        </Typography>
      </Box>
    </Box>
  );

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <Box className="app-canvas" sx={{ display: 'flex', minHeight: '100vh' }}>
      {desktop ? (
        <Drawer
          variant="permanent"
          sx={{
            width: DRAWER_WIDTH,
            flexShrink: 0,
            '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' },
          }}
          slotProps={{ paper: { className: 'nav-rail' } }}
        >
          {nav}
        </Drawer>
      ) : (
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          ModalProps={{ keepMounted: true }}
          sx={{ '& .MuiDrawer-paper': { width: 272, boxSizing: 'border-box', border: 0 } }}
          slotProps={{ paper: { className: 'nav-rail' } }}
        >
          {nav}
        </Drawer>
      )}
      <Box className="app-main" sx={{ flex: 1 }}>
        <AppBar position="sticky" elevation={0} className="topbar" sx={{ color: 'text.primary' }}>
          <Toolbar sx={{ minHeight: { xs: 58, md: 62 }, gap: 1.3, px: { xs: '14px !important', md: '28px !important' } }}>
            {!desktop ? (
              <IconButton edge="start" aria-label="打开导航" onClick={() => setMobileOpen(true)} sx={{ color: '#253B36' }}>
                <MenuRounded />
              </IconButton>
            ) : null}
            <Box sx={{ display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 1 }}>
              <Typography
                component="span"
                sx={{ display: { xs: 'none', sm: 'inline' }, color: '#7D8178', fontSize: '0.77rem', fontWeight: 650 }}
              >
                控制台
              </Typography>
              <Typography component="span" sx={{ display: { xs: 'none', sm: 'inline' }, color: '#B1A999' }}>
                /
              </Typography>
              <Typography component="span" sx={{ color: '#172622', fontSize: '0.84rem', fontWeight: 750 }} data-testid="current-page">
                {pageTitle}
              </Typography>
            </Box>
            <Box sx={{ flex: 1 }} />
            <Typography
              component="span"
              sx={{ display: { xs: 'none', lg: 'inline' }, color: '#727B74', fontSize: '0.72rem' }}
              data-testid="last-sync"
            >
              {lastSyncAt ? `刚刚同步 ${formatClock(lastSyncAt)}` : '等待首次同步'}
            </Typography>
            <Tooltip title="立即刷新状态与日志">
              <IconButton
                size="small"
                aria-label="刷新状态"
                onClick={() => {
                  void refreshStatus();
                  notify('已刷新服务状态', 'info');
                }}
                sx={{ color: '#596762' }}
              >
                <SyncRounded sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
            <StatusPill status={status} offline={offline} compact />
            <Button
              color="inherit"
              size="small"
              startIcon={<LogoutRounded sx={{ fontSize: '17px !important' }} />}
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              sx={{ minHeight: 32, ml: 0.4, px: { xs: 1, sm: 1.4 }, color: '#465650', fontSize: '0.79rem' }}
            >
              <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                {loggingOut ? '退出中' : '退出'}
              </Box>
              <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>
                退出
              </Box>
            </Button>
          </Toolbar>
        </AppBar>
        <Box className="page-wrap">
          {loading ? (
            <Box sx={{ py: 12, textAlign: 'center' }}>
              <div className="guest-mark" style={{ color: '#C84518', justifyContent: 'center' }}>
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
              <Typography sx={{ mt: 2, color: '#65726C', fontSize: '0.85rem' }}>正在读取控制台数据…</Typography>
            </Box>
          ) : !draft ? (
            <Box sx={{ py: 9, maxWidth: 520, mx: 'auto', textAlign: 'center' }}>
              <Typography component="h1" className="display-title" sx={{ fontSize: '1.7rem' }}>
                配置还没有载入
              </Typography>
              <Typography sx={{ mt: 1.2, color: 'text.secondary' }}>无法读取已保存的配置，请检查 NAS 服务后重试。</Typography>
              <Button
                variant="contained"
                sx={{ mt: 2.5 }}
                onClick={() => {
                  void reloadConfig();
                }}
              >
                重新读取
              </Button>
            </Box>
          ) : (
            <Outlet />
          )}
        </Box>
      </Box>
    </Box>
  );
}
