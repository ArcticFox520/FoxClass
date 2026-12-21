# 数据源集成方案与契约基线（阶段 7）

> 日期：2026-12-17
> 输入：工作区外脱敏接口文档（`超星学习通接口文档/`、`重庆电子科技职业大学教务系统接口文档/`）与已确认决策 D-010～D-012、D-019～D-022。
> 安全约束：本文件只记录端点、字段、状态与映射，不记录真实账号、密码、Cookie、JWT、验证码、身份信息或原始 HAR 响应值。所有真实值只在运行时由环境变量注入。

## 1. 数据源能力

| sourceId | 名称 | 密码登录 | 短信验证码登录 | 静默密码重登 | 课表导入 |
|---|---|---|---|---|---|
| `chaoxing` | 学习通 | 是 | 是（文档 `fanyaloginbycode`） | 是（保存密码后） | 是 |
| `cquet` | 学校教务 | 是（`jwxtwx` JSON/JWT） | 否 | 是（保存密码后） | 是 |

- `cquet` 的企业微信 OAuth 按阶段 7 范围暂不实现（接口文档 06 记录为后续可选能力）；不伪造 UI/接口。
- 学习通图形汉字点选验证码：已依据 ProxyPin 抓包归档中的验证码前端 SDK 还原 `captchaKey/token/iv/image/check` 流程；Native 保存临时挑战与 `validate`，JS 通过居中弹窗展示图片并回传点击坐标。真实环境验证仍待注入账号/公开挑战复验。
- CQUET 登录图形验证码：已适配 `/getVerifyImg` 返回的图片与 `codeval`，通过同一验证码弹窗输入图片字符；登录失败且服务端提示验证码时自动进入该流程。当前抓包记录本校默认验证码关闭。

## 2. 学习通（Chaoxing）

### 2.1 端点与流程

| 操作 | 方法/端点 | 说明 |
|---|---|---|
| 密码登录 | `POST https://passport2.chaoxing.com/fanyalogin` | 表单；`uname`/`password` 使用浏览器端 AES-CBC 加密后的 Base64；`validate` 空（无图形验证时） |
| 短信发送 | `POST https://passport2.chaoxing.com/num/booleanCode?key=<phone>&type=1` | `true` 表示需先通过图形验证码 |
| 短信发送 | `GET https://passport2.chaoxing.com/num/phonecode` | `phone/code/type/needcode/countrycode/validate/fid` |
| 短信登录 | `POST https://passport2.chaoxing.com/fanyaloginbycode` | 表单；手机号明文 `uname`，验证码使用 Chaoxing AES 加密后再做一次 `encodeURIComponent`（表单最终双重 URL 编码） |
| 会话检查 | `GET https://i.chaoxing.com/base/getToken?id=277890` | `status=true` 有效；HTML/401/403/失效文案视为无效 |
| 获取课表 | `GET https://kb.chaoxing.com/curriculum/getMyLessons` | 参数 `curTime`、`onlyJwKb=1`、可选 `week`（1-based 教学周）；抓包确认课表路径无 `/pc/` |
| 退出 | 本地清除 Cookie/会话与凭据 | 不依赖远端登出成功；避免把网络失败当成无法退出 |

- 登录加密使用 Chaoxing Web 客户端公开的 AES-CBC 密钥常量（代码内可配置/常量，不记录在本文档），IV 为同一 16 字节；协议密钥属于客户端公开常量，不是用户凭据。
- Cookie 仅由 Native 管理并加密持久化到该来源的 session 命名空间；JS 只接收规范化 DTO。
- 会话失效判定：HTTP 401/403、302/HTML 登录页、返回体含失效文案、或 `getToken` 非成功认证状态；网络异常绝不能误判为失效。

### 2.2 单周课表 → 整学期映射

- `getMyLessons` 返回单周 `data.lessonArray`；`weeks` 字段与请求周一致，不直接代表起止周。
- Native 获取 `curriculum.currentWeek/realCurrentWeek/maxWeek/schoolYear/semester/firstWeekDate/lessonTimeConfigArray` 后：
  - `targetWeek != null`：只取该周；
  - 默认（整学期导入）：按 `1..maxWeek` 逐周获取，按 `courseId + dayOfWeek + beginNumber + length` 归并，再把出现周集合压缩为 `all/odd/even` 的 `startWeek..endWeek` 区间。
- 课程 `externalId` 优先 `courseId`；缺失时使用带版本前缀的稳定指纹并写入 warning。
- 无效条目（缺标题/星期/节次）计数进入 `warnings`，不静默伪装成功；空 `lessonArray` 是合法空课表。
- `semesterHint.name` 由 `schoolYear`/`semester` 拼为 `YYYY-(YYYY+1)-S`；`startDate` 由 `firstWeekDate` 转为上海时区日期；`totalWeeks=maxWeek`。

### 2.3 映射到 `SourceSnapshotDTO`

`SourceSnapshotDTO` 字段：`sourceId, semesterHint{name,startDate,totalWeeks}, capturedAt, week{viewed,current,max}, lessonTimes[], courses[{externalId,title,teacher,location,colorKey,notes,meetings[{dayOfWeek,startPeriod,span,startWeek,endWeek,weekParity}],sourceUpdatedAt}], warnings[{code,count}]`。

### 2.4 图形验证码流程（ProxyPin/SDK 校正）

