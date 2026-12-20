import { getMiNA as defaultGetMiNA } from '@mi-gpt/miot';

const LOGIN_HINT =
  '小米账号登录失败。请检查小米 ID 与密码（或 PassToken）是否正确；如果账号触发了安全验证，请改用 PassToken 登录。';

export class XiaomiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'XiaomiError';
    this.code = code;
  }
}

export function publicDevice(device) {
  if (!device || typeof device !== 'object') return null;
  const did = device.miotDID || device.deviceID || '';
  return {
    did,
    name: device.name || device.alias || device.did || '未命名音箱',
    alias: device.alias || '',
    hardware: device.hardware || '',
    online: typeof device.presence === 'string' ? device.presence === 'online' : null,
  };
}

export function createXiaomiService({ getMiNAImpl = defaultGetMiNA, timeout = 10_000 } = {}) {
  async function login(xiaomi, did) {
    const config = {
      did,
      userId: xiaomi.userId,
      debug: false,
      timeout,
    };
    if (xiaomi.authType === 'passToken') config.passToken = xiaomi.passToken;
    else config.password = xiaomi.password;
    try {
      return await getMiNAImpl(config);
    } catch (error) {
      const wrapped = new XiaomiError('MI_LOGIN_FAILED', LOGIN_HINT);
      wrapped.cause = error;
      throw wrapped;
    }
  }

  async function safeDevices(client) {
    try {
      const list = await client.getDevices();
      return Array.isArray(list) ? list : null;
    } catch {
      return null;
    }
  }

  async function discover(xiaomi) {
    const blankClient = await login({ ...xiaomi, did: '' }, '');
    if (!blankClient) throw new XiaomiError('MI_LOGIN_FAILED', LOGIN_HINT);
    const list = await safeDevices(blankClient);
    if (list === null) {
      throw new XiaomiError('MI_DEVICE_LIST_FAILED', '已登录小米账号，但读取不到设备列表。请检查 NAS 的网络后重试。');
    }
    const seen = new Set();
    const devices = [];
    for (const item of list) {
      const device = publicDevice(item);
      if (!device?.did || seen.has(device.did)) continue;
      seen.add(device.did);
      devices.push(device);
    }
    if (devices.length === 0) {
      throw new XiaomiError(
        'MI_NO_DEVICES',
        '这个小米账号下没有找到小爱音箱。请确认登录的是绑定了音箱的小米账号，并在米家 App 中检查设备。',
      );
    }
    return devices;
  }

  async function connect(xiaomi) {
    const client = await login(xiaomi, xiaomi.did);
    if (client) return client;

    // The SDK returns undefined both for bad credentials and for a device name
    // that did not match. A discovery login lets us tell those cases apart.
    let devices = null;
    try {
      const blankClient = await login({ ...xiaomi, did: '' }, '');
      if (blankClient) devices = await safeDevices(blankClient);
    } catch {
      // Use the generic login error below.
    }
    if (Array.isArray(devices) && devices.length > 0) {
      const wanted = String(xiaomi.did).toLocaleLowerCase();
      const found = devices.some((item) =>
        [item.deviceID, item.miotDID, item.name, item.alias, item.mac].some(
          (value) => typeof value === 'string' && value.toLocaleLowerCase() === wanted,
        ),
      );
      if (!found) {
        throw new XiaomiError(
          'MI_DEVICE_NOT_FOUND',
          `已登录小米账号，但找不到“${String(xiaomi.did).slice(0, 80)}”这台音箱。请点击“识别我的音箱”重新选择。`,
        );
      }
    }
    throw new XiaomiError('MI_LOGIN_FAILED', LOGIN_HINT);
  }

  async function probe(xiaomi) {
    const client = await connect(xiaomi);
    let conversation;
    try {
      conversation = await client.getConversations({ limit: 1 });
    } catch (error) {
      const wrapped = new XiaomiError('MI_CONVERSATIONS_UNAVAILABLE', '音箱已连接，但读取对话记录时出错，请稍后重试。');
      wrapped.cause = error;
      throw wrapped;
    }
    if (!conversation || typeof conversation !== 'object') {
      throw new XiaomiError(
        'MI_CONVERSATIONS_UNAVAILABLE',
        '已连接音箱，但读取不到小爱对话记录。可能是网络暂时异常，或该型号不支持云端对话记录。',
      );
    }
    return { ok: true, device: publicDevice(client.account?.device) };
  }

  return { discover, connect, probe };
}
