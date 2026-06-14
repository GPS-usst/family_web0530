const auth = require('../../utils/auth');

const family = require('../../utils/family');

const categories = require('../../utils/categories');

const parser = require('../../utils/parser');

const batchImport = require('../../utils/batch-import');

const batchFormats = require('../../utils/batch-formats');

const ocr = require('../../utils/ocr');

const records = require('../../utils/records');

const incomeParser = require('../../utils/income-parser');

const { getNavTop, applyPageLayout, showTabBar } = require('../../utils/layout');



let manager = null;

let voiceSessionBase = '';

let cancelThisSession = false;

let touchStartY = 0;

const SWIPE_CANCEL_PX = 50;

const PLACEHOLDERS = {
  expense: {
    text: '每句或每行一条，如：\n今天早餐三十块。\n午饭一百块，晚饭两百块。',
    batch: '日期,金额,购买物品,付款方式,分类,一级分类',
    voice: '识别结果将显示在此；识别完成后自动进入预览'
  },
  income: {
    text: '每句或每行一条，如：\n今天发工资八千。\n收到理财收益三百块。',
    batch: '日期,金额,说明,收款方式,收入分类',
    voice: '识别结果将显示在此；识别完成后自动进入预览'
  }
};

function placeholdersForType(type) {
  const p = PLACEHOLDERS[type === 'income' ? 'income' : 'expense'];
  return {
    textPlaceholder: p.text,
    batchPlaceholder: p.batch,
    voicePlaceholder: p.voice
  };
}

