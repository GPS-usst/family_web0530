/**
 * 批量导入：文本/表格格式常量
 */
const BATCH_TEXT_EXTENSIONS = [
  'txt', 'csv', 'tsv', 'json', 'log', 'md', 'xml', 'html', 'htm',
  'yaml', 'yml', 'ini', 'cfg', 'conf', 'dat', 'text', 'ssv', 'psv',
  'rtf', 'sql', 'properties', 'ts', 'asc', 'xlsx'
];

const BATCH_BINARY_EXTENSIONS = ['xlsx'];

const BATCH_TEXT_EXT = BATCH_TEXT_EXTENSIONS.map((e) => `.${e}`);

const BATCH_EXT_HINT = 'TXT、CSV、TSV、JSON、XLSX、XML、HTML、YAML、LOG、MD 等';

function isXlsxFileName(fileName) {
  return /\.xlsx$/i.test(fileName || '');
}

function isBinaryBatchFile(fileName) {
  return isXlsxFileName(fileName);
}

module.exports = {
  BATCH_TEXT_EXTENSIONS,
  BATCH_BINARY_EXTENSIONS,
  BATCH_TEXT_EXT,
  BATCH_EXT_HINT,
  isXlsxFileName,
  isBinaryBatchFile
};
