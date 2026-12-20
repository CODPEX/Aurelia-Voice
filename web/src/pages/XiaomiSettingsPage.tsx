import { useState, type FormEvent } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  InputAdornment,
  ToggleButton,
  ToggleButtonGroup,
  TextField,
  Typography,
} from '@mui/material';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined';
import SearchRounded from '@mui/icons-material/SearchRounded';
import SpeakerRounded from '@mui/icons-material/SpeakerRounded';
import WifiRounded from '@mui/icons-material/WifiRounded';
import KeyRounded from '@mui/icons-material/KeyRounded';
import PageHeader from '../components/PageHeader';
import SectionPanel from '../components/SectionPanel';
import SettingsDock from '../components/SettingsDock';
import { ApiError, api } from '../api';
import { useAppData } from '../state/AppDataContext';
import type { PublicDevice, PublicConfig } from '../types';
import { errorMessage } from '../utils';

type SecretField = 'password' | 'passToken' | null;

function validDeviceLabel(device: PublicDevice) {
  return device.name || device.alias || device.did;
}

export default function XiaomiSettingsPage() {
  const {
    config,
    draft,
    status,
    updateXiaomi,
    fieldErrors,
    clearFieldError,
    setFieldErrors,
    notify,
    handleApiError,
  } = useAppData();
  const [showSecret, setShowSecret] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [devices, setDevices] = useState<PublicDevice[] | null>(null);
  const [discoverError, setDiscoverError] = useState('');
  if (!draft || !config) return null;

  const xiaomi = draft.xiaomi;
  const selectedDid = xiaomi.did.trim();
  const configuredDevice = config.xiaomi.did === selectedDid;
  const canKeepPassword = configuredDevice && config.xiaomi.authType === 'password' && config.xiaomi.hasPassword;
  const canKeepToken = configuredDevice && config.xiaomi.authType === 'passToken' && config.xiaomi.hasPassToken;

  function patch<K extends keyof typeof xiaomi>(key: K, value: (typeof xiaomi)[K]) {
    updateXiaomi({ [key]: value });
    clearFieldError(`xiaomi.${key}`);
  }

  function switchAuth(authType: 'password' | 'passToken') {
    if (authType === xiaomi.authType) return;
    updateXiaomi({ authType });
    clearFieldError('xiaomi.password');
    clearFieldError('xiaomi.passToken');
    setShowSecret(false);
    setDiscoverError('');
  }

  function chooseDevice(device: PublicDevice) {
    updateXiaomi({ did: device.did, deviceName: validDeviceLabel(device) });
    clearFieldError('xiaomi.did');
    setDiscoverError('');
  }

  async function discover(event?: FormEvent) {
    event?.preventDefault();
    if (discovering) return;
    setDiscoverError('');
    setDiscovering(true);
    try {
      const payload = await api<{ devices: PublicDevice[] }>('/api/xiaomi/discover', {
        method: 'POST',
        body: {
          userId: xiaomi.userId,
          authType: xiaomi.authType,
          password: xiaomi.password,
          passToken: xiaomi.passToken,
        },
      });
      const found = Array.isArray(payload.devices) ? payload.devices : [];
      setDevices(found);
      if (found.length === 1) {
        chooseDevice(found[0]);
        notify(`找到了 ${validDeviceLabel(found[0])}，已选中，保存后生效。`, 'success');
      } else if (found.length > 1) {
        const stillThere = found.some((device) => device.did === selectedDid);
        if (!stillThere) updateXiaomi({ did: '', deviceName: '' });
        notify(`找到 ${found.length} 台音箱，请在列表中选择要连接的那一台。`, 'info');
      } else {
        setDiscoverError('这个账号下没有找到可用的小爱音箱。确认小米账号无误，或直接在小米音箱字段填写设备名称后再试。');
      }
    } catch (error) {
      if (handleApiError(error)) return;
      if (error instanceof ApiError) {
        if (error.fields) setFieldErrors(error.fields);
        setDiscoverError(error.message);
      } else {
        setDiscoverError(errorMessage(error));
      }
    } finally {
      setDiscovering(false);
    }
  }

  const errorFor = (key: string) => fieldErrors[`xiaomi.${key}`];
  const chosenKnown = devices?.find((device) => device.did === selectedDid);
  const chosenLabel = chosenKnown ? validDeviceLabel(chosenKnown) : xiaomi.deviceName || config.xiaomi.deviceName;

  return (
    <>
      <PageHeader
        index="04"
        section="接入配置"
        title="小米音箱"
        description="先用小米账号找到家里的那台小爱。账号资料只随配置一起保存，页面上不会把已保存的密码或 PassToken 再显示出来。"
      />

      <form className="settings-layout" onSubmit={(event) => void discover(event)} noValidate>
        <Box className="settings-main">
          {status?.state === 'error' ? (
            <Alert severity="error" sx={{ mb: 2.2 }}>
              <strong>最近一次连接失败：</strong>
              {status.lastError || status.message}
            </Alert>
          ) : null}

          <SectionPanel
            eyebrow="STEP 01 / 找到你的声音"
            title="小米账号"
            description="支持账号密码和浏览器 PassToken 两种登录方式。只填一种即可。"
          >
            <Box className="form-grid two">
              <Box>
                <TextField
                  fullWidth
                  required
                  id="xiaomi-user-id"
                  name="xiaomiUserId"
                  label="小米 ID"
                  placeholder="例如 100012345"
                  value={xiaomi.userId}
                  onChange={(event) => patch('userId', event.target.value.replace(/\s/g, ''))}
                  autoComplete="username"
                  error={Boolean(errorFor('userId'))}
                  helperText={errorFor('userId') || '在小米账号的个人信息里查看，是纯数字，不是手机号或邮箱。'}
                  slotProps={{
                    input: {
                      startAdornment: (
                        <InputAdornment position="start">
                          <span className="field-glyph">ID</span>
                        </InputAdornment>
                      ),
                    },
                  }}
                />
              </Box>
              <Box>
                <Typography component="label" className="field-label">
                  登录方式
                </Typography>
                <ToggleButtonGroup
                  exclusive
                  fullWidth
                  value={xiaomi.authType}
                  onChange={(_, value: 'password' | 'passToken' | null) => {
                    if (value) switchAuth(value);
                  }}
                  aria-label="小米账号登录方式"
                  className="auth-toggle"
                >
                  <ToggleButton value="password" id="auth-password">
                    账号密码
                  </ToggleButton>
                  <ToggleButton value="passToken" id="auth-pass-token">
                    PassToken
                  </ToggleButton>
                </ToggleButtonGroup>
                <Typography className="field-hint">
                  遇到安全验证时，改用浏览器登录后的 PassToken 往往更稳。
                </Typography>
              </Box>
            </Box>

            <Box sx={{ mt: 2.5 }}>
              {xiaomi.authType === 'password' ? (
                <TextField
                  fullWidth
                  id="xiaomi-password"
                  name="xiaomiPassword"
                  label="小米账号密码"
                  placeholder={canKeepPassword ? '已保存，留空保持不变' : '请输入小米账号密码'}
                  type={showSecret ? 'text' : 'password'}
                  value={xiaomi.password}
                  onChange={(event) => patch('password', event.target.value)}
                  autoComplete="current-password"
                  error={Boolean(errorFor('password'))}
                  helperText={
                    errorFor('password') ||
                    (canKeepPassword ? '已保存的密码不会回显；只有更换登录方式或修改小米 ID 时才需要重新输入。' : '密码只会提交给小米用于登录。')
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
                            aria-label={showSecret ? '隐藏账号凭据' : '显示账号凭据'}
                            onClick={() => setShowSecret((value) => !value)}
                          >
                            {showSecret ? <VisibilityOffOutlined fontSize="small" /> : <VisibilityOutlined fontSize="small" />}
                          </IconButton>
                        </InputAdornment>
                      ),
                    },
                  }}
                />
              ) : (
                <TextField
                  fullWidth
                  id="xiaomi-pass-token"
                  name="xiaomiPassToken"
                  label="小米账号 PassToken"
                  placeholder={canKeepToken ? '已保存，留空保持不变' : '粘贴浏览器 Cookie 中 passToken 的完整值'}
                  type={showSecret ? 'text' : 'password'}
                  value={xiaomi.passToken}
                  onChange={(event) => patch('passToken', event.target.value.trim())}
                  autoComplete="off"
                  error={Boolean(errorFor('passToken'))}
                  helperText={
                    errorFor('passToken') ||
                    (canKeepToken ? '已保存的 PassToken 不会回显；过期或失效时粘贴一个新的值即可。' : '包含开头的 V1: 和结尾的 ==，不要带 passToken= 或后面的分号。')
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
                            aria-label={showSecret ? '隐藏账号凭据' : '显示账号凭据'}
                            onClick={() => setShowSecret((value) => !value)}
                          >
                            {showSecret ? <VisibilityOffOutlined fontSize="small" /> : <VisibilityOutlined fontSize="small" />}
                          </IconButton>
                        </InputAdornment>
                      ),
                    },
                  }}
                />
              )}
            </Box>

            <Box className="security-note">
              <span className="security-note-mark">!</span>
              <Typography>
                小米有时会要求验证码或触发风控。若密码登录反复失败，在电脑浏览器登录 <code>account.xiaomi.com</code>，从开发者工具的 Cookie 里取 <code>passToken</code>。它等同于登录凭据，不要发给别人，也不要贴到公开群里。
              </Typography>
            </Box>
          </SectionPanel>

          <SectionPanel
            eyebrow="STEP 02 / 选中家里那台"
            title="要连接的音箱"
            description="点下面按钮会用当前填写的账号登录并读取设备。还没有保存也没关系，先把音箱找出来。"
            action={
              <Button
                id="discover-speaker"
                type="submit"
                variant="outlined"
                disabled={discovering}
                startIcon={discovering ? <CircularProgress size={16} color="inherit" /> : <SearchRounded />}
              >
                {discovering ? '正在识别…' : '识别我的音箱'}
              </Button>
            }
          >
            {discoverError ? (
              <Alert severity="error" sx={{ mb: 2 }} onClose={() => setDiscoverError('')}>
                {discoverError}
              </Alert>
            ) : null}

            {devices && devices.length > 0 ? (
              <Box className="device-picker" role="radiogroup" aria-label="选择要连接的音箱">
                <Typography className="field-label">找到 {devices.length} 台，点击选择</Typography>
                <Box className="device-grid">
                  {devices.map((device) => {
                    const checked = device.did === selectedDid;
                    return (
                      <button
                        type="button"
                        key={device.did}
                        role="radio"
                        aria-checked={checked}
                        className={`device-option${checked ? ' is-selected' : ''}`}
                        onClick={() => chooseDevice(device)}
                      >
                        <span className="device-option-icon">
                          <SpeakerRounded />
                        </span>
                        <span className="device-option-body">
                          <strong>{validDeviceLabel(device)}</strong>
                          <small>
                            {device.hardware || '小爱音箱'}
                            {device.alias && device.alias !== device.name ? ` · ${device.alias}` : ''}
                          </small>
                          <code>{device.did}</code>
                        </span>
                        <span className={`device-status${device.online === false ? ' is-offline' : ''}`}>
                          <i />
                          {device.online === null ? '状态未知' : device.online ? '在线' : '离线'}
                        </span>
                      </button>
                    );
                  })}
                </Box>
              </Box>
            ) : null}

            <Box className="manual-device-fields">
              <TextField
                fullWidth
                required
                id="xiaomi-device-name"
                name="xiaomiDeviceName"
                label="音箱名称或 DID"
                placeholder="点「识别我的音箱」后自动填入，也可填写米家里的音箱名称"
                value={xiaomi.did}
                onChange={(event) => {
                  patch('did', event.target.value);
                  updateXiaomi({ deviceName: '' });
                  setDiscoverError('');
                }}
                error={Boolean(errorFor('did'))}
                helperText={errorFor('did') || '不知道 DID 时，填米家中设置的名称也可以；名称重复时请使用识别结果里的具体设备。'}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <WifiRounded sx={{ fontSize: 19, color: '#8A8E84' }} />
                      </InputAdornment>
                    ),
                  },
                }}
              />
            </Box>

            {selectedDid ? (
              <Box className="selected-device-strip">
                <Box className="selected-device-pulse" aria-hidden="true" />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography sx={{ color: '#D6E4DC', fontSize: '0.7rem', letterSpacing: '0.1em', fontWeight: 750 }}>
                    当前选择
                  </Typography>
                  <Typography sx={{ mt: 0.45, color: '#FFF8EB', fontSize: '0.96rem', fontWeight: 750 }}>
                    {chosenLabel || '已填写的音箱'}
                  </Typography>
                  <Typography className="mono" sx={{ mt: 0.55, color: '#91A8A0', fontSize: '0.69rem', overflowWrap: 'anywhere' }}>
                    {selectedDid}
                  </Typography>
                </Box>
                {status?.device && configuredDevice ? (
                  <span className={`device-status on-dark${status.device.online === false ? ' is-offline' : ''}`}>
                    <i />
                    {status.device.online === null ? '连接状态未知' : status.device.online ? '已连接，设备在线' : '设备离线'}
                  </span>
                ) : (
                  <span className="device-pending-note">保存配置后生效</span>
                )}
              </Box>
            ) : (
              <Box className="device-empty-line">
                <SpeakerRounded sx={{ fontSize: 20 }} />
                还没有选择音箱。可以点右上角识别，也可以直接填写名称或 DID。
              </Box>
            )}
          </SectionPanel>

          <SettingsDock />
        </Box>

        <Box className="settings-aside">
          <Box className="aside-note-card">
            <Typography className="aside-card-kicker">保存后会发生什么</Typography>
            <ol className="plain-steps">
              <li>
                <span>1</span>
                <p>凭证保存在 NAS 数据卷，权限受限，页面不再回显。</p>
              </li>
              <li>
                <span>2</span>
                <p>后台监听会重启，并用这台音箱重新登录小米。</p>
              </li>
              <li>
                <span>3</span>
                <p>监听开始后，可在「运行总览」确认是否在线。</p>
              </li>
            </ol>
          </Box>
          <Box className="aside-tip">
            <strong>更稳妥的做法</strong>
            <p>小米账号如果已开启两步验证，或者密码登录总提示验证失败，就直接使用 PassToken。它仍有有效期，失效后重新粘贴即可。</p>
          </Box>
        </Box>
      </form>
    </>
  );
}
