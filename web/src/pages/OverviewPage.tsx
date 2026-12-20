import { NavLink } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import StopRounded from '@mui/icons-material/StopRounded';
import RestartAltRounded from '@mui/icons-material/RestartAltRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import SpeakerRounded from '@mui/icons-material/SpeakerRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';
import CloseRounded from '@mui/icons-material/CloseRounded';
import GraphicEqRounded from '@mui/icons-material/GraphicEqRounded';
import PageHeader from '../components/PageHeader';
import SectionPanel from '../components/SectionPanel';
import { useAppData } from '../state/AppDataContext';
import { errorMessage, formatClock, formatDate, formatUptime, presentStatus } from '../utils';

export default function OverviewPage() {
  const { status, config, offline, lastSyncAt, control, controlling, notify, handleApiError, refreshStatus } = useAppData();
  const meta = presentStatus(status, offline);

  async function runControl(action: 'start' | 'stop' | 'restart') {
    if (controlling) return;
    try {
      const result = await control(action);
      if (action === 'stop') notify('服务已停止。', 'info');
      else if (result?.state === 'error') notify('服务返回连接错误，请查看运行日志。', 'error');
      else notify(action === 'restart' ? '正在重启服务并重新连接小爱音箱…' : '正在启动服务并连接小爱音箱…', 'success');
    } catch (error) {
      if (handleApiError(error)) return;
      notify(errorMessage(error), 'error');
    }
  }

  const recent = Array.isArray(status?.recent) ? status.recent.slice(-5) : [];
  const stats = status?.stats;
  const active = status?.state === 'running';
  const stopped = !status || status.state === 'stopped' || status.state === 'setup_required';
  const configSteps = [
    {
      label: '小米账号与音箱',
      detail: config?.xiaomi.did ? `已选择 ${config.xiaomi.deviceName || config.xiaomi.did}` : '还没有选择要连接的音箱',
      done: Boolean(config?.xiaomi.userId && config?.xiaomi.did),
      to: '/settings/xiaomi',
    },
    {
      label: 'DeepSeek 模型',
      detail: config?.deepseek.hasApiKey ? `API Key ${config.deepseek.apiKeyHint} · ${config.deepseek.model}` : '还没有填入 API Key',
      done: Boolean(config?.deepseek.hasApiKey),
      to: '/settings/deepseek',
    },
    {
      label: '后台监听服务',
      detail: active ? `运行中 · 已连接 ${status?.device?.name || config?.xiaomi.deviceName || '小爱音箱'}` : status?.message || '保存配置后会自动启动',
      done: active,
      to: active ? '/logs' : '/settings/xiaomi',
    },
  ];

  return (
    <>
      <PageHeader
        index="01"
        section="监控"
        title="运行总览"
        description="先看服务有没有在听，再看最近聊了什么。下面的数据每两秒从 NAS 自动刷新。"
      />

      {offline ? (
        <Alert severity="warning" sx={{ mb: 2.2 }}>
          NAS 上的管理接口暂时没有响应，当前显示的是上一次成功获取的数据。
        </Alert>
      ) : null}

      <Paper className="status-rail overview-rail" elevation={0}>
        <Box className="overview-rail-grid">
          <Box className="rail-state">
            <Box className={`rail-symbol is-${meta.tone}`}>
              {active ? <GraphicEqRounded sx={{ fontSize: 33 }} /> : <SpeakerRounded sx={{ fontSize: 33 }} />}
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography className="rail-kicker">SERVICE STATUS / 当前状态</Typography>
              <Typography component="h2" className="rail-headline">
                {meta.headline}
              </Typography>
              <Typography className="rail-message">
                {status?.message || (offline ? '请确认 NAS 仍在运行。' : '还没有读取到服务信息。')}
              </Typography>
            </Box>
          </Box>

          <Box className="rail-metrics">
            <Box className="stat-cell">
              <Typography className="stat-label">已播报回答</Typography>
              <Typography className="metric-number">{stats?.repliesDelivered ?? 0}</Typography>
            </Box>
            <Box className="stat-cell">
              <Typography className="stat-label">收到的提问</Typography>
              <Typography className="metric-number">{stats?.messagesReceived ?? 0}</Typography>
            </Box>
            <Box className="stat-cell">
              <Typography className="stat-label">本轮异常</Typography>
              <Typography className="metric-number">{stats?.errors ?? 0}</Typography>
            </Box>
            <Box className="stat-cell">
              <Typography className="stat-label">已运行</Typography>
              <Typography className="metric-number metric-text">{status ? formatUptime(status.uptimeMs) : '—'}</Typography>
            </Box>
          </Box>

          <Stack className="rail-actions" direction={{ xs: 'row', md: 'column' }} spacing={1}>
            {stopped ? (
              <Button
                variant="contained"
                color="primary"
                startIcon={controlling === 'start' ? null : <PlayArrowRounded />}
                disabled={Boolean(controlling)}
                onClick={() => void runControl('start')}
              >
                {controlling === 'start' ? '启动中…' : '启动服务'}
              </Button>
            ) : (
              <>
                <Button
                  variant="outlined"
                  className="rail-button"
                  startIcon={controlling === 'restart' ? null : <RestartAltRounded />}
                  disabled={Boolean(controlling)}
                  onClick={() => void runControl('restart')}
                >
                  {controlling === 'restart' ? '重启中…' : '重启服务'}
                </Button>
                <Button
                  variant="outlined"
                  className="rail-button"
                  startIcon={controlling === 'stop' ? null : <StopRounded />}
                  disabled={Boolean(controlling)}
                  onClick={() => void runControl('stop')}
                >
                  {controlling === 'stop' ? '停止中…' : '停止服务'}
                </Button>
              </>
            )}
          </Stack>
        </Box>

        <Box className="rail-meta-row">
          <Box>
            <span className="rail-meta-label">连接设备</span>
            <strong>
              {status?.device?.name || config?.xiaomi.deviceName || '—'}
              {status?.device ? (
                <span className={`device-online ${status.device.online === false ? 'is-offline' : ''}`}>
                  <i />
                  {status.device.online === null ? '状态未知' : status.device.online ? '在线' : '离线'}
                </span>
              ) : null}
            </strong>
          </Box>
          <Box>
            <span className="rail-meta-label">最近回答</span>
            <strong>{status?.stats.lastReplyAt ? formatDate(status.stats.lastReplyAt) : '尚未回答'}</strong>
          </Box>
          <Box>
            <span className="rail-meta-label">最近询问</span>
            <strong>{status?.stats.lastQueryAt ? formatDate(status.stats.lastQueryAt) : '尚未收到'}</strong>
          </Box>
          <Box>
            <span className="rail-meta-label">数据同步</span>
            <strong>{lastSyncAt ? formatClock(lastSyncAt) : '等待同步'}</strong>
          </Box>
          <Tooltip title="立即刷新">
            <IconButton
              size="small"
              aria-label="刷新服务状态"
              onClick={() => void refreshStatus()}
              sx={{ color: '#386456', border: '1px solid #D3DDD6', borderRadius: '6px', background: '#F7FAF6' }}
            >
              <RestartAltRounded sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
        </Box>
      </Paper>

      {status?.lastError && status.state !== 'running' ? (
        <Alert severity={status.state === 'error' ? 'error' : 'info'} sx={{ mt: 2.2 }}>
          <strong>最近一次错误：</strong>
          {status.lastError}
        </Alert>
      ) : null}

      <Box className="overview-columns">
        <SectionPanel
          eyebrow="RECENT / 最新 5 条"
          title="最近对话"
          description="提问和回答按发生顺序排列；完整格式与耗时在「最近对话」页。"
          action={
            <Button component={NavLink} to="/conversations" size="small" endIcon={<ArrowForwardRounded />}>
              全部记录
            </Button>
          }
          sx={{ minWidth: 0 }}
        >
          {recent.length === 0 ? (
            <Box className="empty-well">
              <GraphicEqRounded sx={{ fontSize: 30, color: '#A39B8B' }} />
              <Typography className="empty-title">这里还没有对话</Typography>
              <Typography className="empty-copy">
                配好小米音箱和 DeepSeek 之后，对音箱说一声“小爱同学，请……”，回答就会出现在这里。
              </Typography>
            </Box>
          ) : (
            <Box>
              {recent.map((entry) => (
                <Box key={entry.id} className={`transcript-line${entry.role === 'user' ? ' is-question' : ''}`}>
                  <Box className="transcript-speaker">
                    <span className="speaker-index">{entry.role === 'user' ? 'Q' : 'A'}</span>
                    <span>{entry.role === 'user' ? '你的提问' : '小爱的回答'}</span>
                    <time>{formatClock(entry.at)}</time>
                  </Box>
                  <Box className="transcript-body-wrap">
                    <Typography className="transcript-body">{entry.text}</Typography>
                    {entry.role === 'assistant' ? (
                      <Box className="transcript-tags">
                        {entry.status === 'fallback' ? <Chip size="small" label="兜底回答" color="warning" variant="outlined" /> : null}
                        {entry.status === 'error' ? <Chip size="small" label="回答失败" color="error" variant="outlined" /> : null}
                        {entry.latencyMs ? <span>DeepSeek · {entry.latencyMs} ms</span> : null}
                      </Box>
                    ) : null}
                  </Box>
                </Box>
              ))}
            </Box>
          )}
        </SectionPanel>

        <Box className="overview-side">
          <SectionPanel eyebrow="CHECKLIST / 接通清单" title="还差哪一步？">
            <Stack divider={<Divider flexItem />} className="check-list">
              {configSteps.map((step) => (
                <Box component={NavLink} to={step.to} key={step.label} className="check-row">
                  <span className={`check-mark${step.done ? ' is-done' : ''}`}>
                    {step.done ? <CheckRounded sx={{ fontSize: 15 }} /> : <CloseRounded sx={{ fontSize: 15 }} />}
                  </span>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography className="check-label">{step.label}</Typography>
                    <Typography className="check-detail">{step.detail}</Typography>
                  </Box>
                  <ArrowForwardRounded sx={{ fontSize: 17, color: '#8A9189' }} />
                </Box>
              ))}
            </Stack>
          </SectionPanel>

          <Box className="ink-note">
            <Typography className="ink-note-kicker">说话小抄</Typography>
            <Typography className="serif-note ink-note-title">先叫“小爱同学”，再把话接着说下去。</Typography>
            <Typography className="ink-note-copy">
              云端语音识别可能先给出一句回应；服务看到新的提问后，会请 DeepSeek 想好答案，再由同一台音箱播报出来。请等一等再追问。
            </Typography>
            <Button
              component={NavLink}
              to="/guide"
              variant="outlined"
              size="small"
              endIcon={<ArrowForwardRounded />}
              sx={{ mt: 2, color: '#F7EAD8', borderColor: 'rgba(247,234,216,0.32)' }}
            >
              打开使用说明
            </Button>
          </Box>
        </Box>
      </Box>
    </>
  );
}
