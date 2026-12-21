# 课程表主页布局重构分析与方案

> 日期：2026-12-17
> 范围：只重构课程表主页面布局；不改课程数据结构、不修改时间/周次计算、不删除现有功能。

## 1. 当前 DOM / Widget 树

```text
.screen.schedule-screen
├─ header.ef-topbar
│  ├─ h1.ef-pair → // SCHEDULE + 课表
│  └─ button.ef-btn（主题模式快速切换）
└─ .content.schedule-content
   ├─ .schedule-title-row（Current term 眉标、学期名、新建课程）
   ├─ .ef-facts.schedule-facts（周次、日期范围、可见课程数）
   ├─ .week-row（上周 / 周次标签 / 下周 / 条件“回到本周”）
   ├─ .source-chips（全部 / 手动 / 学习通）
   └─ .schedule-board
      ├─ .schedule-head（CSS Grid：26px + repeat(7, 1fr)）
      │  └─ .corner + 7 × .day-head
      └─ .schedule-body（另一套 CSS Grid：26px + repeat(7, 1fr)）
         ├─ .period-col > N × .period-cell（高度 --period-h）
         └─ 7 × .day-col（position:relative、高度 calc(--period-h*--periods)）
            └─ 绝对定位 button.course-block（left/width 按 lane 百分比）
```

当前课程块数据来自领域层 `layoutWeek`：包含 `courseId/title/teacher/location/startPeriod/rowIndex/rowSpan/dayIndex/columnIndex/columnCount`；布局重构必须继续原样消费这些字段，不重新计算时间。

## 2. 实测布局约束（重构前，HUAWEI BMH-AN10 / 424×892 CSS px）

- `.schedule-head` 与 `.schedule-body` x 均为 8.58，宽度均为 406.95；表头 7 个 `.day-head` 与 7 个 `.day-col` x/宽度逐一相等（54.42/54.43）。
- 但两者是**独立 Grid**，列宽定义重复写在两条 CSS 规则中；时间轴与课程区也是独立元素，只共享 `--period-h` 变量。
- 当前表头 35.6px，节次行高 41.99px；课程块从行起点 +1px 开始、高度为 rowSpan×行高 -2px；8 个课程块全部覆盖真实起止节次。
- 当前屏幕中课表从 y≈355 开始，头部/学期/周次/筛选占用约 347px；内容依赖 body 滚动。

## 3. 当前布局问题

1. **结构性问题：列/行不是共享定义**。表头与网格、时间轴与课程区是两套 Grid/两套盒模型；目前数值一致只是重复声明恰好相等，修改边框、padding 或间距后存在错位风险。
2. **课程块定位依赖日列内部绝对定位**，而不是同一个网格系统中的显式行/列跨度；虽然跨节次高度正确，但结构上不能保证时间轴和课程区的统一网格。
3. **顶部标题区操作不足且不够紧凑**：右侧只有主题模式按钮；缺少设置入口与真实同步状态；自动同步未实现，不能做成假按钮。
4. **信息区留白偏多**：学期信息、周次导航、来源筛选三块各自高度较大，垂直节奏松散；周次导航中的“回到本周”作为额外节点插入会打破左右对齐。
5. **筛选区层级不清**：chip 行与周次导航缺少统一的水平基准和视觉从属关系。
6. **重叠课程可读性风险**：重叠分列后窄 lane 使用横排中文，会出现逐字异常换行；缺少单日详情视图。
7. **滚动模型不符合要求**：内容随 body 滚动；底部导航固定，但内容区不是独立滚动容器。
8. **当前日装饰偏多**：整列淡黄底色属于非必要装饰，当前日只需要明确的黄色状态标记。

## 4. 重构方案

### 4.1 应用壳与顶部（A）
- 顶栏保持 `// SCHEDULE` + 课表；右侧紧凑区包含：
  - 真实状态字段 `AUTO SYNC / 本地`（阶段 7 接入数据源前不伪造可点击同步）；
  - 主题模式按钮（保留现有快速切换）；
  - 设置按钮（跳转现有设置页）。
- 课表页专用紧凑 padding；1px 底线；顶栏位于独立滚动内容区之外。

### 4.2 学期信息带（B）
- 两行紧凑布局：第一行学期名称 + 新建课程；第二行真实字段（当前/所选周次、总周数、日期范围、可见课程数）。
- 去掉大块留白；操作按钮与标题对齐。

### 4.3 周次导航（C）
- 三列 Grid：`1fr auto 1fr`，左右按钮落在统一基线；中心 week 编号使用宽体等宽数字 `15 / 20`。
- “本周”作为右列内的条件按钮，不破坏中心对称；筛选条位于其下，视觉更轻。

### 4.4 来源筛选（D）
- 单一紧凑 strip：`// SOURCE` 眉标 + 来源 chips（真实计数）；选中仍使用强调色填充；与周次导航共享左右边距。

### 4.5 课表主体（E）
- **单一 Grid**：
  ```css
  .schedule-grid {
    display: grid;
    grid-template-columns: var(--time-col-w) repeat(7, minmax(0, 1fr));
    grid-template-rows: var(--day-head-h) repeat(var(--periods), var(--period-h));
  }
  ```
