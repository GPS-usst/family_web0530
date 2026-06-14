function ok(data, message) {
  return { code: 0, message: message || 'ok', data: data == null ? null : data };
}

function err(code, message, data) {
  return { code: code || 500, message: message || 'error', data: data || null };
}

module.exports = { ok, err };
