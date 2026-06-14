# 家庭财务管理助手 · UI 设计文档

| 项目 | 说明 |
|------|------|
| 对应需求 | [软件需求文档.md](./软件需求文档.md) v1.2 |
| 平台 | 微信小程序 |
| 设计基准 | 750rpx 宽 · iPhone 逻辑稿 375×812 |
| 更新日期 | 2026-05-30 |

> 交互线框预览见 Cursor Canvas：[family-finance-ui-design.canvas.tsx](file:///C:/Users/17721/.cursor/projects/d-GPS-AI-code-test/canvases/family-finance-ui-design.canvas.tsx)（可在 IDE 中打开 beside 聊天）

---

## 1. 设计原则

1. **延续现网风格**：以微信绿 `#07C160` 为主品牌色，卡片式布局，与已实现消费模块视觉一致。
2. **收支对称**：消费/收入共用组件模式，通过 SegmentedControl 切换，减少学习成本。
3. **角色可见**：分析页通过「查看范围」控件区分户主/成员视图，避免数据误读。
4. **真机优先**：scroll-view 必须明确高度；筛选面板打开时隐藏 TabBar。

---

## 2. 设计令牌 Design Tokens

### 2.1 色彩

| 令牌 | 色值 | 用途 |
|------|------|------|
| `brand-primary` | `#07C160` | 主按钮、Tab 选中、顶栏、消费进度条、主 Seg 选中 |
| `brand-secondary` | `#576B95` | 摘要区次要卡片背景 |
| `income-accent` | `#10AEFF` | 收入 Seg 选中、收入金额、收入相关强调 |
| `expense-accent` | `#FA5151` | 支出金额强调、删除/危险操作 |
| `page-bg` | `#F5F5F5` | 页面背景（`page`） |
| `card-bg` | `#FFFFFF` | 卡片、表格、输入区 |
| `text-primary` | `#111111` | 标题、主数值 |
| `text-secondary` | `#666666` | 标签、表格正文 |
| `text-hint` | `#888888` | 帮助文案、占位符 |
| `border-light` | `#EEEEEE` / `#E5E5E5` | 表格分割线、TabBar 顶边 |

### 2.2 圆角与间距

| 令牌 | 值 | 用途 |
|------|-----|------|
| `radius-card` | `16rpx` | `.card` |
| `radius-btn` | `12rpx` | 按钮、输入框、excel-trigger |
| `radius-pill` | `40rpx` | 搜索框 |
| `container-padding` | `24rpx` | `.container` 水平内边距 |
| `card-padding` | `28rpx` | `.card` 内边距 |
| `card-gap` | `24rpx` | 卡片间距 |
| `tabbar-height` | `100rpx + safe-area` | 自定义 TabBar |

### 2.3 字体

| 级别 | 字号 (rpx) | 字重 | 场景 |
|------|------------|------|------|
| 页面标题 | 34 | 600 | user-header 导航标题 |
| 卡片标题 | 32 | 600 | `.card-title` |
| 正文 | 28 | 400 | 默认 `page` 字号 |
| 辅助 | 24–26 | 400 | `.help-text`、表格 |
| 小字 | 20–22 | 400 | TabBar 文案、chart-hint |

---

## 3. 信息架构

```
App
├── 登录 / 注册 (login)
├── 家庭设置 (family-setup)
└── 主框架（已登录 + 已加入家庭）
    ├── Tab 录入 (entry)
    │   ├── Seg: 消费 | 收入
    │   └── 子 Tab: 文本 | 批量 | 语音
    ├── Tab 记录 (records)
    │   └── Seg: 消费记录 | 收入记录
    ├── Tab 分析 (analysis)
    │   └── Seg: 消费分析 | 收入分析 | 收支总览
    └── 用户菜单
        ├── 回收站 (recycle)
        └── 家庭设置 (settings)
```

---

## 4. 全局组件

### 4.1 user-header（已有，扩展标题）

```
┌─────────────────────────────────────── [胶囊]
│ 页面标题                    用户名 [头像] │
└──────────────────────────────────────────
  ↑ #07C160 背景 · 固定 top · z-index 1000
```

- 分析页成员视图：标题改为 **「我的收支分析」**。
- 户主切换成员后：副标题或标题后缀 **「· 张三」**（可选）。

### 4.2 custom-tab-bar（已有，文案调整）

| 索引 | 文案建议 | 页面 |
|------|----------|------|
| 0 | 录入 | entry |
| 1 | 记录 | records |
| 2 | 分析 | analysis |

- 选中色 `#07C160`，未选中 `#999999`。
- 高度 `calc(100rpx + env(safe-area-inset-bottom))`，`z-index: 900`。

### 4.3 SegmentedControl（页内切换）

复用现有 `.tabs` / `.tab-item` 样式，新增变体：

| 变体 | 选项 | 页面 |
|------|------|------|
| `seg-expense-income` | 消费 \| 收入 | 录入 |
| `seg-record-type` | 消费记录 \| 收入记录 | 记录 |
| `seg-analysis-type` | 消费分析 \| 收入分析 \| 收支总览 | 分析 |

- 容器：`#F0F0F0` 背景，内边距 `6rpx`，圆角 `12rpx`。
- 选中项：白底 + 品牌色文字；**收入侧选中**可用 `#10AEFF` 区分。

### 4.4 summary-card（录入页摘要）

双卡横排，与现网一致：

| 模式 | 左卡 | 右卡 |
|------|------|------|
| 消费 | 本月支出（绿底） | 本月笔数 / 总笔数（蓝灰底） |
| 收入 | 本月收入（蓝底 `#10AEFF`） | 本月笔数 / 总笔数（蓝灰底） |

---

## 5. 页面设计

### 5.1 登录页 `login`

- 顶部品牌区：绿色块 + 产品名。
- 白色卡片：账户名、密码输入（`.form-input`）、主按钮、注册链接。
- 无 TabBar。

### 5.2 录入页 `entry`

**结构（自上而下）**

1. user-header「录入」
2. Seg：消费 | 收入
3. summary-row 双卡
4. card：录入区
   - 子 Seg：文本 | 批量 | 语音
   - **文本 Tab**：textarea + 主按钮「智能解析」
   - **批量 Tab**：选文件 / 相册 OCR / 粘贴 + 解析按钮
   - **语音 Tab**（消费/收入共用交互）：
     - 识别结果 textarea（可编辑、可清除）
     - 状态行 + 绿色「按住 说话」大按钮
     - 提示：按住录音 · 松手结束 · 上滑取消 · **识别完成后自动解析**
     - 无「选择音频文件」区域
     - 解析失败时显示次要按钮「重新解析」（有识别文字且未录音时）
5. scroll-view + TabBar

**收入模式差异**

- placeholder、help-text 改为收入示例文案。
- 解析预览列字段不同（见 5.6）。

### 5.3 记录页 `records`

**结构**

1. user-header「记录」
2. Seg：消费记录 | 收入记录
3. 搜索栏（圆角 pill）
4. 批量操作工具栏
5. 横向 scroll 表格（Grid 固定列宽 + 虚拟滚动）
6. TabBar

**消费表格列**：日期 · 金额 · 物品 · 商家 · 分类 · 大类 · 付款 · 操作

**收入表格列**：日期 · 金额 · 说明 · 收入分类 · 收款方式 · 录入人 · 操作

- 收入金额可用 `#10AEFF` 着色（可选，与支出 `#333` 区分）。

### 5.4 分析页 `analysis`

**结构**

1. user-header（成员为「我的收支分析」）
2. Seg：消费分析 | 收入分析 | 收支总览
3. **筛选 card**（见 5.4.1）
4. **stats-grid** 四宫格指标
5. **chart-card** 分类占比（`.bar-item` 进度条）
6. 「详细分析」主按钮（消费/收入分析）
7. 详细分析展开区：子分类/时间趋势/汇总表
8. TabBar（筛选面板打开时隐藏）

#### 5.4.1 筛选区 · 查看范围（核心）

**户主 / 管理员**

```
┌─ 筛选 ─────────────────────────────┐
│ 查看范围  [ 家庭总体        ▾ ]     │  ← excel-trigger 风格
│ 起始      [ 2026-01-01      ▾ ]     │
│ 截止      [ 2026-05-30      ▾ ]     │
│ 大类/收入分类 …                     │
└────────────────────────────────────┘
```

- 「查看范围」Picker 选项：**家庭总体**、各家庭成员姓名。
- 默认：**家庭总体**。
- 选中成员后，stats / 图表 / 表格全部按该成员 `createdBy` 过滤。

**家庭成员**

- **不展示**「查看范围」行。
- Callout 可选：「以下为你的个人收支统计」。
- 其余筛选项（日期、分类）保留。

#### 5.4.2 收支总览

- 顶部大号 **结余**（`#07C160`，正数）/ 支出（红）/ 收入（蓝）三指标。
- 下方并列：消费大类 TOP + 收入分类 TOP（各 UsageBar / bar-item）。
- 查看范围规则同 5.4.1。

#### 5.4.3 时间趋势

| 时间点数 | 图表 |
|----------|------|
| ≤ 20 | 横向 bar-item 列表 |
| > 20 | Canvas 折线图 + 面积填充 |

### 5.5 解析预览 `preview`

- 顶栏固定：标题 + 说明 + **确认保存** / **取消**。
- 双层 scroll-view 表格（与现网 preview 一致）。
- 收入预览增加「录入人」只读列。

### 5.6 家庭设置 `settings`

- 区块：家庭信息、成员、**消费分类**、**收入分类**（四类 Pill/tag）、退出登录。
- 收入分类首版只读展示：工资、理财、借款、其他。

### 5.7 回收站 `recycle`

- 卡片列表 + 左上角 **收支类型** Pill（消费/收入）。
- 批量工具栏与现网一致。

---

## 6. 交互规范

| 场景 | 行为 |
|------|------|
| Seg 切换 | 保留各自草稿/筛选状态，不刷新其他 Tab |
| 智能解析 | → preview → 确认后 Toast + 返回录入 |
| 筛选面板 | 底部 sheet，遮罩 `catchtap` 关闭，确定/取消 |
| 分析 Loading | `wx.showLoading`，不用全屏 mask 挡 TabBar |
| 户主切换成员 | 立即重新聚合，缓存 key 含 `analysisScope` |
| 成员进入分析 | 强制 `analysisScope = self`，无 UI 切换 |

---

## 7. 组件与样式映射

| 设计组件 | 实现路径 |
|----------|----------|
| user-header | `components/user-header/` |
| custom-tab-bar | `custom-tab-bar/` |
| SegmentedControl | `.tabs` / `.tab-item`（`app.wxss`） |
| summary-card | `.summary-row` / `.summary-card` |
| filter excel-trigger | `.excel-trigger`（analysis） |
| scope-picker | 新增 `.scope-trigger` 或复用 excel-trigger |
| bar-chart | `.bar-item` / `.bar-track` / `.bar-fill` |
| line-chart | `#time-spline-canvas` + `utils/spline-chart.js` |
| data-table | `.data-table` Grid 布局 |
| 布局高度 | `utils/layout.js` → `scrollHeight` |

---

## 8. 新增样式建议（v1.1）

```css
/* 收入 Seg 选中态 */
.tab-item.active.income {
  color: #10AEFF;
}

/* 收入摘要卡 */
.summary-card.income {
  background: linear-gradient(135deg, #10AEFF, #0d8fd9);
}

/* 收支类型 Pill */
.type-pill-expense { color: #666; background: #f0f0f0; }
.type-pill-income { color: #10AEFF; background: #e8f6ff; }

/* 分析范围提示 */
.scope-hint {
  font-size: 24rpx;
  color: #888;
  margin-bottom: 16rpx;
}
```

> 小程序内 gradient 可按现网 summary-card 写法；收入卡建议纯色 `#10AEFF` 以简化真机兼容。

---

## 9. 页面清单与优先级

| 优先级 | 页面 | 变更类型 |
|--------|------|----------|
| P0 | entry | 增加消费/收入 Seg + 收入录入 UI |
| P0 | records | 增加 Seg + 收入表格列 |
| P0 | analysis | 三 Seg + 查看范围 + 收支总览 |
| P0 | preview | 收入预览列 |
| P1 | record-edit / income-edit | 收入编辑表单 |
| P1 | settings | 收入分类区块 |
| P1 | recycle | 收支类型标识 |
| P2 | login / family-setup | 文案微调（可选） |

---

## 10. 修订记录

| 版本 | 日期 | 说明 |
|------|------|------|
| 1.0 | 2026-05-30 | 首版，对齐软件需求文档 v1.2 |
| 1.1 | 2026-06-14 | 录入页语音 Tab：去掉音频文件区；识别后自动解析 |