- 表头、时间轴、7×N 背景网格、7 个日叠加层全部为同一 Grid 的显式 grid item。
- 时间轴列宽 `--time-col-w`、日期表头列宽与课程区列宽由同一 track 定义保证；时间轴行高与课程区行高由同一 `--period-h` 行轨道保证。
- 表头日期改为可点击按钮（切角），点击打开单日详情对话框；课程块仍打开课程详情。
- 课程块位于所在日列叠加层内，`top = rowIndex × --period-h`、`height = rowSpan × --period-h`（仅保留统一 1px 内缩边距），不根据视觉需要改动高度；重叠 lane 按真实 `columnIndex/columnCount` 分列。
- 课程块信息层级：顶部宽体小来源码（MAN/CX 等）→ 课程名（优先展示）→ 教室（辅助）；窄 lane 使用竖排标题，完整信息通过课程详情/单日详情查看。
- 当前日期只保留黄色日期表头填充（清晰状态标记），移除整列淡黄装饰；空网格仅保留细线。
- 课程区独立滚动：课表屏幕固定高度、顶栏固定、内容区 `overflow-y:auto`；底部标签栏继续固定。

### 4.6 必须保持
- 课程数据结构、Repository、领域周次/节次/单双周/布局计算不变。
- 现有主题切换、筛选、周切换、新建/编辑/删除/隐藏/恢复、学期管理、设置、来源占位、返回键行为不删除。
- 重构后使用 CDP 做几何断言：表头与日列 x/宽度一致；时间单元格 y/高度与课程区行边界一致；课程块 top/height 对应真实起止节次；有重叠课程时 lane 分列且不越界。

## 5. 实施结果（2026-12-17）

### 5.1 代码改动

- `src/presentation/app.js`
  - 课表主页改为 A–E 结构：顶栏操作区（Auto Sync 本地状态、主题、设置）、学期信息带、三列周次导航、来源筛选条、单一 `.schedule-grid`。
  - 日期表头改为按钮（切角），点击打开新增的单日详情对话框；课程详情、单日详情、课程编辑之间保持历史栈返回。
  - 课程块增加来源微标签（MAN/CX/JW）与教室辅助信息；重叠 lane 使用竖排标题；完整内容仍通过课程详情/单日详情查看。
  - 保留全部课程数据、Repository 调用、领域布局结果、筛选/周切换/编辑/删除/隐藏恢复行为。
  - 课表页路由时 `body.ef-schedule-route` 控制独立滚动容器；其它页面保持原 body 滚动。
- `src/styles/app.css`
  - 使用单一 Grid：`grid-template-columns: var(--time-col-w) repeat(7, minmax(0, 1fr))`、`grid-template-rows: var(--day-head-h) repeat(var(--periods), var(--period-h))`。
  - 日期表头、时间轴、背景网格、7 个日叠加层全部是该 Grid 的显式 grid item；课程块在日叠加层内按 `rowIndex × --period-h` 与 `rowSpan × --period-h` 定位。
  - 移除旧 `.schedule-head/.schedule-body/.day-col` 双 Grid 结构；移除整列淡黄装饰。
  - 新增单日详情对话框样式、竖排窄 lane 样式、顶部状态/设置操作样式。

### 5.2 几何断言（HUAWEI BMH-AN10 真机，424×892 CSS px）

```json
{
  "passed": true,
  "problems": [],
  "summary": {
    "grid": { "x": 8, "width": 408.12, "height": 495.1 },
    "periodH": 46,
    "periodCount": 10,
    "dayColumns": 7,
    "courseBlocks": 8,
    "headerOverlayAlignment": "x/width delta 0px for all 7 days",
    "content": { "clientHeight": 714, "scrollHeight": 714, "overflowY": "auto" },
    "outerScroll": 0
  }
}
```

- 7 个日期表头与 7 个日叠加层 x/宽度差值全部为 0。
- 10 个时间单元格每行高 45.99px（`--period-h: 46px` + 小数像素），首行与课程区顶部一致。
- 2 节课程块高度 90px（`2 × 46 - 2`，仅保留统一 1px 边距）；`top = overlay.y + rowIndex × 46 + 1`。
- 重叠课程 lane 宽度 24.35px，两个 lane 均严格位于周一 52.7px 日列内，不越界；竖排标题可读。
- 360/390/430 CSS 宽模拟：无横向溢出，表头/日叠加层 x/宽度差值仍为 0；360/390 较矮视口由 `.schedule-content` 内部滚动，底部导航固定；424/430 可完整显示 10 节。
- 课表内容区 `overflow-y:auto`，424 宽下 `scrollHeight=clientHeight=714`；外层 `document` 无额外滚动（outerScroll=0）。

### 5.3 功能回归

- 通过 CDP 真机交互回归：来源筛选（手动 4 块 / 全部 8 块）、下周/本周切换、单日详情（周一 3 门）、课程详情、编辑页进入/返回。
- `node --test` 54/54 通过；`pnpm build`、`assembleDebug` 成功。
- 最新 Debug APK SHA-256：`8aa8b04c757147376ed47dfbee1c8532e055d39d04f418367e765adf039e26dd`。

### 5.4 截图

- 重构前：`docs/migration/ui/schedule-before.png`
- 重构后浅色：`docs/migration/ui/schedule-after-light.png`
- 重构后深色：`docs/migration/ui/schedule-after-dark.png`
- 重叠课程竖排 lane：`docs/migration/ui/schedule-after-overlap.png`
- 单日详情对话框：`docs/migration/ui/schedule-after-day-detail.png`

### 5.5 未做/说明

- **自动同步**：当前数据源适配尚未接入（阶段 7），顶部只显示真实状态 `AUTO SYNC / 本地`，不做假同步按钮或假开关。
- **单日详情**：通过点击日期表头打开；已完成重叠/完整信息查看，并保留课程详情/编辑入口。
- **未验证**：真实设备不同系统字体缩放、横屏、软键盘弹起时课表仍保持内部滚动的专项测试留阶段 8/9。
