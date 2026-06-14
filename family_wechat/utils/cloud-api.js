const cloudConfig = require('../config/cloud');

function isCloudEnabled() {
  return !!cloudConfig.USE_CLOUD && typeof wx !== 'undefined' && wx.cloud;
}

function isCloudSystemError(e) {
  const msg = String(e?.message || e?.errMsg || e?.errCode || e || '');
  return /Base resp abnormal|ret":-3|ret":1000|"ret":-3|"ret":1000|system error/i.test(msg);
}

function isCloudPackageError(e) {
  const msg = String(e?.message || e?.errMsg || e?.errCode || e || '');
  return /purchase a package|InvalidParameter|76000275|资源包|套餐/i.test(msg);
}

function isCloudFunctionNotFound(e) {
  const msg = String(e?.message || e?.errMsg || e?.errCode || e || '');
  return /-501000|Function not found|FUNCTION_NOT_FOUND|云函数不存在/i.test(msg);
}

function isCloudCollectionMissing(e) {
  const msg = String(e?.message || e?.errMsg || e?.errCode || e || '');
  return /-502005|collection not exists|集合不存在|Db or Table not exist/i.test(msg);
}

function isCloudFunctionExecError(e) {
  const msg = String(e?.message || e?.errMsg || e?.errCode || e || '');
  return /-504002|functions execute fail|Cannot find module/i.test(msg);
}

function isCloudDbPermissionError(e) {
  const msg = String(e?.message || e?.errMsg || e?.errCode || e || '');
  return /-502003|permission denied|无权限操作数据库/i.test(msg);
}

function formatCloudError(e) {
  if (isCloudSystemError(e)) {
    return '微信云开发后台系统异常（ret:-3），多为环境/账号/开发者工具问题，见 CLOUD_SETUP.md §四';
  }
  if (isCloudPackageError(e)) return '云开发资源包未开通，请在云开发控制台开通或设 USE_CLOUD: false';
  if (isCloudFunctionNotFound(e)) return '云函数未部署或环境不匹配，请部署云函数并检查 ENV_ID';
  if (isCloudCollectionMissing(e)) return '数据库集合不存在，请重新部署 auth 后登录，或手动创建集合';
  if (isCloudFunctionExecError(e)) return '云函数执行失败，请查看云函数日志并重新部署（含 common 模块）';
  if (isCloudDbPermissionError(e)) return '数据库权限不足，请将集合设为「仅云函数可读写」';
  return e?.message || e?.errMsg || '云请求失败';
}

function showCloudErrorHint(e) {
  const msg = formatCloudError(e);
  wx.showModal({
    title: '云服务异常',
    content: msg + '\n\n详见项目 CLOUD_SETUP.md',
    showCancel: false,
    confirmText: '知道了'
  });
}

function showCloudPackageHint() {
  wx.showModal({
    title: '云开发未开通',
    content: '请先在微信开发者工具「云开发」面板开通环境并购买资源包（含免费档）。\n\n若暂不使用云端，请将 config/cloud.js 中 USE_CLOUD 设为 false，使用本地账户登录。',
    showCancel: false,
    confirmText: '知道了'
  });
}

async function call(name, action, data = {}, options = {}) {
  const { retry = 1, showError = true } = options;
  if (!isCloudEnabled()) {
    const err = { code: 503, message: '云开发未初始化' };
    if (showError) wx.showToast({ title: err.message, icon: 'none' });
    throw err;
  }
  try {
    const res = await wx.cloud.callFunction({
      name,
      data: { action, ...data }
    });
    const body = res.result || {};
    if (body.code !== 0) {
      if (showError) {
        wx.showToast({ title: body.message || '请求失败', icon: 'none' });
      }
      throw body;
    }
    return body.data;
  } catch (e) {
    if (isCloudPackageError(e)) {
      if (showError) showCloudPackageHint();
      throw { code: 76000275, message: formatCloudError(e) };
    }
    if (showError && (isCloudSystemError(e) || isCloudFunctionNotFound(e) || isCloudCollectionMissing(e) || isCloudFunctionExecError(e) || isCloudDbPermissionError(e))) {
      showCloudErrorHint(e);
    }
    if (retry > 0 && e.code !== 403 && e.code !== 400) {
      return call(name, action, data, { ...options, retry: retry - 1 });
    }
    throw { ...e, message: formatCloudError(e) };
  }
}

const auth = {
  login: (p) => call('auth', 'login', p),
  getProfile: () => call('auth', 'getProfile')
};

const family = {
  create: (p) => call('family', 'create', p),
  requestJoin: (p) => call('family', 'requestJoin', p),
  approveJoin: (p) => call('family', 'approveJoin', p),
  rejectJoin: (p) => call('family', 'rejectJoin', p),
  getInfo: (p) => call('family', 'getInfo', p),
  updateMember: (p) => call('family', 'updateMember', p),
  removeMember: (p) => call('family', 'removeMember', p)
};

const record = {
  batchCreate: (p) => call('record', 'batchCreate', p),
  list: (p) => call('record', 'list', p),
  listAll: (p) => call('record', 'listAll', p),
  update: (p) => call('record', 'update', p),
  batchUpdate: (p) => call('record', 'batchUpdate', p),
  batchDelete: (p) => call('record', 'batchDelete', p),
  stats: (p) => call('record', 'stats', p)
};

const income = {
  batchCreate: (p) => call('income', 'batchCreate', p),
  list: (p) => call('income', 'list', p),
  listAll: (p) => call('income', 'listAll', p),
  update: (p) => call('income', 'update', p),
  batchDelete: (p) => call('income', 'batchDelete', p),
  stats: (p) => call('income', 'stats', p)
};

const recycle = {
  list: (p) => call('recycle', 'list', p),
  batchRestore: (p) => call('recycle', 'batchRestore', p),
  batchPurge: (p) => call('recycle', 'batchPurge', p)
};

const category = {
  get: (p) => call('category', 'get', p),
  update: (p) => call('category', 'update', p),
  reset: (p) => call('category', 'reset', p)
};

const analysis = {
  basic: (p) => call('analysis', 'basic', p, { retry: 0 }),
  detail: (p) => call('analysis', 'detail', p, { retry: 0 }),
  overview: (p) => call('analysis', 'overview', p, { retry: 0 }),
  invalidateCache: (p) => call('analysis', 'invalidateCache', p, { showError: false })
};

module.exports = {
  isCloudEnabled,
  formatCloudError,
  auth,
  family,
  record,
  income,
  recycle,
  category,
  analysis
};
