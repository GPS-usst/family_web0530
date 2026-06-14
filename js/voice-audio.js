/**
 * 语音音频格式与识别（网页端）
 * 支持电脑端、移动端常见录音/音频文件格式
 */
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2';

env.allowLocalModels = false;
env.useBrowserCache = true;

const AUDIO_EXTENSIONS = [
  '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.opus',
  '.webm', '.flac', '.wma', '.amr', '.3gp', '.caf', '.aiff', '.aif', '.mp4'
];

const AUDIO_MIME_PREFIXES = ['audio/'];

const MAX_AUDIO_SIZE = 15 * 1024 * 1024;

const EXT_HINT =
  'MP3、WAV、M4A、AAC、OGG、WebM、FLAC、AMR、3GP、CAF 等';

let transcriberPromise = null;

function getExt(name) {
  if (!name) return '';
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

function isAudioFile(file) {
  if (!file) return false;
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  if (AUDIO_MIME_PREFIXES.some((p) => type.startsWith(p))) return true;
  if (type.startsWith('video/webm') || type.startsWith('video/mp4')) {
    return AUDIO_EXTENSIONS.some((ext) => name.endsWith(ext));
  }
  return AUDIO_EXTENSIONS.some((ext) => name.endsWith(ext));
}

function validateAudioFile(file) {
  if (!file) return { ok: false, message: '未选择文件' };
  if (!isAudioFile(file)) {
    return { ok: false, message: `不支持的音频格式，请选择 ${EXT_HINT}` };
  }
  if (file.size > MAX_AUDIO_SIZE) {
    return { ok: false, message: '音频文件不能超过 15MB' };
  }
  if (file.size === 0) {
    return { ok: false, message: '音频文件为空' };
  }
  return { ok: true };
}

function getAcceptString() {
  return [
    ...AUDIO_EXTENSIONS,
    'audio/*',
    'video/webm',
    'video/mp4'
  ].join(',');
}

function getBestRecordMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/wav'
  ];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

async function getTranscriber() {
  if (!transcriberPromise) {
    transcriberPromise = pipeline(
      'automatic-speech-recognition',
      'Xenova/whisper-tiny',
      { quantized: true }
    );
  }
  return transcriberPromise;
}

async function transcribeAudioFile(file, onProgress) {
  const check = validateAudioFile(file);
  if (!check.ok) throw new Error(check.message);

  if (onProgress) onProgress('正在加载语音识别模型（首次较慢）…');
  const transcriber = await getTranscriber();
  if (onProgress) onProgress('正在识别音频内容…');

  const url = URL.createObjectURL(file);
  try {
    const output = await transcriber(url, {
      language: 'chinese',
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5
    });
    const text = (output?.text || output?.chunks?.map((c) => c.text).join('') || '').trim();
    return text;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function transcribeBlob(blob, fileName, onProgress) {
  const file = blob instanceof File
    ? blob
    : new File([blob], fileName || 'recording.webm', { type: blob.type || 'audio/webm' });
  return transcribeAudioFile(file, onProgress);
}

window.VoiceAudio = {
  AUDIO_EXTENSIONS,
  EXT_HINT,
  MAX_AUDIO_SIZE,
  isAudioFile,
  validateAudioFile,
  getAcceptString,
  getBestRecordMimeType,
  transcribeAudioFile,
  transcribeBlob
};

window.dispatchEvent(new Event('voice-audio-ready'));
