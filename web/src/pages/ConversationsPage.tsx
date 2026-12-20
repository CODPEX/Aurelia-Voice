import { useMemo, useState } from 'react';
import { Box, Button, Chip, InputAdornment, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import SearchRounded from '@mui/icons-material/SearchRounded';
import RefreshRounded from '@mui/icons-material/RefreshRounded';
import ForumOutlined from '@mui/icons-material/ForumOutlined';
import PageHeader from '../components/PageHeader';
import SectionPanel from '../components/SectionPanel';
import { useAppData } from '../state/AppDataContext';
import { formatDate, formatUptime } from '../utils';

type RoleFilter = 'all' | 'user' | 'assistant';

export default function ConversationsPage() {
  const { status, refreshStatus, notify } = useAppData();
  const [role, setRole] = useState<RoleFilter>('all');
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const recent = Array.isArray(status?.recent) ? status.recent : [];
  const questions = recent.filter((entry) => entry.role === 'user').length;
  const answers = recent.length - questions;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return recent
      .filter((entry) => role === 'all' || entry.role === role)
      .filter((entry) => !needle || entry.text.toLowerCase().includes(needle))
      .slice()
      .reverse();
  }, [query, recent, role]);

  async function refresh() {
    setRefreshing(true);
    try {
      await refreshStatus();
      notify('对话记录已刷新。', 'info');
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <>
      <PageHeader
        index="02"
        section="监控"
        title="对话存档"
        description="这是服务最近处理过的问答。点一下分类就能只看你的提问，或只看小爱播报出去的回答。"
        actions={
          <Button variant="outlined" startIcon={<RefreshRounded />} disabled={refreshing} onClick={() => void refresh()}>
            {refreshing ? '刷新中…' : '刷新记录'}
          </Button>
        }
      />

      <Box className="conversation-summary">
        <Box>
          <span>保留的最近记录</span>
          <strong>{recent.length}</strong>
          <em>条</em>
        </Box>
        <Box>
          <span>其中提问</span>
          <strong>{questions}</strong>
          <em>条</em>
        </Box>
        <Box>
          <span>其中回答</span>
          <strong>{answers}</strong>
          <em>条</em>
        </Box>
        <Box className="summary-note">
          <span>本次运行</span>
          <strong>{formatUptime(status?.uptimeMs || 0)}</strong>
          <em>记录只保留本次进程最近的一部分，重启服务后会清空。</em>
        </Box>
      </Box>

      <SectionPanel className="transcript-panel">
        <Box className="filter-bar">
          <TextField
            size="small"
            label="筛选记录"
            placeholder="输入关键词，比如“月亮”"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            sx={{ width: { xs: '100%', sm: 300 } }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchRounded sx={{ fontSize: 19, color: '#7B837C' }} />
                  </InputAdornment>
                ),
              },
            }}
          />
          <ToggleButtonGroup
            exclusive
            size="small"
            value={role}
            onChange={(_, value: RoleFilter | null) => {
              if (value) setRole(value);
            }}
            aria-label="按说话人筛选"
          >
            <ToggleButton value="all">全部 {recent.length}</ToggleButton>
            <ToggleButton value="user">我的提问 {questions}</ToggleButton>
            <ToggleButton value="assistant">小爱的回答 {answers}</ToggleButton>
          </ToggleButtonGroup>
        </Box>

        {filtered.length === 0 ? (
          <Box className="empty-well is-roomy">
            <ForumOutlined sx={{ fontSize: 35, color: '#9A927F' }} />
            <Typography className="empty-title">{recent.length === 0 ? '还没有可回看的对话' : '没有符合条件的记录'}</Typography>
            <Typography className="empty-copy">
              {recent.length === 0
                ? '对音箱说出包含唤醒词的请求，等到 DeepSeek 的回答播报完成，就有内容会出现在这里。'
                : '换个关键词或切回“全部”，就能看到其余记录。'}
            </Typography>
          </Box>
        ) : (
          <Box className="transcript-feed">
            {filtered.map((entry) => (
              <Box key={entry.id} component="article" className={`transcript-card is-${entry.role}`}>
                <Box className="transcript-card-head">
                  <Box className="transcript-card-who">
                    <span>{entry.role === 'user' ? 'Q' : 'A'}</span>
                    <strong>{entry.role === 'user' ? '你的提问' : '小爱的回答'}</strong>
                  </Box>
                  <Box className="transcript-card-meta">
                    {entry.role === 'assistant' && entry.status === 'fallback' ? (
                      <Chip size="small" label="兜底回答" color="warning" variant="outlined" />
                    ) : null}
                    {entry.role === 'assistant' && entry.status === 'error' ? (
                      <Chip size="small" label="回答失败" color="error" variant="outlined" />
                    ) : null}
                    {entry.role === 'assistant' && entry.status === 'ok' ? <span>DeepSeek</span> : null}
                    {entry.role === 'assistant' && entry.latencyMs ? <span>{entry.latencyMs} ms</span> : null}
                    <time>{formatDate(entry.at)}</time>
                  </Box>
                </Box>
                <Typography className="transcript-card-text">{entry.text}</Typography>
              </Box>
            ))}
          </Box>
        )}
      </SectionPanel>
    </>
  );
}
