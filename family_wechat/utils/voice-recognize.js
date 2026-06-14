/**
 * 小程序端音频文件语音识别（多路径尝试）
 */
const voiceAudio = require('./voice-audio');

function tryPluginMethod(plugin, method, filePath) {
  return new Promise((resolve, reject) => {
    if (typeof plugin[method] !== 'function') {
      reject(new Error(`plugin.${method} unavailable`));
      return;
    }
    plugin[method]({
      filePath,
      lang: 'zh_CN',
      success(res) {
        const text = (res.result || res.translateResult || res.content || '').trim();
        if (text) resolve(text);
        else reject(new Error('empty result'));
      },
      fail: reject
    });
  });
}

function tryWechatSI(filePath) {
  return new Promise((resolve, reject) => {
    try {
      const plugin = requirePlugin('WechatSI');
      const methods = ['speechRecognize', 'translateVoice', 'voiceRecognize'];
      let idx = 0;
      const next = () => {
        if (idx >= methods.length) {
          reject(new Error('WechatSI file API unavailable'));
          return;
        }
        const method = methods[idx++];
        tryPluginMethod(plugin, method, filePath).then(resolve).catch(next);
      };
      next();
    } catch (err) {
      reject(err);
    }
  });
}

function tryServiceMarket(filePath, format) {
  return new Promise((resolve, reject) => {
    if (!wx.serviceMarket || typeof wx.serviceMarket.invokeService !== 'function') {
      reject(new Error('serviceMarket unavailable'));
      return;
    }
    wx.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success(res) {
        wx.serviceMarket.invokeService({
          service: 'wx79ac3de8bd960304',
          api: 'AsrToText',
          data: {
            AudioFormat: format,
            AudioData: res.data
          },
          success(r) {
            const data = r.data || r;
            const text = (data.Result || data.result || data.text || '').trim();
            if (text) resolve(text);
            else reject(new Error('empty asr result'));
          },
          fail: reject
        });
      },
      fail: reject
    });
  });
}

function recognizeAudioFile(filePath, fileName, fileSize) {
  const check = voiceAudio.validateAudioFile({
    name: fileName,
    path: filePath,
    size: fileSize == null ? 1 : fileSize
  });
  if (!check.ok) {
    return Promise.reject(new Error(check.message));
  }
  const format = check.format || voiceAudio.getAsrFormat(fileName);

  return tryWechatSI(filePath)
    .catch(() => tryServiceMarket(filePath, format))
    .catch(() => Promise.reject(new Error(
      `无法识别该音频文件。请使用按住说话，或确认已在小程序后台开通语音识别服务。支持格式：${voiceAudio.EXT_HINT}`
    )));
}

module.exports = {
  recognizeAudioFile
};