function formatVoiceDisplay(base, addition, recordType) {
  const raw = [base, addition].filter(Boolean).join('\n').trim();
  if (!raw) return '';
  if (recordType === 'income') {
    const lines = raw
      .split(/[。！？\n\r；;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return lines.length > 1 ? lines.join('\n') : raw;
  }
  return parser.formatMultiExpenseDisplayText(raw) || raw;
}



Page({

  data: {

    tab: 'text',

    textInput: '',

    voiceInput: '',

    batchPaste: '',

    message: '',

    msgType: '',

    voiceStatus: '按住下方按钮说话',

    recording: false,

    voiceCancelHint: false,

    imageProcessing: false,

    batchExtHint: batchFormats.BATCH_EXT_HINT,

    summary: { monthTotal: '0.00', monthCount: 0, count: 0 },

    recordType: 'expense',
    textPlaceholder: PLACEHOLDERS.expense.text,
    batchPlaceholder: PLACEHOLDERS.expense.batch,
    voicePlaceholder: PLACEHOLDERS.expense.voice,

    navTop: 64,
    scrollHeight: 500
  },

  onLoad() {
    applyPageLayout(this);
    const app = getApp();
    const type = app.globalData.entryRecordType || 'expense';
    const drafts = app.globalData.entryDrafts || {};
    const d = drafts[type] || {};
    this.setData({
      recordType: type,
      textInput: d.textInput || '',
      voiceInput: d.voiceInput || '',
      batchPaste: d.batchPaste || '',
      ...placeholdersForType(type)
    });
  },

  saveDraft() {
    const app = getApp();
    const type = this.data.recordType;
    if (!app.globalData.entryDrafts) app.globalData.entryDrafts = { expense: {}, income: {} };
    app.globalData.entryDrafts[type] = {
      textInput: this.data.textInput,
      voiceInput: this.data.voiceInput,
      batchPaste: this.data.batchPaste
    };
    app.globalData.entryRecordType = type;
  },

  switchRecordType(e) {
    const type = e.currentTarget.dataset.type;
    if (type === this.data.recordType) return;
    this.saveDraft();
    const app = getApp();
    const drafts = app.globalData.entryDrafts || {};
    const d = drafts[type] || {};
    this.setData({
      recordType: type,
      textInput: d.textInput || '',
      voiceInput: d.voiceInput || '',
      batchPaste: d.batchPaste || '',
      message: '',
      msgType: '',
      ...placeholdersForType(type)
    });
    this.refreshSummary();
  },

  parseCurrentText(text) {
    if (this.data.recordType === 'income') {
      return incomeParser.parseIncomeText(text);
    }
    return parser.parseMultiLineText(text, records.getEntryDate());
  },

  onShow() {
    if (!getApp().checkAuth()) return;
    showTabBar(this, 0);
    applyPageLayout(this);
    const session = auth.getSession();
    if (categories.useCloud() && session?.familyId) {
      categories.ensureCategoryConfigLoadedAsync(session.familyId).catch(() => {});
    }
    this.refreshSummary();
  },



  refreshSummary() {
    const session = auth.getSession();
    const type = this.data.recordType === 'income' ? 'income' : 'expense';
    const apply = (s) => {
      this.setData({
        summary: {
          monthTotal: records.formatCurrency(s.monthTotal),
          monthCount: s.monthCount,
          count: s.count
        }
      });
    };
    if (records.useCloud()) {
      records.getSummaryAsync(session.familyId, type).then(apply).catch(() => {});
      return;
    }
    const list = type === 'income' ? records.loadIncomes(session.familyId) : records.loadRecords(session.familyId);
    apply(records.getSummary(list));
  },



  switchTab(e) {

    this.setData({ tab: e.currentTarget.dataset.tab, message: '', msgType: '' });

  },



  onTextInput(e) { this.setData({ textInput: e.detail.value }); },

  onVoiceInput(e) { this.setData({ voiceInput: e.detail.value }); },

  onBatchPaste(e) { this.setData({ batchPaste: e.detail.value }); },



  goPreview(items, source, extras = {}) {
    const app = getApp();
    app.globalData.pendingPreview = items;
    app.globalData.previewSource = source;
    app.globalData.previewRecordType = this.data.recordType || 'expense';
    app.globalData.previewExtras = extras;
    wx.navigateTo({ url: '/pages/preview/preview' });
  },

  parseText() {
    const text = this.data.textInput.trim();
    const label = this.data.recordType === 'income' ? '收入' : '消费';
    if (!text) {
      this.setData({ message: `请输入${label}描述`, msgType: 'error' });
      return;
    }
    const parsed = this.parseCurrentText(text);
    if (parsed.length === 0) {
      this.setData({ message: '未识别到有效记录', msgType: 'error' });
      return;
    }
    this.goPreview(parsed, 'text');
  },

  applyVoiceParse(text) {
    const trimmed = (text || '').trim();
    if (!trimmed) {
      this.setData({ message: '未识别到语音内容', msgType: 'error' });
      return false;
    }
    const parsed = this.parseCurrentText(trimmed);
    if (parsed.length === 0) {
      this.setData({
        message: '未识别到有效记录，可修改文字后点「重新解析」',
        msgType: 'error',
        voiceStatus: '识别完成'
      });
      return false;
    }
    parsed.forEach((p) => { p.voiceText = trimmed; });
    this.setData({ message: '', msgType: '' });
    this.goPreview(parsed, 'voice');
    return true;
  },

  parseVoice() {
    this.applyVoiceParse(this.data.voiceInput);
  },



  parseBatchPaste() {
    const text = this.data.batchPaste.trim();
    if (!text) {
      this.setData({ message: '请粘贴内容', msgType: 'error' });
      return;
    }
    let parsed;
    if (this.data.recordType === 'income') {
      parsed = incomeParser.parseIncomeText(text);
    } else {
      parsed = batchImport.parseTextFileContent(text, 'paste.csv', records.getEntryDate());
    }
    if (parsed.length === 0) {
      this.setData({ message: '未识别到有效记录', msgType: 'error' });
      return;
    }
    this.goPreview(parsed, 'batch');
  },



  chooseFiles() {

    wx.chooseMessageFile({

      count: 10,

      type: 'file',

      extension: batchFormats.BATCH_TEXT_EXTENSIONS,

      success: (res) => {

        this.processFiles(res.tempFiles);

      },

      fail: () => {

        this.setData({ message: '未选择文件', msgType: 'error' });

      }

    });

  },



  chooseImages() {

    wx.chooseMedia({

      count: 9,

      mediaType: ['image'],

      sourceType: ['album', 'camera'],

      success: (res) => {

        this.processImages(res.tempFiles || []);

      },

      fail: () => {

        this.setData({ message: '未选择图片', msgType: 'error' });

      }

    });

  },



  processFiles(files) {

    const fs = wx.getFileSystemManager();

    const entryDate = records.getEntryDate();

    let all = [];

    let done = 0;

    let failed = 0;



    if (files.length === 0) return;



    wx.showLoading({ title: '解析文件中…', mask: true });



    files.forEach((file) => {

      const isXlsx = batchFormats.isXlsxFileName(file.name);

      const readOptions = {

        filePath: file.path,

        success: (r) => {

          try {

            const rows = batchImport.parseFileContent(r.data, file.name, entryDate);

            all = all.concat(rows);

          } catch (e) {

            failed += 1;

          }

        },

        fail: () => {

          failed += 1;

        },

        complete: () => {

          done += 1;

          if (done === files.length) {

            wx.hideLoading();

            if (all.length === 0) {

              this.setData({

                message: failed > 0

                  ? '文件读取或解析失败，请确认格式（含 XLSX/CSV 等）'

                  : '未从文件中识别到有效记录',

                msgType: 'error'

              });

            } else {

              if (failed > 0) {

                wx.showToast({ title: `${failed} 个文件解析失败`, icon: 'none' });

              }

              this.goPreview(all, 'batch');

            }

          }

        }

      };

      if (!isXlsx) readOptions.encoding = 'utf-8';

      fs.readFile(readOptions);

    });

  },



  processImages(files) {

    if (!files.length) return;

    const entryDate = records.getEntryDate();

    let all = [];

    let index = 0;



    this.setData({ imageProcessing: true, message: '', msgType: '' });

    wx.showLoading({ title: '识别图片 1/' + files.length, mask: true });



    const next = () => {

      if (index >= files.length) {

        wx.hideLoading();

        this.setData({ imageProcessing: false });

        if (all.length === 0) {

          this.setData({

            message: '未从图片中识别到有效消费记录',

            msgType: 'error'

          });

        } else {

          this.goPreview(all, 'batch', { images: files.map((f) => f.tempFilePath) });

        }

        return;

      }



      const file = files[index];

      const num = index + 1;

      wx.showLoading({ title: `识别图片 ${num}/${files.length}`, mask: true });



      ocr.parseImageFile(file.tempFilePath, entryDate)

        .then((rows) => {

          all = all.concat(rows);

          index += 1;

          next();

        })

        .catch((err) => {

          wx.hideLoading();

          this.setData({

            imageProcessing: false,

            message: err.message || `第 ${num} 张图片识别失败`,

            msgType: 'error'

          });

        });

    };



    next();

  },



  initVoiceManager() {

    if (manager) return;

    const plugin = requirePlugin('WechatSI');

    manager = plugin.getRecordRecognitionManager();

    manager.onStart = () => {

      this.setData({

        recording: true,

        voiceCancelHint: false,

        voiceStatus: '录音中，松手结束'

      });

    };

    manager.onRecognize = (res) => {
      if (cancelThisSession || !res.result) return;
      const merged = formatVoiceDisplay(voiceSessionBase, res.result, this.data.recordType);
      this.setData({ voiceInput: merged });
    };

    manager.onStop = (res) => {
      const recordType = this.data.recordType;
      if (cancelThisSession) {
        this.setData({
          recording: false,
          voiceInput: voiceSessionBase,
          voiceCancelHint: false,
          voiceStatus: '已取消本次录音'
        });
      } else {
        const fromStop = (res && res.result) ? String(res.result) : '';
        const merged = formatVoiceDisplay(voiceSessionBase, fromStop, recordType);
        const textToParse = (merged || this.data.voiceInput || '').trim();
        this.setData({
          recording: false,
          voiceInput: textToParse,
          voiceCancelHint: false,
          voiceStatus: textToParse ? '识别完成，正在解析…' : '未识别到内容'
        }, () => {
          if (textToParse) this.applyVoiceParse(textToParse);
        });
      }
      cancelThisSession = false;
    };

    manager.onError = () => {

      this.setData({

        recording: false,

        voiceCancelHint: false,

        voiceStatus: '识别出错，请重试'

      });

      cancelThisSession = false;

    };

  },



  onVoiceHoldStart(e) {

    if (!e.touches || !e.touches.length) return;

    voiceSessionBase = (this.data.voiceInput || '').trim();

    cancelThisSession = false;

    touchStartY = e.touches[0].clientY;

    try {

      this.initVoiceManager();

      manager.start({ lang: 'zh_CN', duration: 60000 });

    } catch (err) {

      this.setData({ voiceStatus: '语音插件未启用，请检查 WechatSI 插件配置' });

    }

  },



  onVoiceHoldMove(e) {

    if (!this.data.recording || !e.touches || !e.touches.length) return;

    const dy = touchStartY - e.touches[0].clientY;

    if (dy > SWIPE_CANCEL_PX) {

      cancelThisSession = true;

      this.setData({ voiceCancelHint: true, voiceStatus: '松开取消本次录音' });

    } else if (cancelThisSession) {

      cancelThisSession = false;

      this.setData({ voiceCancelHint: false, voiceStatus: '录音中，松手结束' });

    }

  },



  onVoiceHoldEnd() {

    if (!this.data.recording) return;

    if (manager) manager.stop();

  },



  onVoiceHoldCancel() {

    if (!this.data.recording) return;

    cancelThisSession = true;

    if (manager) manager.stop();

  },



  clearVoiceInput() {

    if (this.data.recording && manager) {

      cancelThisSession = true;

      manager.stop();

    }

    voiceSessionBase = '';

    this.setData({
      voiceInput: '',
      voiceCancelHint: false,
      voiceStatus: '按住下方按钮说话'
    });
  }

});


