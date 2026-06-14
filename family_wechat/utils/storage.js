function getItem(key, defaultValue) {
  try {
    const raw = wx.getStorageSync(key);
    if (raw === '' || raw === undefined || raw === null) return defaultValue;
    return raw;
  } catch {
    return defaultValue;
  }
}

function setItem(key, value) {
  wx.setStorageSync(key, value);
}

function removeItem(key) {
  wx.removeStorageSync(key);
}

module.exports = { getItem, setItem, removeItem };
