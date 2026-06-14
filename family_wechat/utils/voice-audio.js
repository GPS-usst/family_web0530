/**
 * 语音音频格式（小程序端）
 * 覆盖电脑端、移动端常见录音格式
 */
const AUDIO_EXTENSIONS = [
  'mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'webm', 'flac', 'wma',
  'amr', '3gp', 'caf', 'aiff', 'aif', 'mp4', 'silk', 'pcm', 'speex'
];

const EXT_HINT = 'MP3、WAV、M4A、AAC、AMR、SILK、OGG、WebM、3GP、CAF 等';

const MAX_AUDIO_SIZE = 15 * 1024 * 1024;

const ASR_FORMAT_MAP = {
  mp3: 'mp3',
  wav: 'wav',
  m4a: 'm4a',
  aac: 'aac',
  amr: 'amr',
  silk: 'silk',
  ogg: 'ogg',
  webm: 'webm',
  flac: 'flac',
  wma: 'wma',
  '3gp': '3gp',
  caf: 'caf',
  pcm: 'pcm',
  mp4: 'm4a',
  aiff: 'wav',
  aif: 'wav',
  opus: 'ogg',
  speex: 'speex'
};

function getExt(name) {
  if (!name) return '';
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

function isAudioFileName(name) {
  const ext = getExt(name);
  return AUDIO_EXTENSIONS.includes(ext);
}

function getAsrFormat(name) {
  const ext = getExt(name);
  return ASR_FORMAT_MAP[ext] || ext || 'mp3';
}

function validateAudioFile(file) {
  if (!file) return { ok: false, message: '未选择文件' };
  const name = file.name || file.path || '';
  if (!isAudioFileName(name)) {
    return { ok: false, message: `不支持的音频格式，请选择 ${EXT_HINT}` };
  }
  if (file.size > MAX_AUDIO_SIZE) {
    return { ok: false, message: '音频文件不能超过 15MB' };
  }
  if (file.size === 0) {
    return { ok: false, message: '音频文件为空' };
  }
  return { ok: true, format: getAsrFormat(name) };
}

module.exports = {
  AUDIO_EXTENSIONS,
  EXT_HINT,
  MAX_AUDIO_SIZE,
  getExt,
  isAudioFileName,
  getAsrFormat,
  validateAudioFile
};
