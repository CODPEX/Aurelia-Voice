import { useState, type FormEvent } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  InputAdornment,
  Link,
  TextField,
  Typography,
} from '@mui/material';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined';
import BoltRounded from '@mui/icons-material/BoltRounded';
import KeyRounded from '@mui/icons-material/KeyRounded';
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded';
import MemoryRounded from '@mui/icons-material/MemoryRounded';
import PageHeader from '../components/PageHeader';
import SectionPanel from '../components/SectionPanel';
import SettingsDock from '../components/SettingsDock';
import { ApiError, api } from '../api';
import { useAppData } from '../state/AppDataContext';
import type { TestResult } from '../types';
import { DEFAULT_BASE_URL, DEFAULT_MODEL, errorMessage } from '../utils';

export default function DeepSeekSettingsPage() {
  const {
    config,
    draft,
    updateDeepSeek,
    fieldErrors,
    clearFieldError,
    setFieldErrors,
    notify,
    handleApiError,
  } = useAppData();
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [testError, setTestError] = useState('');
  if (!draft || !config) return null;

  const deepseek = draft.deepseek;

  function patch<K extends keyof typeof deepseek>(key: K, value: (typeof deepseek)[K]) {
    updateDeepSeek({ [key]: value });
    clearFieldError(`deepseek.${key}`);
    setTestResult(null);
    setTestError('');
  }

  async function testConnection(event?: FormEvent) {
    event?.preventDefault();
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    setTestError('');
    try {
      const result = await api<TestResult>('/api/deepseek/test', {
        method: 'POST',
        body: {
          apiKey: deepseek.apiKey,
          baseURL: deepseek.baseURL,
          model: deepseek.model,
        },
      });
      setTestResult(result);
      notify(`DeepSeek 连接正常，回复耗时 ${result.latencyMs} ms。`, 'success');
    } catch (error) {
      if (handleApiError(error)) return;
      if (error instanceof ApiError) {
        if (error.fields) setFieldErrors(error.fields);
        setTestError(error.message);
      } else {
        setTestError(errorMessage(error));
      }
    } finally {
      setTesting(false);
    }
  }

  const errorFor = (key: string) => fieldErrors[`deepseek.${key}`];
  const effectiveModel = deepseek.model.trim() || config.deepseek.model;

  return (
    <>
      <PageHeader
        index="05"
        section="接入配置"
        title="DeepSeek 模型"
        description="这一页只负责把回答的大脑接上。API Key 可以从 DeepSeek 开放平台创建；测试可用后，记得在同一页底部保存。"
        actions={
          <Button
            component="a"
            href="https://platform.deepseek.com/api_keys"
            target="_blank"
            rel="noreferrer"
            variant="outlined"
            endIcon={<OpenInNewRounded />}
          >
            获取 API Key
          </Button>
        }
      />

      <form className="settings-layout" onSubmit={(event) => void testConnection(event)} noValidate>
        <Box className="settings-main">
          <SectionPanel
            eyebrow="STEP 01 / 接口与凭据"
            title="连接 DeepSeek"
            description="默认使用官方地址。也支持兼容 OpenAI Chat Completions 格式的代理地址。"
          >
            <Box>
              <TextField
                fullWidth
                required={!config.deepseek.hasApiKey}
                id="deepseek-api-key"
                name="deepseekApiKey"
                label="DeepSeek API Key"
                placeholder={config.deepseek.hasApiKey ? `已保存 ${config.deepseek.apiKeyHint}，留空保持不变` : 'sk-...'}
                type={showKey ? 'text' : 'password'}
                value={deepseek.apiKey}
                onChange={(event) => patch('apiKey', event.target.value.trim())}
                autoComplete="off"
                spellCheck={false}
                error={Boolean(errorFor('apiKey'))}
                helperText={
                  errorFor('apiKey') ||
                  (config.deepseek.hasApiKey
                    ? `已保存 ${config.deepseek.apiKeyHint}。只有想更换 Key 时才需要填写，页面不会回显完整密钥。`
                    : '以 sk- 开头的密钥。保存后页面只显示末几位，不会再次显示完整内容。')
                }
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <KeyRounded sx={{ fontSize: 19, color: '#8A8E84' }} />
                      </InputAdornment>
                    ),
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          type="button"
                          size="small"
                          edge="end"
                          aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                          onClick={() => setShowKey((value) => !value)}
                        >
                          {showKey ? <VisibilityOffOutlined fontSize="small" /> : <VisibilityOutlined fontSize="small" />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  },
                }}
              />
            </Box>

            <Box className="form-grid two" sx={{ mt: 2.5 }}>
              <TextField
                fullWidth
                id="deepseek-base-url"
                name="deepseekBaseURL"
                label="API 地址 Base URL"
                placeholder={DEFAULT_BASE_URL}
                value={deepseek.baseURL}
                onChange={(event) => patch('baseURL', event.target.value)}
                autoComplete="url"
                spellCheck={false}
                error={Boolean(errorFor('baseURL'))}
                helperText={errorFor('baseURL') || '留空会恢复官方地址；如果用了代理，请填代理给出的 Base URL。'}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <span className="field-glyph">URL</span>
                      </InputAdornment>
                    ),
                  },
                }}
              />
              <TextField
                fullWidth
                id="deepseek-model"
                name="deepseekModel"
                label="模型"
                placeholder={DEFAULT_MODEL}
                value={deepseek.model}
                onChange={(event) => patch('model', event.target.value.trim())}
                autoComplete="off"
                spellCheck={false}
                error={Boolean(errorFor('model'))}
                helperText={errorFor('model') || '语音对话推荐 deepseek-chat；推理模型通常更慢、费用口径也不同。'}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <MemoryRounded sx={{ fontSize: 19, color: '#8A8E84' }} />
                      </InputAdornment>
                    ),
                  },
                }}
              />
            </Box>

            <Box className="test-strip">
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 750, color: '#293B36' }}>验证 Key、地址和模型是否配合得上</Typography>
                <Typography sx={{ mt: 0.45, fontSize: '0.74rem', color: '#69736D', lineHeight: 1.6 }}>
                  会向模型发一条很短的消息。测试不会保存这一页的修改，也不影响正在运行的服务。
                </Typography>
              </Box>
              <Button
                id="test-deepseek"
                type="submit"
                variant="outlined"
                disabled={testing}
                startIcon={testing ? <CircularProgress size={16} color="inherit" /> : <BoltRounded />}
              >
                {testing ? '正在测试…' : '测试 DeepSeek 连接'}
              </Button>
            </Box>

            {testError ? (
              <Alert severity="error" sx={{ mt: 2 }} onClose={() => setTestError('')}>
                <strong>测试失败：</strong>
                {testError}
              </Alert>
            ) : null}
            {testResult ? (
              <Alert severity="success" sx={{ mt: 2 }}>
                <strong>
                  连接成功 · {testResult.model} · {testResult.latencyMs} ms · 测试回复：
                </strong>
                {testResult.reply}
              </Alert>
            ) : null}
          </SectionPanel>

          <SettingsDock />
        </Box>

        <Box className="settings-aside">
          <Box className="model-card">
            <Typography className="aside-card-kicker">当前填写</Typography>
            <Box className="model-card-icon">
              <MemoryRounded />
            </Box>
            <Typography className="model-card-name">{effectiveModel || '尚未填写模型'}</Typography>
            <Typography className="model-card-url mono">{deepseek.baseURL || DEFAULT_BASE_URL}</Typography>
            <Box className="model-card-facts">
              <Box>
                <span>凭据状态</span>
                <strong>{deepseek.apiKey ? '有新 Key 待保存' : config.deepseek.hasApiKey ? '已保存' : '未填写'}</strong>
              </Box>
              <Box>
                <span>调用方向</span>
                <strong>NAS → DeepSeek</strong>
              </Box>
            </Box>
          </Box>
          <Box className="aside-tip">
            <strong>关于费用与隐私</strong>
            <p>DeepSeek 按你的实际调用量从 API 账户计费。提问和对话上下文会直接发送到你填写的 API 地址；如果使用第三方代理，请自行确认它的隐私规则。</p>
          </Box>
          <Box className="aside-tip is-plain">
            <strong>想调回答风格？</strong>
            <p>提示词、唤醒词、上下文轮数和最长播报都在「对话与播报」页，不在这里。</p>
          </Box>
        </Box>
      </form>
    </>
  );
}
