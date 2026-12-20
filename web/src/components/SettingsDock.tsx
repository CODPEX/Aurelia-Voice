import { useLocation, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import SaveRounded from '@mui/icons-material/SaveRounded';
import { ApiError } from '../api';
import { useAppData } from '../state/AppDataContext';
import { errorMessage } from '../utils';

const FIRST_PAGE_BY_FIELD: Record<string, string> = {
  'xiaomi.userId': '/settings/xiaomi',
  'xiaomi.authType': '/settings/xiaomi',
  'xiaomi.password': '/settings/xiaomi',
  'xiaomi.passToken': '/settings/xiaomi',
  'xiaomi.did': '/settings/xiaomi',
  'deepseek.apiKey': '/settings/deepseek',
  'deepseek.baseURL': '/settings/deepseek',
  'deepseek.model': '/settings/deepseek',
  'deepseek.systemPrompt': '/settings/behavior',
  'deepseek.triggerKeywords': '/settings/behavior',
  'deepseek.historyRounds': '/settings/behavior',
  'deepseek.maxReplyChars': '/settings/behavior',
};

export default function SettingsDock() {
  const { dirty, saving, saveConfig, fieldErrors, notify, handleApiError } = useAppData();
  const navigate = useNavigate();
  const location = useLocation();
  const errorKeys = Object.keys(fieldErrors);
  const firstErrorPage = errorKeys.length ? FIRST_PAGE_BY_FIELD[errorKeys[0]] : undefined;
  const errorHere = errorKeys.filter((key) => FIRST_PAGE_BY_FIELD[key] === location.pathname);

  async function handleSave() {
    if (saving) return;
    try {
      const result = await saveConfig();
      if (result.status?.state === 'error') {
        notify('配置已保存，但连接小爱音箱失败，请查看运行日志。', 'error');
      } else if (result.status?.state === 'running') {
        notify('配置已保存，服务正在运行。', 'success');
      } else {
        notify('配置已保存，正在连接小爱音箱…', 'success');
      }
      if (location.pathname !== '/overview') navigate('/overview');
    } catch (error) {
      if (handleApiError(error)) return;
      if (error instanceof ApiError && error.fields) {
        notify(errorKeys.length ? '有些字段需要修正，已标红。' : '请检查标红的填写项。', 'error');
        const target = FIRST_PAGE_BY_FIELD[Object.keys(error.fields)[0]];
        if (target && target !== location.pathname) navigate(target);
      } else {
        notify(errorMessage(error), 'error');
      }
    }
  }

  return (
    <Box className="save-dock" data-testid="save-dock">
      <Box sx={{ minWidth: 0 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <span className={`tone-dot is-${dirty ? 'pending' : saving ? 'pending' : 'idle'}`} />
          <Typography sx={{ fontSize: '0.82rem', fontWeight: 750, color: '#253832' }}>
            {saving ? '正在保存并重启服务…' : dirty ? '有尚未保存的修改' : '当前配置已同步'}
          </Typography>
        </Stack>
        <Typography sx={{ mt: 0.55, color: '#68736B', fontSize: '0.74rem', lineHeight: 1.5 }}>
          {errorKeys.length
            ? errorHere.length
              ? `本页有 ${errorHere.length} 项需要修正：${errorHere.map((key) => fieldErrors[key]).join('；')}`
              : '其他配置页有字段需要修正，点击保存可跳转。'
            : '保存时会重启后台监听，已保存的密钥留空即保持不变。'}
        </Typography>
      </Box>
      <Button
        variant="contained"
        startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SaveRounded />}
        disabled={saving || !dirty}
        onClick={() => void handleSave()}
        sx={{ minWidth: 152 }}
      >
        {saving ? '保存中…' : '保存并应用'}
      </Button>
    </Box>
  );
}
