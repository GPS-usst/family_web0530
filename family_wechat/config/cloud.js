/**
 * 云开发开关
 *
 * USE_CLOUD = true  需在微信公众平台开通云开发并购买资源包（含免费套餐），
 *                   并在开发者工具部署 cloud/ 下云函数。
 * USE_CLOUD = false 使用本地账户登录 + wx.storage，无需云开发套餐（适合当前调试）。
 *
 * 若出现错误「Please purchase a package first / 76000275」，
 * 说明云环境未开通套餐，请暂时保持 USE_CLOUD 为 false，或前往：
 * 开发者工具 → 云开发 → 开通环境 → 选择资源包
 *
 * 完整部署与报错排查见 CLOUD_SETUP.md
 */
module.exports = {
  USE_CLOUD: true,
  ENV_ID: 'cloud1-d6gp2mfbs637e1b0b'
};
