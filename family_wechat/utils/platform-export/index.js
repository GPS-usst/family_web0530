const { parseExportText } = require('./parse');
module.exports = { parseExportText, parseExportContent: require('./parse').parseExportContent, PLATFORMS: require('./profiles').PLATFORMS };
