import { useState, type FormEvent } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  InputAdornment,
  TextField,
  Typography,
} from '@mui/material';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import LockOutlined from '@mui/icons-material/LockOutlined';
import BrandMark from '../components/BrandMark';
import { ApiError, api } from '../api';
import { errorMessage } from '../utils';

interface LoginPageProps {
  onSuccess: () => void;
}

export default function LoginPage({ onSuccess }: LoginPageProps) {
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (!password) {
      setError('请输入管理密码。');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await api('/api/login', { method: 'POST', body: { password } });
      onSuccess();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'LOGIN_RATE_LIMITED') {
        setError('尝试次数过多，请稍等片刻再试。');
      } else {
        setError(errorMessage(caught));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Box className="login-paper" data-testid="login-page">
      <Box className="login-layout">
        <Box className="login-aside resume-poster">
          <Box className="login-brand">
            <BrandMark inverse />
          </Box>
          <Box className="login-copy">
            <Typography className="poster-index">家庭语音 / 管理员入口</Typography>
            <Typography component="h1" className="display-title">
              让小爱，
              <br />
              换一种<span>回答。</span>
            </Typography>
            <Typography className="poster-lead">
              不用刷机，也不用拆机。把小米账号、DeepSeek API Key 和一台常开的 NAS 连在一起，客厅里熟悉的声音就能聊点更深的。
            </Typography>
            <Box className="poster-flow">
              <span>01 听见</span>
              <i />
              <span>02 思考</span>
              <i />
              <span>03 播报</span>
            </Box>
          </Box>
          <Box className="poster-foot">
            <span>CODPEX · 自托管 · 单台音箱</span>
            <span>凭据只保存在你的 NAS 上</span>
          </Box>
        </Box>

        <Box className="login-form-wrap">
          <Box className="login-card" component="form" onSubmit={submit} noValidate>
            <Typography className="login-kicker">CONTROL DESK / 管理验证</Typography>
            <Typography component="h2" className="display-title" sx={{ fontSize: { xs: '1.9rem', sm: '2.25rem' }, color: '#172622' }}>
              登录控制台
            </Typography>
            <Typography sx={{ mt: 1.25, mb: 3.4, color: '#5D6A63', fontSize: '0.9rem', lineHeight: 1.8 }}>
              输入部署时设置在 NAS 上的管理密码。验证通过后，才能查看配置、对话记录和运行日志。
            </Typography>

            {error ? (
              <Alert severity="error" sx={{ mb: 2.2 }} role="alert">
                {error}
              </Alert>
            ) : null}

            <TextField
              autoFocus
              fullWidth
              required
              id="admin-password"
              name="password"
              label="管理密码"
              placeholder="请输入 ADMIN_PASSWORD"
              type={visible ? 'text' : 'password'}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (error) setError('');
              }}
              autoComplete="current-password"
              error={Boolean(error)}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <LockOutlined sx={{ color: '#888F86', fontSize: 19 }} />
                    </InputAdornment>
                  ),
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        type="button"
                        size="small"
                        aria-label={visible ? '隐藏密码' : '显示密码'}
                        onClick={() => setVisible((value) => !value)}
                        edge="end"
                      >
                        {visible ? <VisibilityOffOutlined fontSize="small" /> : <VisibilityOutlined fontSize="small" />}
                      </IconButton>
                    </InputAdornment>
                  ),
                },
              }}
            />

            <Button
              type="submit"
              fullWidth
              size="large"
              variant="contained"
              disabled={submitting}
              endIcon={submitting ? <CircularProgress color="inherit" size={17} /> : <ArrowForwardRounded />}
              sx={{ mt: 2.4, minHeight: 50 }}
            >
              {submitting ? '正在验证…' : '进入控制台'}
            </Button>

            <Box className="login-footnote">
              <Typography>管理密码来自 NAS 上部署目录中的 <code>ADMIN_PASSWORD</code>。</Typography>
              <Typography>AURELIA Voice by CODPEX · 仅验证本机管理员密码。</Typography>
            </Box>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
