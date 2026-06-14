# 云函数目录说明

本目录（`cloud/`）为微信云开发 **云函数根目录**（见 `project.config.json` 的 `cloudfunctionRoot`）。

## 可部署的云函数（仅此 7 个）

| 目录 | 说明 |
|------|------|
| `auth/` | 微信登录、自动建表 |
| `family/` | 创建/加入家庭 |
| `record/` | 消费记录 |
| `income/` | 收入记录 |
| `recycle/` | 回收站 |
| `category/` | 分类配置 |
| `analysis/` | 收支分析 |

右键以上目录 → **上传并部署：云端安装依赖**。

## 请勿部署

- **不要**部署 `cloud/` 根目录本身
- 公共源码已移至项目根 **`cloud-shared/common/`**，各函数内 `common/` 为同步副本

修改公共代码后：

```bash
node scripts/sync-cloud-common.js
```

然后重新部署受影响的云函数。
