# 固定壳层与局部滚动实现记录

> 日期：2026-12-17
> 目标：顶部导航固定、底部导航固定、仅中间内容区独立滚动；禁止 `html/body/WebView` 整体滚动；局部列表独立滚动。

## 1. 实现结构

```text
html, body               高度 100%，overflow: hidden
└─ #app                  高度 100dvh，display:flex; flex-direction:column; overflow:hidden
   ├─ section.screen     flex:1; min-height:0; display:flex; flex-direction:column; overflow:hidden
   │  ├─ header.ef-topbar    flex:none（在滚动容器之外，始终贴顶）
   │  └─ .content / .schedule-content
   │        flex:1; min-height:0; overflow-y:auto; overscroll-behavior:contain
   │        （只有这里可以上下滚动）
   ├─ nav.ef-tabbar      flex:none; position:static（在滚动容器之外，始终贴底）
   └─ dialog.ef-dialog   原生模态层；面板 max-height + 内部 overflow-y:auto
```

- 全应用统一使用该壳层；课表、学期、数据源、设置、课程编辑、学期编辑页面全部套用。
- 底部导航在所有路由都保留并固定在底部；编辑页高亮父级标签（课程编辑 → 课表，学期编辑 → 学期）。
- 移除了之前的 `body.ef-has-tabbar` padding、`body.ef-schedule-route` 高度补救和 `position:fixed` 顶部/底部依赖；不再依赖 body 滚动。
- 移除 `can-rail` 侧栏分支，底部导航在所有宽度保持贴底；窄屏与桌面模拟均为底部固定。
- 页面内部需要滚动的区域独立处理：课程表内容区、表单内容区长列表、单日详情 `.day-detail-list`、模态框 `.ef-dialog > .ef-panel` 各自 `overflow-y:auto`，不影响壳层。

## 2. 验证记录（真机 HUAWEI BMH-AN10，Android 12 / API 31，424×892 CSS px）

### 2.1 全路由检查

- 课表 / 学期 / 数据源 / 设置四个标签切换后：
  - `document.documentElement.scrollHeight === clientHeight === 892`
  - `document.body.scrollHeight === clientHeight === 892`，`body` 计算样式 `overflow-y: hidden`
  - `window.scrollTo(0,200)` 后 `window.scrollY === 0`
  - 顶部栏 `topbar.y = 0`，底部栏 `tabbar.bottom = 892.35`，均不随尝试滚动改变
  - `.screen > .content` 计算样式 `overflow-y: auto`
- 课程编辑页（内容确实超出视口）：
  - `content.clientHeight = 710`，`content.scrollHeight = 1299`
  - `content.scrollTop = 300` 后：`window.scrollY = 0`、`documentElement.scrollTop = 0`
  - 顶部栏 `topbar.y = 0`、底部栏 `tabbar.bottom = 892.35` 不变
  - 底部导航仍可见，课程编辑对应“课表”标签保持高亮

### 2.2 较矮视口模拟（360×500）

- 设置页：
  - 文档/body 的可滚动高度均为 500，无整体滚动；`window.scrollY = 0`
  - 顶部栏 `y = 0`，底部栏 `bottom = 500`
  - 内容区 `clientHeight = 318`、`scrollHeight = 712`
  - `content.scrollTop = 160` 后：内容滚动生效，顶部栏/底部栏位置不变，`window.scrollY = 0`、`documentElement.scrollTop = 0`

### 2.3 构建与测试

- `node --test`：54/54 通过
- `pnpm build`、`assembleDebug` 成功
- 最新 Debug APK SHA-256：`dc267a2c566c5e4e93a11e0bd1d129eab78ef864e542e3facdb00cc23bd45a47`
- 截图：`docs/migration/ui/app-shell-scroll.png`（课程编辑内容滚动到中段，顶部栏与底部导航保持固定）

## 3. 说明

- 弹窗/抽屉使用原生 `<dialog>`，不参与页面内容滚动；课程详情和单日详情内容过长时在面板或列表内部滚动。
- 该实现只调整应用壳层和滚动容器，不修改课程数据、时间计算、Repository 或业务交互逻辑。
