import { useMemo, useState } from 'react';
import { Box, Button, InputAdornment, TextField, Typography } from '@mui/material';
import SearchRounded from '@mui/icons-material/SearchRounded';
import RefreshRounded from '@mui/icons-material/RefreshRounded';
import PageHeader from '../components/PageHeader';
import SectionPanel from '../components/SectionPanel';
import { useAppData } from '../state/AppDataContext';
import { formatClock } from '../utils';

const levelFilters = [
  { value: 'all', label: '全部' },
  { value: 'info', label: '信息' },
  { value: 'success', label: '成功' },
  { value: 'warn', label: '注意' },
  { value: 'error', label: '错误' },
] as const;

const levelNames: Record<string, string> = {
  info: '信息',
  success: '成功',
  warn: '注意',
  error: '错误',
  debug: '调试',
};

export default function LogsPage() {
  const { logs, refreshLogs, notify, lastSyncAt } = useAppData();
  const [level, setLevel] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const counts = useMemo(() => {
    return logs.reduce<Record<string, number>>((acc, entry) => {
      acc[entry.level] = (acc[entry.level] || 0) + 1;
      return acc;
    }, {});
  }, [logs]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return logs.filter((entry) => {
      if (level !== 'all' && entry.level !== level) return false;
      return !needle || entry.msg.toLowerCase().includes(needle);
    });
  }, [level, logs, query]);

  async function refresh() {
    setRefreshing(true);
    try {
      await refreshLogs();
      notify('日志已刷新。', 'info');
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <>
      <PageHeader
        index="03"
        section="监控"
        title="运行日志"
        description="登录小米账号、识别音箱、请求 DeepSeek 和播报时发生的事情都记在这里。排查问题先看标了“错误”或“注意”的行。"
        actions={
          <Button variant="outlined" startIcon={<RefreshRounded />} disabled={refreshing} onClick={() => void refresh()}>
            {refreshing ? '读取中…' : '刷新日志'}
          </Button>
        }
      />

      <SectionPanel className="log-book-panel">
        <Box className="log-book-head">
          <Box className="log-book-title">
            <span className="book-spine" aria-hidden="true" />
            <Box>
              <Typography className="panel-eyebrow" sx={{ color: '#D2B8A3' }}>
                ACTIVITY BOOK / 本次运行
              </Typography>
              <Typography component="h2" sx={{ mt: 0.5, color: '#FFF4E3', fontSize: '1.2rem', fontWeight: 800 }}>
                最近 {logs.length} 条 · 每 2 秒同步
              </Typography>
            </Box>
          </Box>
          <Box className="log-book-counts">
            {(['success', 'info', 'warn', 'error'] as const).map((item) => (
              <Box key={item}>
                <span className={`count-dot is-${item}`} />
                <span>{levelNames[item]}</span>
                <strong>{counts[item] || 0}</strong>
              </Box>
            ))}
          </Box>
        </Box>

        <Box className="log-toolbar">
          <TextField
            size="small"
            label="在日志里查找"
            placeholder="例如：登录、DeepSeek、播报"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            sx={{ width: { xs: '100%', sm: 300 } }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchRounded sx={{ fontSize: 19, color: '#8A9E95' }} />
                  </InputAdornment>
                ),
              },
            }}
          />
          <Box className="log-filter-row" role="group" aria-label="按日志级别筛选">
            {levelFilters.map((item) => (
              <button
                type="button"
                key={item.value}
                className={level === item.value ? 'is-active' : ''}
                onClick={() => setLevel(item.value)}
              >
                {item.label}
                {item.value !== 'all' ? <small>{counts[item.value] || 0}</small> : null}
              </button>
            ))}
          </Box>
        </Box>

        <Box className="log-panel log-book" role="log" aria-label="服务运行日志">
          {filtered.length === 0 ? (
            <Box className="log-empty">
              <Typography sx={{ color: '#D6E2DB', fontSize: '0.93rem', fontWeight: 650 }}>
                {logs.length === 0 ? '还没有日志' : '没有符合条件的日志'}
              </Typography>
              <Typography sx={{ mt: 0.8, color: '#819A90', fontSize: '0.78rem' }}>
                {logs.length === 0 ? '服务开始处理请求或发生异常后，这里会出现记录。' : '换一个级别或关键词再试试。'}
              </Typography>
            </Box>
          ) : (
            filtered.map((entry, index) => (
              <Box key={entry.id} component="div" className="log-line" data-level={entry.level}>
                <span className="log-index">{String(index + 1).padStart(3, '0')}</span>
                <time className="log-time">{formatClock(entry.ts)}</time>
                <span className={`log-level level-${entry.level}`}>{levelNames[entry.level] || entry.level}</span>
                <span className="log-message">{entry.msg}</span>
              </Box>
            ))
          )}
        </Box>
        <Box className="log-book-foot">
          <span>接口按会话保留最近 250 条</span>
          <span>{lastSyncAt ? `界面同步于 ${formatClock(lastSyncAt)}` : '等待同步'}</span>
        </Box>
      </SectionPanel>
    </>
  );
}