- `GET https://captcha.chaoxing.com/captcha/get/conf` 取服务器时间 `t`。
- `captchaKey = md5(t + uuid)`；`token = md5(t + captchaId + type + captchaKey) + ":" + (t + 300000)`；`iv` 为随机 32 位 hex。
- `GET /captcha/get/verification/image` 返回 `imageVerificationVo.originImage` 与 `context`（公开挑战信息），Native 只保留图片 token/iv/purpose。
- 用户点击图片后，`GET /captcha/check/verification/result` 以 `textClickArr`、`coordinate=[]`、`runEnv=10`、`t=a` 校验，解析 `extraData.validate`。
- `validate` 用于学习通 `/num/phonecode` 与密码登录 `/fanyalogin`；短信发送验证码在 `booleanCode=true` 时必须先完成该挑战。

## 3. 学校教务（CQUET `jwxtwx`）

### 3.1 端点与流程

| 操作 | 方法/端点 | 说明 |
|---|---|---|
| 登录 | `POST https://jwxtwx.cquet.edu.cn/cqdzgczyxy/login` | Query `userNo/pwd/encode=1/captchaData/codeVal`；无请求体 |
| 节次模式 | `POST /cqdzgczyxy/Get_sjkbms` | 请求头 `token`；返回 `kbjcmsid`、`mrms` |
| 教学周 | `POST /cqdzgczyxy/teachingWeek` | 请求头 `token`；返回 1..max 周 |
| 按周课表 | `POST /cqdzgczyxy/student/curriculum?week=&kbjcmsid=` | 请求头 `token`；`data` 单元素数组 |
| 会话失效 | HTTP 401/403 或响应 `code:"401"` | 清会话后由 JS 认证状态机决定静默重登 |

- 登录密码加密：`AES-128-ECB(JSON.stringify(password))` → Base64 → 再做 Base64；密钥是前端公开协议常量，不在本文档记录。
- 登录成功仅保存 JWT 到 Native session 命名空间；记住密码时把账号/密码写入 `NativeCredentialStore`；不返回密码/Token 给 JS。
- Token 4 小时有效；Native `checkSession` 先校验本地 JWT `exp`，未过期时用轻量 `teachingWeek` 验证服务端状态，网络失败返回 UNKNOWN。
- CQUET 课程映射：
  - `externalId` 优先 `jx0408id`，缺失用 `jx0404id`，再缺失用稳定指纹；
  - `weekDay` 作为星期；`weekNoteDetail` 的编码（文档格式如 `101,102` = 星期 1 的第 1、2 节）解析节次；缺失时回退 `classTime` 编码；
  - 周次优先 `classWeekDetails`，其次 `classWeek` 范围，最后使用当前请求周；压缩为 `all/odd/even` 区间；
  - 标题 `courseName`、教师 `teacherName`、地点 `location`/`classroomName`、教室楼 `buildingName`；缺失必填字段计数 warning；
  - 整学期导入按 `1..maxWeek` 逐周获取并按课程/时段/周次集合去重合并；`targetWeek` 只取一周；
  - 真实抓包确认 `nodesLst` 只含 `nodeName/nodeNumber`，不含节次时间；`lessonTimes` 优先从课程 `startTime`/`endTIme` 与节次位置唯一可推导的时段生成，不能唯一推导时保持为空并记录 `LESSON_TIMES_UNAVAILABLE` warning（不编造时间）。
  - `semesterHint.name` 取 `topInfo.semesterId`；`startDate` 取第 1 周 `date[]` 的周一 `mxrq`；`totalWeeks` 取 `topInfo.maxWeek`/教学周最大值。

### 3.2 未实现/未验证范围

- 企业微信 OAuth SSO（文档 06）不在本阶段实现。
- 修改密码、找回密码、考勤/签到、消息、云盘等非课表接口不接入。
- CQUET `nodesLst` 不提供节次时间；`lessonTimes` 只在课程时间可唯一推导时补充，否则保持学期本地节次时间。
- 图形验证码（学习通点选、教务图片字符）已按抓包协议实现；真实账号环境验证仍待环境变量复验。

## 4. Bridge 契约（`SchoolSourcePlugin`）

方法：`getCapabilities`、`loginWithPassword`、`requestLoginCode`、`loginWithSmsCode`、`requestLoginCaptcha`、`submitLoginCaptcha`、`checkSession`、`silentRelogin`、`fetchCourses`、`hasStoredPassword`、`clearSession`、`logout`。

- 验证码挑战只返回 `challengeId/kind/image/context`；图片 token、`codeVal`、`validate`、`iv` 和挑战状态留在 Native 内存，不持久化、不返回 JS。

- 所有敏感值（密码、验证码、Cookie、Token）只留在 Native；Bridge 只返回状态、脱敏账号提示、快照 DTO 和错误码。
- 错误码使用 JS `ErrorCode`：`NETWORK/TIMEOUT/AUTH_INVALID_CREDENTIALS/AUTH_REQUIRES_VERIFICATION/RATE_LIMITED/LOGIN_HANDSHAKE_FAILED/SESSION_EXPIRED/AUTH_REQUIRED/COURSE_FETCH_FAILED/SERVER/VALIDATION/NOT_SUPPORTED`。
- 静默重登由 JS `AuthCoordinator` 编排：一次 `fetchCourses` 失败为 `SESSION_EXPIRED` 时，最多一次 `silentRelogin` + 一次取课重试；Native `fetchCourses` 不自行循环登录。

## 5. 测试策略

- JVM/Node 契约测试全部使用合成或脱敏数据 + fake `HttpTransport`/fake Bridge，不访问真实服务。
- 真实环境测试通过环境变量注入凭据（示例名称：`FOXCLASS_CHAOXING_TEST_USER`、`FOXCLASS_CHAOXING_TEST_PASSWORD`、`FOXCLASS_CQUET_TEST_USER`、`FOXCLASS_CQUET_TEST_PASSWORD`），默认跳过；不会写入仓库、日志、fixtures 或测试报告。
- 真实验证结果在阶段 7 报告中按“已验证/未验证”标注；未执行真实账号测试时不得宣称真实集成通过。
