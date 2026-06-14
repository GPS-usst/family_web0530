# 家庭财务管理助手 · 微信小程序

基于 [软件设计文档.md](./软件设计文档.md) v2.0 实现：**前后端分离 + 微信云开发**。

## 架构

- **前端**：`pages/`、`components/`、`utils/cloud-api.js`
- **后端**：`cloud/` 云函数（auth、family、record、income、recycle、category、analysis）
- **数据**：云数据库集合 `users`、`families`、`members`、`expenses`、`incomes`、`recycle`、`category_configs`、`analysis_cache`

## 首次部署

完整步骤与报错排查见 **[CLOUD_SETUP.md](./CLOUD_SETUP.md)**。

1. 微信开发者工具打开 `family_wechat` 目录，绑定已开通**云开发**的 AppID。
2. 点击「云开发」创建环境，将环境 ID 填入 `config/cloud.js` 的 `ENV_ID`。
3. 左侧 `cloud/` 右键 → **选择云环境**（与 `ENV_ID` 一致）。
4. 对 **7 个子目录**分别「上传并部署：云端安装依赖」（**勿**部署 `cloud/` 根目录）：
   - `cloud/auth`、`cloud/family`、`cloud/record`、`cloud/income`、`cloud/recycle`、`cloud/category`、`cloud/analysis`
   - 公共源码在 `cloud-shared/common/`；修改后运行 `node scripts/sync-cloud-common.js` 再重部署。详见 [cloud/README.md](./cloud/README.md)
5. 若控制台有 **CreateFailed** 函数，先删除再重新部署。
6. 编译运行 → 微信一键登录 → 创建家庭。

## 本地模式（无云开发）

将 `config/cloud.js` 中 `USE_CLOUD` 设为 `false`（**当前默认**），可使用原有本地账户登录与 `wx.storage` 存储，无需购买云开发资源包。

登录页选择「账户登录」注册/登录即可调试。

## 云开发报错排查

详见 [CLOUD_SETUP.md](./CLOUD_SETUP.md)。常见错误：

| 错误码 | 含义 | 处理 |
|--------|------|------|
| `-501000` | 云函数/环境未找到 | 部署云函数；绑定云环境；检查 `ENV_ID` |
| `-504002` | 云函数执行失败 | 查看日志；sync common 后重部署 |
| `-502005` | 数据库集合不存在 | 重部署 `auth`+`family`；或手动建集合 |
| CreateFailed / 创建云函数失败 | 部署失败或误部署根目录 | 删云端失败函数；只部署 7 个子目录 |
| `-502003` | 数据库无权限 | 集合设为「仅云函数可读写」 |
| `76000275` | 未购买资源包 | 开通资源包或 `USE_CLOUD: false` |

## 目录

```
family_wechat/
├── cloud/           7 个云函数（可部署）
├── cloud-shared/    公共模块源码（勿部署，用 sync 脚本同步）
├── config/          cloud.js、分类默认配置
├── pages/           小程序页面
├── utils/           cloud-api、data-source、业务工具
├── 软件需求文档.md
├── UI设计文档.md
└── 软件设计文档.md
```

## 开发说明

- 解析（文本/语音/批量）仍在端侧 `utils/parser.js`，保存时调用云函数 `record.batchCreate` / `income.batchCreate`。
- 分析聚合由云函数 `analysis` 完成，前端 `utils/analysis.js` 在云模式下转调 `cloud-api`。
- 收入录入解析见 `utils/income-parser.js`；收支 SegmentedControl UI 可按 UI 设计文档继续扩展。
