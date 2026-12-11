# 37°NAV

> 纯原生零构建、通透玻璃美学的个人效率桌面导航与新标签页（支持 PWA 离线秒开，一键部署到 Cloudflare Pages / GitHub Pages）。

## 核心特性

- **通透无磨砂玻璃主题**：桌面常驻控件、侧边栏、Dock、搜索栏、待办与番茄钟便签统一采用轻透清澈玻璃；时间中心、日历、天气等信息密集型浮窗保留高可读磨砂玻璃。
- **多分类桌面网格与彩虹 Dock**：支持拖拽自动排布、文件夹归类、滚轮切换分类、侧边栏分类编辑；Dock 栏支持按点击频次智能排序、常用固定与自然倒影。
- **智能混合搜索栏**：
  - 支持 **网页搜索 / AI 助手 / 常用站内** 横向引擎切换与自定义搜索引擎；
  - 支持快捷前缀 + 空格秒切（`g` / `b` / `bi` / `gh` / `bl` / `zh` / `xhs` / `gpt` / `ds` / `cl`）；
  - 集成**本地桌面/Dock 站点直达**、**即时算术计算器**、**搜索历史**与**实时搜索联想**。
- **时间中心 / 日历 / 天气**：
  - 点击顶部时间打开「时间中心」（精准秒级读数、今日/今年进度条、多时区世界时钟、秒数/冒号呼吸/3 种文字质感快捷切换）；
  - 点击日期打开农历/节假日日历弹窗，点击温度打开多城市天气预报窗口。
- **内置效率套件**：
  - **待办清单**：三色优先级、状态筛选胶囊、双击原地编辑、拖拽排序、5 秒防误删撤销栏与角标计数；
  - **番茄钟和便签**：发光双层进度环、专注目标联动待办、近 7 日统计、Web Audio 结束风铃与 5 种合成白噪音；便签支持搜索、6 色主题、置顶、快捷插入与 Markdown 导出；
  - **沉浸专注模式**：3D 翻页时钟 / 专注倒计时双模式、通透/极光/纯黑三种背景氛围与静止自动隐藏控制坞。
- **多源高清图标引擎**：多源并发抓取、ICO 最大帧解析、App Store 域名交叉校验、IndexedDB LRU + Stale-While-Revalidate 缓存与首字母降级。
- **PWA 离线秒开**：内置 `manifest.webmanifest` 与 `sw.js`（核心资源 SWR 秒开 + 外部壁纸/图标离线缓存），支持安装为桌面独立窗口应用。

## 快捷键一览

| 快捷键 | 作用 |
| --- | --- |
| `Ctrl + K` | 打开全局命令面板（搜站点 / 执行指令） |
| `?` | 打开快捷键速查表 |
| `/` | 聚焦顶部搜索栏 |
| `Tab` | 搜索栏空输入时循环切换常用引擎 |
| `Ctrl + Enter` | 在新标签页打开搜索结果 |
| `Ctrl + ,` | 打开偏好设置 |
| `Esc` | 关闭当前弹窗 / 面板 / 退出专注模式 |
| `Space` | 专注模式倒计时下启停计时 |
| `F` | 专注模式下切换全屏 |
| `S` | 专注模式时钟下切换秒数显示 |

## 快速部署

本项目为 **100% 纯静态原生 ES Modules + CSS**，无需 Node.js 编译打包：

### 1. Cloudflare Pages + 邮箱免密登录 & R2 云同步（推荐）
1. 将本仓库推送至 GitHub；
2. 在 Cloudflare Dashboard 选择 **Workers & Pages → 创建 → Pages → 连接到 Git**，选择你的仓库；
3. 构建命令留空，构建输出目录填写 `.`（根目录），保存部署（`_headers`、`functions/api/auth.js` 与 `functions/api/r2-sync.js` 会自动生效）；
4. **开启跨设备云同步与邮箱免密登录**：
   - **Cloudflare R2（支持同步本地上传的图片/视频壁纸，最大 50MB）**：创建 R2 存储桶 `37nav-sync`，在 Pages 项目 **设置 → 绑定 → R2 存储桶** 添加变量名 **`NAV_SYNC_R2`**；
   - **邮箱 6 位验证码免密登录**：
     - 创建 KV 命名空间并绑定为 **`NAV_SYNC_KV`**（用于验证码与频率限制）；
     - 部署绑定了 `send_email` 的发信 Worker 并在 Pages 绑定 Service Binding **`MAILER`**；
     - 在环境变量中配置 **`AUTH_SECRET`**（至少 16 位随机密钥）与 **`MAIL_FROM`**（如 `noreply@yourdomain.com`）；
   - 重新部署后即可在「**偏好设置 → 关于 → 跨设备私有云同步**」中使用 **CF R2（邮箱免密 / 同步码）** 或 **GitHub Gist** 同步数据。

### 2. Cloudflare Workers Static Assets
项目根目录已包含 [wrangler.jsonc](./wrangler.jsonc)，安装 Wrangler 后执行：

```bash
npx wrangler deploy
```

### 3. GitHub Pages
在仓库 **Settings → Pages** 中将 Source 设为 `Deploy from a branch`，选择 `main` 分支与 `/ (root)` 目录保存即可。

## 本地预览

任意静态文件服务器均可直接启动（需通过 `http://localhost` 或 `https://` 访问以启用 ES Modules 与 PWA）：

```bash
python -m http.server 8788
```

随后在浏览器打开 `http://127.0.0.1:8788/`。

## 开源协议

基于 [MIT License](./LICENSE) 开源。