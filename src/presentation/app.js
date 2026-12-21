import { toast } from '../platform/fx.js';
import { ErrorCode, FoxError } from '../domain/errors.js';
import { currentWeekInfo, parsePeriodTimes, weekRange } from '../domain/models.js';
import { buildNotificationPlan } from '../domain/notification-plan.js';
import {
  buildSourceFilters,
  computeScheduleView,
  formatDateDot,
  formatMonthDay,
  localDateString,
  sourceLabel,
} from './view-state.js';
import { applyTheme, readThemeMode, saveThemeMode, THEME_MODES } from './theme.js';
import { sourceMetaFromSnapshot, validateSourceSnapshot } from '../app/source-import.js';
import {
  validateCourseForm,
  validateSemesterForm,
  validateSourceLogin,
} from '../app/form-validation.js';
import {
  newSemesterFromSource,
  semesterPatchFromSource,
  sourceSemesterInfo,
} from '../app/semester-meta.js';

const APP_VERSION = '3.0.0';
const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const THEME_LABELS = { auto: '自动', light: '浅色', dark: '深色' };

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[character];
  });
}

function parseInteger(value) {
  if (typeof value === 'number') return value;
  const text = String(value ?? '').trim();
  if (!/^-?\d+$/.test(text)) return NaN;
  return Number(text);
}

function nullableText(value) {
  const text = String(value ?? '').trim();
  return text === '' ? null : text;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatClockTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function addDaysIso(dateText, days) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateText ?? ''));
  if (!match) return dateText;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(
    date.getUTCDate(),
  ).padStart(2, '0')}`;
}

function inputValue(value) {
  return Number.isFinite(value) || typeof value === 'string' ? String(value ?? '') : '';
}

function friendlyError(error) {
  const message = String(error?.message ?? '');
  if (/Monday/.test(message)) return '开学日期必须是周一（第 1 周起点）。';
  if (/totalWeeks/.test(message)) return '总周数必须是大于等于 1 的整数。';
  if (/title must be a non-empty string/.test(message)) return '课程标题不能为空。';
  if (/dayOfWeek/.test(message)) return '星期必须是周一至周日。';
  if (/startPeriod/.test(message)) return '开始节次必须是大于等于 1 的整数。';
  if (/span/.test(message)) return '连续节数必须是大于等于 1 的整数。';
  if (/startWeek|endWeek/.test(message)) return '周次范围不正确，结束周不能早于起始周。';
  if (/weekParity/.test(message)) return '周次模式不正确。';
  if (/Semester not found/.test(message)) return '学期不存在，可能已被删除。';
  if (/Course not found/.test(message)) return '课程不存在，可能已被删除。';
  if (/Manual courses/.test(message)) return '手动课程不支持该操作。';
  if (/do not use source overrides/.test(message)) return '手动课程不使用来源覆盖。';
  if (/DATABASE|SQLITE|STORAGE/i.test(message)) return '本地数据操作失败，请稍后重试。';
  if (message) return message;
  return '操作失败，请稍后重试。';
}

function themeModeLabel(mode) {
  return THEME_LABELS[mode] ?? '自动';
}

function nextThemeMode(mode) {
  const index = THEME_MODES.indexOf(mode);
  return THEME_MODES[(index + 1) % THEME_MODES.length];
}

function meetingSummary(meeting) {
  const endPeriod = meeting.startPeriod + meeting.span - 1;
  const weeks =
    meeting.startWeek === meeting.endWeek
      ? `第 ${meeting.startWeek} 周`
      : `第 ${meeting.startWeek}–${meeting.endWeek} 周`;
  const parity =
    meeting.weekParity === 'odd' ? '单周' : meeting.weekParity === 'even' ? '双周' : '';
  const weekday = WEEKDAY_NAMES[meeting.dayOfWeek] ?? `周${meeting.dayOfWeek}`;
  return `${weekday} 第 ${meeting.startPeriod}–${endPeriod} 节 / ${weeks}${parity ? ` / ${parity}` : ''}`;
}

function sourceCode(sourceId) {
  if (sourceId === 'manual') return 'MAN';
  if (sourceId === 'chaoxing') return 'CX';
  if (sourceId === 'cquet') return 'JW';
  return String(sourceId ?? 'SRC').slice(0, 3).toUpperCase();
}

function renderCoursePlacement(placement, periodCount) {
  const left = (placement.columnIndex / placement.columnCount) * 100;
  const width = (1 / placement.columnCount) * 100;
  const top = (placement.rowIndex / periodCount) * 100;
  const height = (placement.rowSpan / periodCount) * 100;
  const meta = placement.location || placement.teacher || '';
  const endPeriod = placement.startPeriod + placement.rowSpan - 1;
  const narrow = placement.columnCount > 1;
  const label = `${placement.title}，${sourceLabel(placement.sourceId)}，第 ${placement.startPeriod}–${endPeriod} 节${
    placement.location ? `，${placement.location}` : ''
  }`;
  return `<button type="button" class="course-block${narrow ? ' is-narrow' : ''}" data-action="open-course" data-course-id="${esc(
    placement.courseId,
  )}" aria-label="${esc(label)}" style="top: calc(${top}% + 1px); height: calc(${height}% - 2px); left: calc(${left}% + 1px); width: calc(${width}% - 2px);">
    <span class="course-source">${esc(sourceCode(placement.sourceId))}</span>
    <span class="course-title">${esc(placement.title)}</span>
    ${meta ? `<span class="course-meta">${esc(meta)}</span>` : ''}
  </button>`;
}

function courseById(state, courseId) {
  return (
    state.courses.find((course) => course.id === courseId) ??
    state.hiddenCourses.find((course) => course.id === courseId) ??
    null
  );
}

function currentSemester(state) {
  return state.semesters.find((semester) => semester.id === state.currentSemesterId) ?? null;
}

function newMeeting(semester, overrides = {}) {
  return {
    dayOfWeek: 1,
    startPeriod: 1,
    span: 2,
    startWeek: 1,
    endWeek: semester?.totalWeeks ?? 20,
    weekParity: 'all',
    ...overrides,
  };
}

function normalizeMeetingFields(meeting) {
  return {
    dayOfWeek: meeting.dayOfWeek,
    startPeriod: meeting.startPeriod,
    span: meeting.span,
    startWeek: meeting.startWeek,
    endWeek: meeting.endWeek,
    weekParity: meeting.weekParity ?? 'all',
  };
}

function meetingsEqual(a, b) {
  return JSON.stringify(a.map(normalizeMeetingFields)) === JSON.stringify(b.map(normalizeMeetingFields));
}

function localMondayIso(date = new Date()) {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + offset);
  return localDateString(copy);
}

function renderNotice(notice = null) {
  if (!notice?.text) return '';
  return `<p class="ef-notice" data-flag="${esc(notice.flag ?? '注意')}">${esc(notice.text)}</p>`;
}

function renderTopbar({ eyebrow, title, back = false, right = '' }) {
  return `<header class="ef-topbar">
    ${back ? '<button class="ef-back" type="button" aria-label="返回" data-action="back">‹</button>' : ''}
    <h1 class="ef-pair"><span class="ef-eyebrow slash">${esc(eyebrow)}</span><span>${esc(title)}</span></h1>
    ${right}
  </header>`;
}

function renderTabbar(active) {
  const tabs = [
    ['schedule', 'Schedule', '课表'],
    ['semesters', 'Terms', '学期'],
    ['sources', 'Sources', '数据源'],
    ['settings', 'Config', '设置'],
  ];
  return `<nav class="ef-tabbar" aria-label="主导航">
    ${tabs
      .map(
        ([id, en, zh]) =>
          `<a href="#${id}" data-action="tab" data-tab="${id}"${
            active === id ? ' aria-current="page"' : ''
          }><span class="tab-face"><small>${en}</small>${zh}</span></a>`,
      )
      .join('')}
  </nav>`;
}

function renderEmpty(message, actionLabel, action) {
  return `<div class="empty">
    <p>${esc(message)}</p>
    <button class="ef-btn go" type="button" data-action="${esc(action)}">${esc(actionLabel)}</button>
  </div>`;
}

function renderSchedulePage(state) {
  const semester = currentSemester(state);
  const syncText = state.refreshBusy
    ? '同步中'
    : state.lastRefreshError
      ? '重试'
      : '刷新';
  const syncLabel = state.refreshBusy
    ? 'Syncing'
    : state.autoRefreshEnabled
      ? 'Auto Sync'
      : 'Refresh';
  const syncTitle = state.lastRefreshAt
    ? `刷新当前周（上次同步 ${formatClockTime(state.lastRefreshAt)}）`
    : '刷新当前周';
  const right = `<div class="schedule-top-actions">
    <button class="schedule-sync" type="button" data-action="refresh-current" title="${esc(syncTitle)}" aria-label="刷新当前周" ${state.refreshBusy ? 'disabled' : ''}><small>${esc(syncLabel)}</small><b>${esc(syncText)}</b></button>
    <button class="ef-btn small" type="button" data-action="cycle-theme">${esc(
      themeModeLabel(state.themeMode),
    )}</button>
    <button class="ef-btn small" type="button" data-action="tab" data-tab="settings">设置</button>
  </div>`;
  const header = renderTopbar({
    eyebrow: 'Schedule',
    title: '课表',
    right,
  });

  if (!semester) {
    return `<section class="screen schedule-screen" aria-label="课表">
      ${header}
      <div class="content schedule-content">
        ${renderNotice(state.notice)}
        ${renderEmpty('还没有学期。可以到“数据源”登录并导入课表，来源返回的学期信息会自动填入；也可以手动新建学期。', '新建学期', 'new-semester')}
      </div>
    </section>`;
  }

  const view = computeScheduleView({
    semester,
    courses: state.courses,
    selectedWeek: state.selectedWeek,
    today: state.today,
    sourceFilter: state.sourceFilter,
  });
  const filters = buildSourceFilters(state.courses);
  const weekStatus = view.weekInfo.status;
  const weekStateLabel =
    weekStatus === 'before'
      ? '未开学'
      : weekStatus === 'after'
        ? '学期已结束'
        : view.isCurrentWeek
          ? '当前周'
          : '非本周';
  const rangeLabel = `${formatDateDot(view.weekDates[0].date)} – ${formatMonthDay(view.weekDates[6].date)}`;
  const sourceChips = filters
    .map(
      (filter) =>
        `<button class="ef-chip" type="button" data-action="filter-source" data-source="${esc(
          filter.id,
        )}" aria-pressed="${filter.id === state.sourceFilter}">${esc(filter.label)} <span class="n">${
          filter.count
        }</span></button>`,
    )
    .join('');

  const dayHeaders = view.weekDates
    .map(
      (day, index) => `<div class="day-head-cell${index === view.todayIndex ? ' is-today' : ''}${
        index === 0 ? ' is-first-col' : ''
      }" style="grid-column:${index + 2};grid-row:1">
        <button type="button" class="day-head-button${index === view.todayIndex ? ' is-today' : ''}" data-action="open-day" data-day-index="${index}" aria-label="查看 ${esc(
          `${formatDateDot(day.date)} ${day.weekday}`,
        )} 的课程"${index === view.todayIndex ? ' aria-current="date"' : ''}>
          <span class="weekday">${esc(day.weekday)}</span>
          <span class="day-num">${esc(day.day)}</span>
        </button>
      </div>`,
    )
    .join('');

  const timeCells = Array.from({ length: view.periodCount }, (_, index) => {
    const time = view.periodTimes[index];
    const lastRow = index === view.periodCount - 1;
    return `<div class="time-cell${lastRow ? ' is-last-row' : ''}" style="grid-column:1;grid-row:${
      index + 2
    }">
      <span class="time-index">${pad2(index + 1)}</span>
      ${time ? `<span class="time-start">${esc(time.start)}</span>` : ''}
    </div>`;
  }).join('');

  const backgroundCells = Array.from({ length: view.periodCount }, (_, rowIndex) =>
    Array.from({ length: 7 }, (_, dayIndex) => {
      const lastRow = rowIndex === view.periodCount - 1;
      return `<div class="grid-cell${dayIndex === 0 ? ' is-first-col' : ''}${
        lastRow ? ' is-last-row' : ''
      }" style="grid-column:${dayIndex + 2};grid-row:${rowIndex + 2}" aria-hidden="true"></div>`;
    }).join(''),
  ).join('');

  const dayOverlays = Array.from({ length: 7 }, (_, dayIndex) => {
    const blocks = view.byDay[dayIndex]
      .map((placement) => renderCoursePlacement(placement, view.periodCount))
      .join('');
    return `<div class="day-overlay" style="grid-column:${dayIndex + 2};grid-row:2 / span ${
      view.periodCount
    }">${blocks}</div>`;
  }).join('');

  const noCoursesNotice =
    state.courses.length === 0
      ? `<div class="empty compact-empty"><p>当前学期还没有课程。可以点击“新建课程”手动添加，或到“数据源”页导入课表。</p></div>`
      : view.filteredCourses.length === 0
        ? `<p class="ef-notice" data-flag="说明">当前筛选下来源没有课程。</p>`
        : '';

  return `<section class="screen schedule-screen" aria-label="课表">
    ${header}
    <div class="content schedule-content">
      ${renderNotice(state.notice)}
      <section class="schedule-term-band" aria-label="学期信息">
        <div class="schedule-term-main">
          <div class="schedule-term-line">
            <span class="ef-eyebrow slash">Term</span>
            <h2 class="schedule-term-name">${esc(semester.name)}</h2>
          </div>
          <div class="ef-facts schedule-facts">
            <span class="ef-field">当前第 ${pad2(view.currentWeek)} 周 / 共 ${pad2(semester.totalWeeks)} 周</span>
            <span class="ef-field">${esc(rangeLabel)}</span>
            ${state.lastRefreshAt ? `<span class="ef-field">最后同步 ${esc(formatClockTime(state.lastRefreshAt))}</span>` : ''}
            ${state.pendingFullImport > 0 ? `<span class="ef-field">待完整导入 ${state.pendingFullImport} 项</span>` : ''}
          </div>
        </div>
        <button class="ef-btn go small schedule-new-course" type="button" data-action="new-course">新建课程</button>
      </section>
      <section class="schedule-week-band" aria-label="周次导航">
        <div class="week-side is-left">
          <button class="ef-btn small week-nav-btn" type="button" data-action="prev-week" ${view.canPrev ? '' : 'disabled'}>上周</button>
        </div>
        <div class="week-core">
          <span class="ef-eyebrow slash">Week</span>
          <div class="week-number"><b>${pad2(view.week)}</b><span>/ ${pad2(semester.totalWeeks)}</span></div>
          <span class="week-state">${esc(weekStateLabel)}</span>
        </div>
        <div class="week-side is-right">
          ${
            view.week !== view.currentWeek
              ? `<button class="ef-btn small week-nav-btn" type="button" data-action="current-week">本周</button>`
              : ''
          }
          <button class="ef-btn small week-nav-btn" type="button" data-action="next-week" ${view.canNext ? '' : 'disabled'}>下周</button>
        </div>
      </section>
      <section class="schedule-source-band" aria-label="来源筛选">
        <span class="ef-eyebrow slash source-band-label">Source</span>
        <div class="source-chips" role="group" aria-label="来源筛选">${sourceChips}</div>
      </section>
      ${noCoursesNotice}
      <div class="schedule-grid" style="--periods:${view.periodCount}" role="grid" aria-label="${esc(
        `${semester.name} 第 ${view.week} 周课表`,
      )}">
        <div class="grid-corner" role="columnheader" aria-label="节次"><span>节</span></div>
        ${dayHeaders}
        ${timeCells}
        ${backgroundCells}
        ${dayOverlays}
      </div>
    </div>
  </section>`;
}

function renderSemestersPage(state) {
  const header = renderTopbar({
    eyebrow: 'Terms',
    title: '学期',
    right: '<button class="ef-btn small go" type="button" data-action="new-semester">新建</button>',
  });
  const rows = state.semesters
    .map((semester) => {
      const current = semester.id === state.currentSemesterId;
      return `<li><a class="ef-record" href="#semester" data-action="edit-semester" data-semester-id="${esc(
        semester.id,
      )}">
        <span class="ef-tag${current ? ' is-current' : ''}">${current ? '当前' : '学期'}</span>
        <time class="ef-field">${esc(formatDateDot(semester.startDate))}</time>
        <span class="name ef-read">${esc(semester.name)}</span>
        <span class="ef-field">${semester.totalWeeks} 周</span>
      </a></li>`;
    })
    .join('');
  return `<section class="screen" aria-label="学期">
    ${header}
    <div class="content">
      ${renderNotice(state.notice)}
      ${
        state.semesters.length === 0
          ? renderEmpty('还没有学期。先创建一个学期，填写第 1 周周一和总周数。', '新建学期', 'new-semester')
          : `<p class="ef-eyebrow slash">All terms / ${state.semesters.length}</p>
             <ol class="ef-records">${rows}</ol>`
      }
    </div>
  </section>`;
}

function sourceUiStatus(state, source) {
  const status = state.sourceStatus?.[source.id] ?? {};
  const busy = state.sourceBusy?.[source.id];
  const feedback = state.sourceFeedback?.[source.id];
  if (state.importBusy === source.id || busy === 'import') {
    return { key: 'SYNCING', label: '正在同步', tone: 'syncing' };
  }
  if (busy === 'login' || busy === 'code' || status.loading) {
    return { key: 'AUTHENTICATING', label: busy === 'code' ? '发送验证码' : '正在认证', tone: 'authenticating' };
  }
  if (feedback?.kind === 'error' || status.error) {
    return { key: 'ERROR', label: '操作失败', tone: 'error' };
  }
  if (feedback?.kind === 'success') {
    return { key: 'SUCCESS', label: '操作成功', tone: 'success' };
  }
  if (status.authState === 'AUTHENTICATED') {
    return { key: 'CONNECTED', label: '已连接', tone: 'connected' };
  }
  if (['CACHED_ONLY', 'EXPIRED'].includes(status.authState)) {
    return { key: 'AUTH_EXPIRED', label: '需要重新登录', tone: 'expired' };
  }
  return { key: 'DISCONNECTED', label: '未连接', tone: 'disconnected' };
}

function formatFieldLabel(fieldKey) {
  const labels = {
    title: '课程标题',
    teacher: '教师',
    location: '地点',
    colorKey: '颜色',
    notes: '备注',
    meetings: '上课安排',
  };
  return labels[fieldKey] ?? fieldKey ?? '字段';
}

function formatMeetingList(meetings) {
  if (!Array.isArray(meetings) || meetings.length === 0) return '无安排';
  return meetings.map(meetingSummary).join(' / ');
}

function formatConflictValue(value) {
  if (value === null || value === undefined || value === '') return '（空）';
  if (Array.isArray(value)) {
    if (value.length > 0 && value.every((item) => item && typeof item === 'object' && 'startPeriod' in item)) {
      return formatMeetingList(value);
    }
    return JSON.stringify(value);
  }
  if (typeof value === 'object') {
    if (Array.isArray(value.overriddenFields)) {
      return `本地已修改字段：${value.overriddenFields.map(formatFieldLabel).join('、')}`;
    }
    if (Array.isArray(value.meetings)) return formatMeetingList(value.meetings);
    return JSON.stringify(value);
  }
  return String(value);
}

function formatUpdateSummary(fieldChanges) {
  if (!fieldChanges || typeof fieldChanges !== 'object') return '无字段变化';
  return Object.entries(fieldChanges)
    .map(([fieldKey, value]) => `${formatFieldLabel(fieldKey)}：${formatConflictValue(value)}`)
    .join('；');
}

function renderSourceLoginForm(state, source) {
  const cooldownUntil = state.sourceLoginCooldownUntil ?? 0;
  const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
  const smsButton = remaining > 0 ? `重新发送 ${remaining}s` : '发送验证码';
  const username = state.sourceLogin?.username ?? '';
  const methods = [];
  if (source.supportsPasswordLogin) methods.push(['password', '密码登录']);
  if (source.supportsSmsCodeLogin) methods.push(['sms', '短信验证码']);
  const requestedMethod = state.sourceLogin?.method;
  const activeMethod = methods.some(([method]) => method === requestedMethod)
    ? requestedMethod
    : methods[0]?.[0] ?? 'password';
  const methodTabs = methods.length > 1
    ? `<div class="fc-method-tabs" role="tablist" aria-label="登录方式">
        ${methods
          .map(
            ([method, label]) =>
              `<button class="ef-chip" type="button" role="tab" data-action="source-login-method" data-source-id="${esc(
                source.id,
              )}" data-method="${method}" aria-pressed="${activeMethod === method}">${label}</button>`,
          )
          .join('')}
      </div>`
    : '';
  const passwordPanel = source.supportsPasswordLogin
    ? `<div class="source-login-panel" data-login-panel="password" ${activeMethod === 'password' ? '' : 'hidden'}>
        <label class="field"><span>密码</span><input type="password" name="password" autocomplete="current-password" /></label>
        <label class="ef-setting"><span><b>记住密码</b></span><input class="ef-switch" type="checkbox" name="remember" checked /></label>
        <p class="ef-actions"><button class="ef-btn small go" type="button" data-action="source-login-password" data-source-id="${esc(source.id)}">确认登录</button></p>
      </div>`
    : '';
  const smsPanel = source.supportsSmsCodeLogin
    ? `<div class="source-login-panel" data-login-panel="sms" ${activeMethod === 'sms' ? '' : 'hidden'}>
        <div class="field"><span>短信验证码</span><div class="code-row"><input name="code" inputmode="numeric" autocomplete="one-time-code" aria-label="短信验证码" /><button class="ef-btn small" type="button" data-action="request-source-code" data-source-id="${esc(source.id)}" ${remaining > 0 ? 'disabled' : ''}>${esc(smsButton)}</button></div></div>
        <p class="ef-actions"><button class="ef-btn small go" type="button" data-action="source-login-sms" data-source-id="${esc(source.id)}">验证码登录</button></p>
      </div>`
    : '';
  return `<form class="ef-form source-login" data-source-login-form data-source-id="${esc(source.id)}" novalidate>
    <div class="source-login-head">
      <p class="ef-eyebrow slash">Login / 登录</p>
      <button class="fc-text-btn" type="button" data-action="close-source-login">关闭</button>
    </div>
    ${methodTabs}
    <label class="field"><span>${esc(source.loginIdHint || '账号')}</span><input name="username" value="${esc(username)}" autocomplete="username" /></label>
    ${passwordPanel}
    ${smsPanel}
  </form>`;
}

function renderSourceCard(state, source) {
  const status = state.sourceStatus?.[source.id] ?? {};
  const ui = sourceUiStatus(state, source);
  const authenticated = status.authState === 'AUTHENTICATED';
  const canImport = authenticated || status.hasPassword === true;
  const canLogout = authenticated || status.hasPassword === true || Boolean(status.loginMethod);
  const busy = state.importBusy === source.id;
  const loginOpen = state.sourceLogin?.sourceId === source.id;
  const feedback = state.sourceFeedback?.[source.id];
  const feedbackMessage = feedback?.message || status.error || '';
  const facts = [
    status.usernameMasked ? `账号 ${status.usernameMasked}` : null,
    status.hasPassword ? '已记住密码' : null,
  ].filter(Boolean);
  const importButton = canImport
    ? `<button class="ef-btn small${authenticated ? ' go' : ''}" type="button" data-action="fetch-source-preview" data-source-id="${esc(source.id)}" ${busy ? 'disabled' : ''}>${busy ? '获取中…' : '导入到当前学期'}</button>`
    : '';
  const loginButton = loginOpen
    ? ''
    : `<button class="ef-btn small${authenticated ? '' : ' go'}" type="button" data-action="open-source-login" data-source-id="${esc(source.id)}">${authenticated ? '重新登录' : '登录'}</button>`;
  const logoutButton = canLogout
    ? `<button class="ef-btn small" type="button" data-action="request-logout-source" data-source-id="${esc(source.id)}">退出登录</button>`
    : '';
  const actions = authenticated
    ? `${importButton}${loginButton}${logoutButton}`
    : `${loginButton}${importButton}${logoutButton}`;
  return `<section class="fc-source-card" data-source-id="${esc(source.id)}" aria-label="${esc(source.displayName)}">
    <div class="fc-source-head">
      <p class="ef-eyebrow slash">${esc(String(source.id).toUpperCase())}</p>
      <span class="fc-badge is-${ui.tone}" data-source-status>${esc(ui.label)}</span>
    </div>
    <div class="fc-source-body">
      <h2>${esc(source.displayName)}</h2>
    </div>
    ${facts.length ? `<div class="fc-source-meta">${facts.map((item) => `<span class="ef-field">${esc(item)}</span>`).join('')}</div>` : ''}
    <p class="fc-source-feedback ef-notice" data-source-feedback data-flag="${feedback?.kind === 'error' || status.error ? '注意' : '说明'}" ${feedbackMessage ? '' : 'hidden'}>${esc(feedbackMessage)}</p>
    <div class="fc-source-actions">${actions}</div>
    ${loginOpen ? renderSourceLoginForm(state, source) : ''}
  </section>`;
}

function renderSourcesPage(state) {
  const header = renderTopbar({ eyebrow: 'Sources', title: '数据源' });
  const cards = (state.sources ?? []).map((source) => renderSourceCard(state, source)).join('');
  return `<section class="screen" aria-label="数据源">
    ${header}
    <div class="content fc-sources-page">
      ${renderNotice(state.notice)}
      ${
        state.sources?.length
          ? cards
          : `<div class="empty compact-empty"><p>${esc(state.sourceError || '正在读取数据源能力…')}</p></div>`
      }
    </div>
  </section>`;
}

function renderImportPreviewContent(state) {
  const preview = state.importPreview;
  if (!preview) {
    return `<div class="import-preview-body"><p class="ef-field">没有待处理的导入预览。</p></div>`;
  }
  const plan = preview.plan;
  const summary = plan.summary ?? {};
  const conflicts = plan.conflicts ?? [];
  const resolutions = state.importResolutions ?? {};
  const unresolved = conflicts.filter((conflict) => !resolutions[conflict.conflictId]).length;
  const semester = state.semesters.find((item) => item.id === preview.batch.semesterId) ?? currentSemester(state);
  const meta = preview.meta ?? {};
  const warnings = Array.isArray(meta.warnings) ? meta.warnings : [];
  const sourceFacts = [
    ...new Set(
      [
        sourceLabel(preview.sourceId),
        semester?.name ?? meta.semesterHint?.name ?? null,
        meta.week?.current ? `第 ${meta.week.current} 周 / ${meta.week.max ?? '?'} 周` : null,
        meta.week?.viewed ? `查看第 ${meta.week.viewed} 周` : null,
      ].filter(Boolean),
    ),
  ];

  const conflictCards = conflicts
    .map((conflict, index) => {
      const course = state.courses.find((item) => item.id === conflict.courseId);
      const title = course?.title ?? conflict.externalId ?? `冲突 ${index + 1}`;
      const isRemoved = conflict.type === 'source_removed_local_modified';
      const selected = resolutions[conflict.conflictId];
      const options = isRemoved
        ? [
            ['keep_local', '保留本地'],
            ['remove_course', '删除课程'],
          ]
        : [
            ['keep_local', '保留本地'],
            ['accept_source', '采用来源'],
          ];
      return `<div class="import-conflict">
        <div class="import-item-head"><span class="ef-tag">${String(index + 1).padStart(2, '0')}</span><span class="ef-field">${isRemoved ? '来源已删除' : '字段冲突'}</span><b>${esc(title)}</b></div>
        <p class="ef-field">${isRemoved ? '来源已移除该课程，但本地仍有修改；必须选择处理方式。' : `字段：${esc(formatFieldLabel(conflict.fieldKey))}`}</p>
        <div class="conflict-values">
          <p><span class="ef-eyebrow slash">Local</span>${esc(formatConflictValue(conflict.localValue))}</p>
          <p><span class="ef-eyebrow slash">Source</span>${esc(isRemoved ? '已移除' : formatConflictValue(conflict.incomingValue))}</p>
        </div>
        <p class="conflict-choices">${options
          .map(
            ([value, label]) =>
              `<button class="ef-chip" type="button" data-action="resolve-conflict" data-conflict-id="${esc(conflict.conflictId)}" data-resolution="${value}" aria-pressed="${selected === value}">${esc(label)}</button>`,
          )
          .join('')}</p>
      </div>`;
    })
    .join('');

  const listSection = (title, items, renderItem) =>
    items.length > 0
      ? `<p class="ef-eyebrow slash">${esc(title)} / ${items.length}</p><ol class="import-list">${items.map((item) => `<li>${renderItem(item)}</li>`).join('')}</ol>`
      : '';

  const adds = plan.adds ?? [];
  const updates = plan.updates ?? [];
  const removals = plan.removals ?? [];
  const hidden = plan.skippedHidden ?? [];
  const cleared = plan.clearedOverrides ?? [];

  return `<div class="import-preview-body">
      <div class="ef-facts import-source-facts">${sourceFacts.map((fact) => `<span class="ef-field">${esc(fact)}</span>`).join('')}</div>
      <div class="ef-facts import-summary">
        <span class="ef-field">新增 ${summary.adds ?? adds.length}</span>
        <span class="ef-field">更新 ${summary.updates ?? updates.length}</span>
        <span class="ef-field">无变化 ${summary.noops ?? (plan.noops?.length ?? 0)}</span>
        <span class="ef-field">冲突 ${conflicts.length}</span>
        <span class="ef-field">删除候选 ${summary.removals ?? removals.length}</span>
        <span class="ef-field">已隐藏 ${summary.skippedHidden ?? hidden.length}</span>
        <span class="ef-field">清除覆盖 ${summary.clearedOverrides ?? cleared.length}</span>
      </div>
      ${warnings.length ? `<p class="ef-notice" data-flag="来源提示">${esc(warnings.map((warning) => `${warning.code}${warning.count ? ` ×${warning.count}` : ''}${warning.message ? `：${warning.message}` : ''}`).join('；'))}</p>` : ''}
      ${
        conflicts.length
          ? `<p class="ef-eyebrow slash">Conflicts / 冲突处理</p>
             <p class="import-batch-actions">
               <button class="ef-btn small" type="button" data-action="resolve-all" data-mode="keep_local">全部保留本地</button>
               <button class="ef-btn small" type="button" data-action="resolve-all" data-mode="accept_source">全部采用来源</button>
               <button class="ef-btn small" type="button" data-action="reset-resolutions">清空选择</button>
             </p>
             ${conflictCards}
             ${unresolved > 0 ? `<p class="ef-notice" data-flag="待处理">还有 ${unresolved} 个冲突未解决；解决后才能应用导入。</p>` : '<p class="ef-field">所有冲突已解决，可以应用导入。</p>'}`
          : '<p class="ef-field">没有冲突，可以直接应用导入。</p>'
      }
      ${listSection('Add / 新增', adds, (add) => {
        const fields = add.fields ?? add.sourceSnapshot ?? {};
        return `<div class="import-item"><span class="ef-tag">ADD</span><b>${esc(fields.title ?? add.externalId)}</b><span class="ef-field">${esc(fields.location ?? '未填写地点')}</span><span class="ef-field">${esc(formatMeetingList(fields.meetings))}</span></div>`;
      })}
      ${listSection('Update / 更新', updates, (update) => {
        const course = state.courses.find((item) => item.id === update.courseId);
        return `<div class="import-item"><span class="ef-tag">UPD</span><b>${esc(course?.title ?? update.externalId)}</b><span class="ef-field">${esc(formatUpdateSummary(update.fieldChanges))}</span></div>`;
      })}
      ${listSection('Remove / 删除候选', removals, (removal) => {
        const course = state.courses.find((item) => item.id === removal.courseId);
        return `<div class="import-item"><span class="ef-tag">DEL</span><b>${esc(course?.title ?? removal.externalId)}</b><span class="ef-field">来源已移除；应用后删除该导入课程</span></div>`;
      })}
      ${listSection('Hidden / 已隐藏', hidden, (item) => {
        const course = state.courses.find((entry) => entry.id === item.courseId);
        return `<div class="import-item"><span class="ef-tag">HID</span><b>${esc(course?.title ?? item.externalId)}</b><span class="ef-field">保持隐藏，不会自动恢复</span></div>`;
      })}
      ${listSection('Cleared / 清除覆盖', cleared, (item) => {
        const course = state.courses.find((entry) => entry.id === item.courseId);
        return `<div class="import-item"><span class="ef-tag">CLR</span><b>${esc(course?.title ?? '课程')}</b><span class="ef-field">${esc(formatFieldLabel(item.fieldKey))} 已与来源一致</span></div>`;
      })}
      <p class="ef-actions import-apply-actions">
        <button class="ef-btn" type="button" data-action="cancel-import">取消导入</button>
        <button class="ef-btn go" type="button" data-action="apply-import" ${unresolved > 0 ? 'disabled' : ''}>应用导入</button>
      </p>
    </div>`;
}

function renderImportPreviewDialog(state) {
  if (!state.importPreview) return '';
  return `<dialog class="ef-dialog import-dialog" id="app-dialog" aria-labelledby="dialog-title">
    <div class="ef-panel cut-br import-panel">
      <div class="import-modal-head">
        <div class="ef-pair"><span class="ef-eyebrow slash">Import / Preview</span><h2 id="dialog-title">导入预览</h2></div>
        <button class="ef-btn small" type="button" data-action="cancel-import">关闭</button>
      </div>
      ${renderImportPreviewContent(state)}
    </div>
  </dialog>`;
}

function formatDateTimeShort(value) {
  if (value === null || value === undefined) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(
    date.getMinutes(),
  )}`;
}

function renderSectionLabel(text) {
  return `<p class="fc-section-label ef-eyebrow slash">${esc(text)}</p>`;
}

function renderStatusBadge(label, tone = 'neutral', attrs = '') {
  return `<span class="fc-badge is-${esc(tone)}" ${attrs}>${esc(label)}</span>`;
}

function renderMetric(value, label, { wide = false } = {}) {
  return `<div class="fc-metric${wide ? ' is-wide' : ''}"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;
}

function renderStatusRow(label, value, tone, actionLabel, action) {
  return `<div class="fc-status-row">
    <div class="fc-status-row-main"><b>${esc(label)}</b>${renderStatusBadge(value, tone)}</div>
    ${
      action
        ? `<button class="ef-btn small" type="button" data-action="${esc(action)}">${esc(actionLabel)}</button>`
        : ''
    }
  </div>`;
}

function renderSettingsPage(state) {
  const header = renderTopbar({ eyebrow: 'Config', title: '设置' });
  const semester = currentSemester(state);
  const hidden = state.hiddenCourses;
  const hiddenRows = hidden
    .map(
      (course) => `<li><div class="ef-record">
        <span class="ef-tag">隐藏</span>
        <span class="name ef-read">${esc(course.title)}</span>
        <button class="ef-btn small" type="button" data-action="restore-course" data-course-id="${esc(
          course.id,
        )}">恢复</button>
      </div></li>`,
    )
    .join('');
  const themeOptions = THEME_MODES.map(
    (mode) => `<label><input type="radio" name="themeMode" value="${mode}" ${
      state.themeMode === mode ? 'checked' : ''
    } /><span>${esc(themeModeLabel(mode))}</span></label>`,
  ).join('');
  const keep = state.keepAliveStatus;
  const overlayGranted = keep?.overlayGranted === true;
  const batteryIgnored = keep?.batteryOptimizationIgnored === true;
  const permissionKnown = state.notificationPermission !== null;
  const notificationTone = state.notificationsEnabled
    ? state.notificationPermission === true
      ? 'connected'
      : 'expired'
    : 'disconnected';
  const notificationLabel = state.notificationsEnabled
    ? state.notificationPermission === true
      ? '已开启'
      : state.notificationPermission === false
        ? '未开启'
        : '检查中'
    : '已关闭';
  const plan = state.notificationPlanStatus;
  let planText = '通知计划尚未同步。';
  let planTone = 'neutral';
  if (!state.notificationsEnabled) {
    planText = '课程通知已关闭，不会生成提醒。';
  } else if (!permissionKnown || state.notificationPermission === false) {
    planText = '需要系统通知权限后才能显示课程提醒。';
    planTone = 'expired';
  } else if (!plan?.planLoaded) {
    planText = '尚未生成通知计划；请完善当前学期节次时间与课程。';
  } else if (plan.itemCount === 0) {
    planText = '通知计划为空：请检查节次时间与课程安排。';
    planTone = 'expired';
  } else if (plan.kind === 'CURRENT') {
    planText = `正在提醒当前课程 · 计划 ${plan.itemCount} 条 · 下一次更新 ${formatDateTimeShort(plan.nextChangeAt)}`;
    planTone = 'success';
  } else if (plan.kind === 'UPCOMING') {
    planText = `下一次提醒 ${formatDateTimeShort(plan.nextChangeAt)} · 计划 ${plan.itemCount} 条`;
    planTone = 'connected';
  } else {
    planText = `今日暂无待提醒课程 · 下一检查 ${formatDateTimeShort(plan.nextChangeAt)} · 计划 ${plan.itemCount} 条`;
  }
  const syncTone = state.refreshBusy ? 'syncing' : state.lastRefreshError ? 'error' : 'connected';
  const syncLabel = state.refreshBusy ? '同步中' : state.lastRefreshError ? '同步失败' : '自动刷新';
  const missingPermissions = [];
  if (state.keepAliveEnabled && !overlayGranted) missingPermissions.push('悬浮窗权限');
  if (state.keepAliveEnabled && !batteryIgnored) missingPermissions.push('电池优化未忽略');
  return `<section class="screen" aria-label="设置">
    ${header}
    <div class="content ef-form fc-settings">
      ${renderNotice(state.notice)}
      ${renderSectionLabel('Appearance / 外观')}
      <div class="fc-panel">
        <div class="field">
          <span>主题模式</span>
          <div class="ef-seg" role="radiogroup" aria-label="主题模式">${themeOptions}</div>
        </div>
      </div>
      ${renderSectionLabel('Sync / 同步')}
      <div class="fc-panel">
        <label class="ef-setting"><span><b>自动刷新当前周</b></span><input class="ef-switch" type="checkbox" name="autoRefreshEnabled" data-setting="auto-refresh" ${state.autoRefreshEnabled ? 'checked' : ''} /></label>
        <div class="fc-inline-status">
          ${renderStatusBadge(syncLabel, syncTone)}
          <span class="ef-field">${esc(
            state.lastRefreshError
              ? state.lastRefreshError
              : state.lastRefreshAt
                ? `最近同步 ${formatClockTime(state.lastRefreshAt)}`
                : '尚未执行自动刷新',
          )}</span>
        </div>
        ${state.pendingFullImport > 0 ? `<p class="ef-notice" data-flag="待处理">当前周刷新发现 ${state.pendingFullImport} 项变化需要到数据源页完整导入。</p>` : ''}
        <p class="ef-actions"><button class="ef-btn small" type="button" data-action="refresh-current" ${state.refreshBusy ? 'disabled' : ''}>${state.refreshBusy ? '同步中…' : '立即刷新当前周'}</button></p>
      </div>
      ${renderSectionLabel('Notifications / 通知')}
      <div class="fc-panel">
        <label class="ef-setting"><span><b>课程通知</b></span><input class="ef-switch" type="checkbox" name="notificationsEnabled" data-setting="notifications" ${state.notificationsEnabled ? 'checked' : ''} /></label>
        <div class="fc-status-row">
          <div class="fc-status-row-main"><b>系统通知权限</b>${renderStatusBadge(notificationLabel, notificationTone)}</div>
          <div class="fc-row-actions">
            <button class="ef-btn small" type="button" data-action="request-notification-permission">请求通知权限</button>
            <button class="ef-btn small" type="button" data-action="open-notification-settings">系统通知设置</button>
          </div>
        </div>
        <div class="fc-inline-status">
          ${renderStatusBadge('通知计划', planTone)}
          <span class="ef-field">${esc(planText)}</span>
        </div>
        ${state.notificationError ? `<p class="ef-notice" data-flag="注意">${esc(state.notificationError)}</p>` : ''}
      </div>
      ${renderSectionLabel('Background / 后台')}
      <div class="fc-panel">
        <label class="ef-setting"><span><b>后台保活</b></span><input class="ef-switch" type="checkbox" name="keepAliveEnabled" data-setting="keep-alive" ${state.keepAliveEnabled ? 'checked' : ''} /></label>
        ${renderStatusRow(
          '悬浮窗权限',
          overlayGranted ? '已授权' : keep ? '未授权' : '检查中',
          overlayGranted ? 'connected' : 'expired',
          '授权悬浮窗',
          'request-overlay-permission',
        )}
        ${renderStatusRow(
          '电池优化',
          batteryIgnored ? '已忽略' : keep ? '未忽略' : '检查中',
          batteryIgnored ? 'connected' : 'neutral',
          '电池优化设置',
          'request-battery-exemption',
        )}
        ${renderStatusRow(
          '自启动',
          '由系统设置控制',
          'neutral',
          '自启动设置',
          'open-autostart-settings',
        )}
        ${missingPermissions.length ? `<p class="ef-notice" data-flag="待处理">后台保活仍缺少：${missingPermissions.join('、')}。</p>` : ''}
      </div>
      ${renderSectionLabel('Export / 导出')}
      <div class="fc-panel">
        <p class="ef-actions">
          <button class="ef-btn small go" type="button" data-action="export-courses">导出课程数据</button>
          <button class="ef-btn small" type="button" data-action="export-diagnostics">导出诊断信息</button>
        </p>
      </div>
      ${renderSectionLabel('Data / 数据')}
      <div class="fc-dashboard" aria-label="数据统计">
        ${renderMetric(state.semesters.length, '学期数量')}
        ${renderMetric(state.courses.length, '可见课程')}
        ${renderMetric(hidden.length, '隐藏课程')}
        ${renderMetric(semester?.name ?? '未设置', '当前学期', { wide: true })}
      </div>
      ${hidden.length ? `<ol class="ef-records fc-hidden-list">${hiddenRows}</ol>` : ''}
      ${renderSectionLabel('About / 关于')}
      <div class="fc-panel fc-kv-list">
        <div><span>应用名称</span><b>FoxClass</b></div>
        <div><span>应用版本</span><b>${esc(APP_VERSION)}</b></div>
        <div><span>Application ID</span><b>com.foxclass.app</b></div>
        <div><span>SQLite Schema</span><b>v1</b></div>
      </div>
      <div class="fc-panel">
        <p class="ef-actions">
          <button class="ef-btn small" type="button" data-action="open-feedback">应用反馈</button>
          <button class="ef-btn small" type="button" data-action="open-author">联系作者</button>
        </p>
      </div>
    </div>
  </section>`;
}

function renderCourseEditorPage(state) {
  const editor = state.editor;
  if (!editor) return '';
  const semester = currentSemester(state);
  const periodCount = Math.max(10, parsePeriodTimes(semester?.periodTimes ?? []).length);
  const title = editor.mode === 'create' ? '新建课程' : '编辑课程';
  const header = renderTopbar({ eyebrow: 'Course / Editor', title, back: true });
  const meetings = editor.meetings
    .map((meeting, index) => {
      const dayOptions = Array.from({ length: 7 }, (_, day) => {
        const value = day + 1;
        return `<option value="${value}" ${Number(meeting.dayOfWeek) === value ? 'selected' : ''}>${WEEKDAY_NAMES[value]}</option>`;
      }).join('');
      const parityOptions = [
        ['all', '每周'],
        ['odd', '单周'],
        ['even', '双周'],
      ]
        .map(
          ([value, label]) =>
            `<option value="${value}" ${(meeting.weekParity ?? 'all') === value ? 'selected' : ''}>${label}</option>`,
        )
        .join('');
      return `<div class="meeting-block">
        <div class="meeting-head">
          <span class="ef-field">No.${pad2(index + 1)} 上课安排</span>
          ${
            editor.meetings.length > 1
              ? `<button class="ef-btn small" type="button" data-action="remove-meeting" data-index="${index}">移除</button>`
              : ''
          }
        </div>
        <div class="meeting-grid">
          <label class="field"><span>星期</span><select name="m.${index}.dayOfWeek">${dayOptions}</select></label>
          <label class="field"><span>开始节次</span><input type="number" min="1" max="${periodCount}" name="m.${index}.startPeriod" value="${esc(inputValue(meeting.startPeriod))}" inputmode="numeric" /></label>
          <label class="field"><span>连续节数</span><input type="number" min="1" name="m.${index}.span" value="${esc(inputValue(meeting.span))}" inputmode="numeric" /></label>
          <label class="field"><span>起始周</span><input type="number" min="1" max="${semester?.totalWeeks ?? 20}" name="m.${index}.startWeek" value="${esc(inputValue(meeting.startWeek))}" inputmode="numeric" /></label>
          <label class="field"><span>结束周</span><input type="number" min="1" max="${semester?.totalWeeks ?? 20}" name="m.${index}.endWeek" value="${esc(inputValue(meeting.endWeek))}" inputmode="numeric" /></label>
          <label class="field"><span>周次模式</span><select name="m.${index}.weekParity">${parityOptions}</select></label>
        </div>
      </div>`;
    })
    .join('');
  const imported = editor.origin === 'imported';
  return `<section class="screen" aria-label="${esc(title)}">
    ${header}
    <form class="content ef-form" id="course-form" data-form="course-form" novalidate>
      ${renderNotice(state.notice)}
      <label class="field"><span>课程标题</span><input name="title" value="${esc(editor.title ?? '')}" placeholder="必填" autocomplete="off" /></label>
      <label class="field"><span>教师</span><input name="teacher" value="${esc(editor.teacher ?? '')}" placeholder="可留空" autocomplete="off" /></label>
      <label class="field"><span>地点</span><input name="location" value="${esc(editor.location ?? '')}" placeholder="可留空" autocomplete="off" /></label>
      <label class="field"><span>备注</span><textarea name="notes" rows="2" placeholder="可留空">${esc(editor.notes ?? '')}</textarea></label>
      <p class="ef-eyebrow slash">Meetings / 上课安排</p>
      ${meetings}
      <p><button class="ef-btn small" type="button" data-action="add-meeting">添加安排</button></p>
      <p class="ef-actions">
        <button class="ef-btn" type="button" data-action="back">取消</button>
        <button class="ef-btn go" type="submit">保存课程</button>
      </p>
      ${
        editor.mode === 'edit' && !imported
          ? `<div class="danger-zone"><p class="ef-eyebrow slash">Danger</p><button class="ef-btn danger wide" type="button" data-action="request-delete-course" data-course-id="${esc(
              editor.courseId,
            )}">删除课程</button></div>`
          : ''
      }
      ${
        editor.mode === 'edit' && imported
          ? `<p><button class="ef-btn wide" type="button" data-action="request-hide-course" data-course-id="${esc(
              editor.courseId,
            )}">隐藏课程（避免重复导入恢复）</button></p>`
          : ''
      }
    </form>
  </section>`;
}

function renderSemesterEditorPage(state) {
  const form = state.semesterForm;
  if (!form) return '';
  const title = form.mode === 'create' ? '新建学期' : '编辑学期';
  const header = renderTopbar({ eyebrow: 'Term / Editor', title, back: true });
  return `<section class="screen" aria-label="${esc(title)}">
    ${header}
    <form class="content ef-form" id="semester-form" data-form="semester-form" novalidate>
      ${renderNotice(state.notice)}
      <label class="field"><span>学期名称</span><input name="name" value="${esc(form.name)}" placeholder="例如 2026-2027-1" autocomplete="off" /></label>
      <label class="field"><span>第 1 周周一</span><input type="date" name="startDate" value="${esc(form.startDate)}" /></label>
      <label class="field"><span>总周数</span><input type="number" min="1" name="totalWeeks" value="${esc(form.totalWeeks)}" inputmode="numeric" /></label>
      <label class="field"><span>节次时间</span><textarea name="periodTimesText" rows="5" placeholder="每行一节，例如 08:00-08:45；可留空">${esc(form.periodTimesText)}</textarea></label>
      <label class="ef-setting"><span><b>设为当前学期</b></span><input class="ef-switch" type="checkbox" name="isCurrent" ${form.isCurrent ? 'checked' : ''} /></label>
      <p class="ef-actions">
        <button class="ef-btn" type="button" data-action="back">取消</button>
        <button class="ef-btn go" type="submit">保存学期</button>
      </p>
      ${
        form.mode === 'edit'
          ? `<div class="danger-zone"><p class="ef-eyebrow slash">Danger</p><button class="ef-btn danger wide" type="button" data-action="request-delete-semester" data-semester-id="${esc(
              form.id,
            )}">删除学期</button><p class="ef-field">会同时删除该学期的课程、来源绑定、冲突记录与设置关联。</p></div>`
          : ''
      }
    </form>
  </section>`;
}

function renderDialog(state) {
  const dialog = state.dialog;
  if (!dialog) return '';
  if (dialog.type === 'import-preview') return renderImportPreviewDialog(state);
  if (dialog.type === 'day-detail') {
    const semester = currentSemester(state);
    if (!semester) return '';
    const view = computeScheduleView({
      semester,
      courses: state.courses,
      selectedWeek: state.selectedWeek,
      today: state.today,
      sourceFilter: state.sourceFilter,
    });
    const dayIndex = Number(dialog.dayIndex);
    const day = view.weekDates[dayIndex];
    if (!day) return '';
    const placements = view.byDay[dayIndex] ?? [];
    const rows = placements
      .map((placement) => {
        const endPeriod = placement.startPeriod + placement.rowSpan - 1;
        const detail = [placement.location, placement.teacher].filter(Boolean).join(' / ');
        return `<li><button type="button" class="day-detail-row" data-action="open-course" data-course-id="${esc(
          placement.courseId,
        )}">
          <span class="day-detail-time">${pad2(placement.startPeriod)}–${pad2(endPeriod)}</span>
          <span class="day-course-main"><b>${esc(placement.title)}</b><small>${esc(
            detail || '未填写地点/教师',
          )}</small></span>
          <span class="day-course-source">${esc(sourceCode(placement.sourceId))}</span>
        </button></li>`;
      })
      .join('');
    return `<dialog class="ef-dialog" id="app-dialog" aria-labelledby="dialog-title">
      <div class="ef-panel cut-br">
        <p class="ef-eyebrow slash">Day / ${esc(day.weekday)}</p>
        <h2 id="dialog-title">${esc(formatDateDot(day.date))} ${esc(day.weekday)}</h2>
        <p class="ef-field">第 ${pad2(view.week)} 周 / 共 ${pad2(semester.totalWeeks)} 周</p>
        ${
          placements.length
            ? `<ol class="day-detail-list">${rows}</ol>`
            : '<p>这一天没有课程。</p>'
        }
        <p class="ef-actions"><button class="ef-btn small" type="button" data-action="close-dialog">关闭</button></p>
      </div>
    </dialog>`;
  }
  if (dialog.type === 'course-detail') {
    const course = courseById(state, dialog.courseId);
    if (!course) return '';
    const meetings = course.meetings
      .map((meeting) => `<li class="dialog-meeting">${esc(meetingSummary(meeting))}</li>`)
      .join('');
    return `<dialog class="ef-dialog" id="app-dialog" aria-labelledby="dialog-title">
      <div class="ef-panel cut-br">
        <p class="ef-eyebrow slash">Course / Detail</p>
        <h2 id="dialog-title">${esc(course.title)}</h2>
        <div class="ef-facts">
          <span class="ef-field">${esc(sourceLabel(course.sourceId))}</span>
          <span class="ef-field">${course.origin === 'manual' ? '手动课程' : '导入课程'}</span>
        </div>
        <ul class="dialog-meetings">${meetings}</ul>
        ${course.teacher ? `<p class="ef-field">教师：${esc(course.teacher)}</p>` : ''}
        ${course.location ? `<p class="ef-field">地点：${esc(course.location)}</p>` : ''}
        ${course.notes ? `<p class="dialog-notes">${esc(course.notes)}</p>` : ''}
        <p class="ef-actions">
          <button class="ef-btn small" type="button" data-action="close-dialog">关闭</button>
          ${
            course.origin === 'manual'
              ? `<button class="ef-btn small danger" type="button" data-action="request-delete-course" data-course-id="${esc(course.id)}">删除</button>`
              : `<button class="ef-btn small" type="button" data-action="request-hide-course" data-course-id="${esc(course.id)}">隐藏</button>`
          }
          <button class="ef-btn small go" type="button" data-action="edit-course" data-course-id="${esc(course.id)}" autofocus>编辑</button>
        </p>
      </div>
    </dialog>`;
  }
  if (dialog.type === 'confirm-delete-course') {
    const course = courseById(state, dialog.courseId);
    return `<dialog class="ef-dialog" id="app-dialog" aria-labelledby="dialog-title">
      <div class="ef-panel cut-br">
        <p class="ef-eyebrow slash">Confirm</p>
        <h2 id="dialog-title">删除这门手动课程？</h2>
        <p>${esc(course?.title ?? '该课程')} 会被永久删除，不能恢复。</p>
        <p class="ef-actions">
          <button class="ef-btn small" type="button" data-action="close-dialog">取消</button>
          <button class="ef-btn small danger" type="button" data-action="confirm-delete-course" data-course-id="${esc(dialog.courseId)}">删除</button>
        </p>
      </div>
    </dialog>`;
  }
  if (dialog.type === 'confirm-hide-course') {
    const course = courseById(state, dialog.courseId);
    return `<dialog class="ef-dialog" id="app-dialog" aria-labelledby="dialog-title">
      <div class="ef-panel cut-br">
        <p class="ef-eyebrow slash">Confirm</p>
        <h2 id="dialog-title">隐藏这门导入课程？</h2>
        <p>${esc(course?.title ?? '该课程')} 将从课表隐藏，后续重复导入不会自动恢复；可在设置中恢复。</p>
        <p class="ef-actions">
          <button class="ef-btn small" type="button" data-action="close-dialog">取消</button>
          <button class="ef-btn small go" type="button" data-action="confirm-hide-course" data-course-id="${esc(dialog.courseId)}">隐藏</button>
        </p>
      </div>
    </dialog>`;
  }
  if (dialog.type === 'confirm-delete-semester') {
    const semester = state.semesters.find((item) => item.id === dialog.semesterId);
    return `<dialog class="ef-dialog" id="app-dialog" aria-labelledby="dialog-title">
      <div class="ef-panel cut-br">
        <p class="ef-eyebrow slash">Confirm</p>
        <h2 id="dialog-title">删除这个学期？</h2>
        <p>${esc(semester?.name ?? '该学期')} 及其中的课程、来源绑定、冲突记录会被永久删除，不能恢复。</p>
        <p class="ef-actions">
          <button class="ef-btn small" type="button" data-action="close-dialog">取消</button>
          <button class="ef-btn small danger" type="button" data-action="confirm-delete-semester" data-semester-id="${esc(dialog.semesterId)}">删除</button>
        </p>
      </div>
    </dialog>`;
  }
  if (dialog.type === 'confirm-logout-source') {
    const source = state.sources.find((item) => item.id === dialog.sourceId);
    return `<dialog class="ef-dialog" id="app-dialog" aria-labelledby="dialog-title">
      <div class="ef-panel cut-br">
        <p class="ef-eyebrow slash">Confirm</p>
        <h2 id="dialog-title">退出 ${esc(source?.displayName ?? '该数据源')}？</h2>
        <p>将清除该来源的本地会话和记住的密码；已导入的课程与手动课程不会被删除。</p>
        <p class="ef-actions">
          <button class="ef-btn small" type="button" data-action="close-dialog">取消</button>
          <button class="ef-btn small" type="button" data-action="confirm-logout-source" data-source-id="${esc(dialog.sourceId)}">退出登录</button>
        </p>
      </div>
    </dialog>`;
  }
  return '';
}

export function mountFoxClassApp({
  root,
  repo,
  sourceService = null,
  notificationService = null,
  keepAliveService = null,
  exportShareService = null,
  mode = 'android',
}) {
  const state = {
    route: 'schedule',
    backRoute: 'schedule',
    semesters: [],
    currentSemesterId: null,
    selectedWeek: null,
    today: localDateString(),
    courses: [],
    hiddenCourses: [],
    sourceFilter: 'all',
    themeMode: readThemeMode(),
    notice: null,
    dialog: null,
    editor: null,
    semesterForm: null,
    sources: [],
    sourceError: null,
    sourceStatus: {},
    sourceStatusRefreshing: false,
    sourceLogin: null,
    sourceLoginCooldownUntil: 0,
    importPreview: null,
    importResolutions: {},
    importBusy: null,
    refreshBusy: false,
    lastRefreshAt: null,
    lastRefreshError: null,
    autoRefreshEnabled: true,
    pendingFullImport: 0,
    notificationsEnabled: true,
    keepAliveEnabled: false,
    notificationPermission: null,
    keepAliveStatus: null,
    notificationError: null,
    notificationPlanStatus: null,
    viewWeekBySemester: {},
    sourceBusy: {},
    sourceFeedback: {},
  };
  let sourceCooldownTimer = null;
  let autoRefreshTimer = null;
  let attentionDialog = null;
  let attentionCloseCallback = null;
  let attentionPreviousFocus = null;
  let captchaDialog = null;
  let captchaState = null;
  let captchaOnSolved = null;
  let captchaPreviousFocus = null;
  let captchaReloading = false;
  let notificationSyncTimer = null;
  let lastRenderedRoute = null;

  function setNotice(text, flag = '说明') {
    state.notice = text ? { text, flag } : null;
  }

  function ensureAttentionDialog() {
    if (attentionDialog) return attentionDialog;
    const dialog = document.createElement('dialog');
    dialog.id = 'attention-dialog';
    dialog.className = 'ef-dialog';
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeAttention();
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeAttention();
    });
    dialog.addEventListener('close', () => {
      const callback = attentionCloseCallback;
      const previous = attentionPreviousFocus;
      attentionCloseCallback = null;
      attentionPreviousFocus = null;
      if (previous && typeof previous.focus === 'function' && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
      if (typeof callback === 'function') callback();
    });
    document.body.appendChild(dialog);
    attentionDialog = dialog;
    return dialog;
  }

  function closeAttention() {
    if (!attentionDialog?.open) return;
    if (typeof attentionDialog.close === 'function') attentionDialog.close();
    else attentionDialog.removeAttribute('open');
  }

  function showAttention({
    title = '注意',
    message = '',
    detail = '',
    confirmLabel = '知道了',
    onClose = null,
  }) {
    if (typeof document === 'undefined' || !document.body) return;
    const dialog = ensureAttentionDialog();
    if (!dialog.open) {
      attentionPreviousFocus = document.activeElement;
      attentionCloseCallback = onClose;
    } else if (typeof onClose === 'function') {
      attentionCloseCallback = onClose;
    }
    dialog.innerHTML = `<div class="ef-panel cut-br">
      <p class="ef-eyebrow slash">Attention / 注意</p>
      <h2 id="attention-title">${esc(title)}</h2>
      <p class="attention-message">${esc(message)}</p>
      ${detail ? `<p class="attention-detail">${esc(detail)}</p>` : ''}
      <p class="ef-actions"><button class="ef-btn small go" type="button" data-attention-close>${esc(
        confirmLabel,
      )}</button></p>
    </div>`;
    dialog.querySelector('[data-attention-close]')?.addEventListener('click', closeAttention);
    if (typeof dialog.showModal === 'function') {
      try {
        dialog.showModal();
      } catch {
        dialog.setAttribute('open', '');
      }
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function handleError(error, options = {}) {
    console.error('[FoxClass]', error);
    showAttention({
      title: options.title ?? '注意',
      message: options.message ?? friendlyError(error),
      detail: options.detail ?? '',
      onClose: options.onClose ?? null,
    });
  }

  function clearFieldErrors(form) {
    form.querySelectorAll('.field-error').forEach((node) => node.remove());
    form.querySelectorAll('[aria-invalid="true"]').forEach((node) => {
      node.removeAttribute('aria-invalid');
      node.removeAttribute('aria-describedby');
    });
  }

  function applyFieldErrors(form, errors) {
    clearFieldErrors(form);
    const controls = new Map(
      [...form.querySelectorAll('input[name], select[name], textarea[name]')].map((control) => [
        control.getAttribute('name'),
        control,
      ]),
    );
    let firstInvalid = null;
    for (const [fieldKey, message] of Object.entries(errors ?? {})) {
      const control = controls.get(fieldKey);
      if (!control) continue;
      control.setAttribute('aria-invalid', 'true');
      const errorId = `field-error-${fieldKey.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
      control.setAttribute('aria-describedby', errorId);
      const error = document.createElement('small');
      error.className = 'field-error';
      error.id = errorId;
      error.dataset.fieldError = fieldKey;
      error.textContent = message;
      const anchor = control.closest('.field') ?? control;
      anchor.insertAdjacentElement('afterend', error);
      if (!firstInvalid) firstInvalid = control;
    }
    if (firstInvalid) firstInvalid.focus({ preventScroll: false });
  }

  function ensureCaptchaDialog() {
    if (captchaDialog) return captchaDialog;
    const dialog = document.createElement('dialog');
    dialog.id = 'captcha-dialog';
    dialog.className = 'ef-dialog';
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finishCaptchaDialog(false);
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) finishCaptchaDialog(false);
    });
    dialog.addEventListener('close', () => {
      const previous = captchaPreviousFocus;
      captchaPreviousFocus = null;
      if (previous && typeof previous.focus === 'function' && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    });
    document.body.appendChild(dialog);
    captchaDialog = dialog;
    return dialog;
  }

  function finishCaptchaDialog(runCallback) {
    const callback = runCallback ? captchaOnSolved : null;
    captchaOnSolved = null;
    captchaState = null;
    if (captchaDialog?.open) {
      if (typeof captchaDialog.close === 'function') captchaDialog.close();
      else captchaDialog.removeAttribute('open');
    }
    if (typeof callback === 'function') {
      window.setTimeout(() => {
        Promise.resolve(callback()).catch(handleError);
      }, 0);
    }
  }

  function showCaptchaChallenge(sourceId, purpose, challenge, onSolved, message = '') {
    const dialog = ensureCaptchaDialog();
    if (!dialog.open) captchaPreviousFocus = document.activeElement;
    captchaState = { sourceId, purpose, challenge, points: [], onSolved };
    captchaOnSolved = onSolved;
    const imageSrc = /^(data:|https?:)/i.test(String(challenge.image ?? ''))
      ? String(challenge.image)
      : `data:image/png;base64,${String(challenge.image ?? '')}`;
    const isClick = challenge.kind === 'text_click';
    const context =
      challenge.context ||
      (isClick ? '请按提示顺序点击图片中的文字，然后提交。' : '请输入图片中的验证码。');
    dialog.innerHTML = `<div class="ef-panel cut-br">
      <p class="ef-eyebrow slash">Security / 验证码</p>
      <h2 id="captcha-title">安全验证</h2>
      <p class="ef-field">${esc(context)}</p>
      <div class="captcha-image-wrap">
        <img class="captcha-image" data-captcha-image src="${esc(imageSrc)}" alt="图形验证码" />
        ${isClick ? '<div class="captcha-markers" data-captcha-markers></div>' : ''}
      </div>
      ${
        isClick
          ? '<p class="ef-field">点击图片中的文字；可重新点选，提交时按点击顺序验证。</p>'
          : '<label class="field"><span>图形验证码</span><input name="captcha-text" autocomplete="off" placeholder="请输入图片中的字符" /></label>'
      }
      <p class="captcha-error field-error" data-captcha-error ${message ? '' : 'hidden'}>${esc(message)}</p>
      <p class="ef-actions">
        <button class="ef-btn small" type="button" data-captcha-cancel>取消</button>
        <button class="ef-btn small go" type="button" data-captcha-submit>${isClick ? '提交验证' : '验证'}</button>
      </p>
    </div>`;
    dialog.querySelector('[data-captcha-cancel]')?.addEventListener('click', () => finishCaptchaDialog(false));
    dialog.querySelector('[data-captcha-submit]')?.addEventListener('click', () => {
      submitCaptchaDialog().catch(handleError);
    });
    const image = dialog.querySelector('[data-captcha-image]');
    if (isClick && image) {
      image.addEventListener('click', (event) => {
        if (!captchaState || captchaState.challenge !== challenge) return;
        const rect = image.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const naturalWidth = image.naturalWidth || rect.width;
        const naturalHeight = image.naturalHeight || rect.height;
        const x = Math.max(0, Math.round(((event.clientX - rect.left) / rect.width) * naturalWidth));
        const y = Math.max(0, Math.round(((event.clientY - rect.top) / rect.height) * naturalHeight));
        captchaState.points.push({ x, y });
        const marker = document.createElement('span');
        marker.className = 'captcha-marker';
        marker.textContent = String(captchaState.points.length);
        marker.style.left = `${((event.clientX - rect.left) / rect.width) * 100}%`;
        marker.style.top = `${((event.clientY - rect.top) / rect.height) * 100}%`;
        dialog.querySelector('[data-captcha-markers]')?.appendChild(marker);
      });
    }
    if (typeof dialog.showModal === 'function') {
      try {
        dialog.showModal();
      } catch {
        dialog.setAttribute('open', '');
      }
    } else {
      dialog.setAttribute('open', '');
    }
    const error = dialog.querySelector('[data-captcha-error]');
    if (message && error) error.hidden = false;
    if (!isClick) dialog.querySelector('input[name="captcha-text"]')?.focus();
  }

  async function openCaptchaFlow({ sourceId, purpose, onSolved, message = '' }) {
    if (!sourceService) {
      showAttention({ title: '验证码', message: '数据源能力不可用。' });
      return;
    }
    try {
      const challenge = await sourceService.requestLoginCaptcha({ sourceId, purpose });
      showCaptchaChallenge(sourceId, purpose, challenge, onSolved, message);
    } catch (error) {
      handleError(error, { title: '验证码' });
    }
  }

  async function reloadCaptchaDialog(message) {
    if (!captchaState || captchaReloading) return;
    const { sourceId, purpose, onSolved } = captchaState;
    captchaReloading = true;
    try {
      const challenge = await sourceService.requestLoginCaptcha({ sourceId, purpose });
      const dialog = ensureCaptchaDialog();
      showCaptchaChallenge(sourceId, purpose, challenge, onSolved, message);
      if (!dialog.open) return;
    } catch (error) {
      setCaptchaDialogError(friendlyError(error));
    } finally {
      captchaReloading = false;
    }
  }

  function setCaptchaDialogError(message) {
    const error = captchaDialog?.querySelector('[data-captcha-error]');
    if (!error) return;
    error.textContent = message;
    error.hidden = false;
  }

  async function submitCaptchaDialog() {
    if (!captchaState || !sourceService) return;
    const dialog = ensureCaptchaDialog();
    const submitButton = dialog.querySelector('[data-captcha-submit]');
    const isClick = captchaState.challenge.kind === 'text_click';
    let text = '';
    if (isClick) {
      if (captchaState.points.length === 0) {
        setCaptchaDialogError('请先点击图片中的文字。');
        return;
      }
    } else {
      const input = dialog.querySelector('input[name="captcha-text"]');
      text = String(input?.value ?? '').trim();
      if (!text) {
        setCaptchaDialogError('请输入图片验证码。');
        input?.focus();
        return;
      }
    }
    if (submitButton) submitButton.disabled = true;
    try {
      await sourceService.submitLoginCaptcha({
        sourceId: captchaState.sourceId,
        challengeId: captchaState.challenge.challengeId,
        points: captchaState.points,
        text,
      });
      finishCaptchaDialog(true);
    } catch (error) {
      if (submitButton) submitButton.disabled = false;
      setCaptchaDialogError(friendlyError(error));
      if (error?.code === ErrorCode.AUTH_REQUIRES_VERIFICATION && isClick) {
        await reloadCaptchaDialog(friendlyError(error));
      }
    }
  }

  function canRenderAfterBackground() {
    if (state.route === 'course-editor' || state.route === 'semester-editor') return false;
    if (state.dialog) return false;
    if (attentionDialog?.open || captchaDialog?.open) return false;
    if (state.route === 'sources' && state.sourceLogin) return false;
    const active = document.activeElement;
    if (
      active &&
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) &&
      active.closest('form')
    ) {
      return false;
    }
    return true;
  }

  async function applySourceSemesterMeta(snapshot, meta, { updateExisting = true } = {}) {
    const info = sourceSemesterInfo(meta, { today: state.today });
    const existing = currentSemester(state);
    if (!existing) {
      if (!info.startDate || !info.totalWeeks) {
        throw new FoxError(
          ErrorCode.VALIDATION,
          '数据源没有返回完整的学期信息，请先手动创建学期。',
        );
      }
      const created = await repo.createSemester({
        ...newSemesterFromSource(info, { isCurrent: true }),
        id: `sem-${Date.now()}`,
      });
      await syncData();
      return { semester: created, created: true };
    }
    if (!updateExisting) return { semester: existing, created: false };
    const patch = semesterPatchFromSource(info, existing);
    if (Object.keys(patch).length > 0) {
      const updated = await repo.updateSemester(existing.id, patch);
      await syncData();
      return { semester: updated ?? currentSemester(state), created: false };
    }
    return { semester: existing, created: false };
  }

  async function eligibleRefreshSourceIds() {
    if (!sourceService) return [];
    if (Object.keys(state.sourceStatus).length === 0) {
      await refreshSourceStatuses({ renderAfter: false });
    }
    return state.sources
      .filter((source) => {
        const status = state.sourceStatus[source.id];
        return (
          status &&
          (status.authState === 'AUTHENTICATED' || status.hasPassword === true)
        );
      })
      .map((source) => source.id);
  }

  async function refreshCurrentWeek({ manual = false } = {}) {
    if (!sourceService) {
      if (manual) showAttention({ title: '刷新', message: '数据源能力不可用。' });
      return;
    }
    if (state.refreshBusy) {
      if (manual) toast('正在同步当前周。');
      return;
    }
    const semester = currentSemester(state);
    if (!semester) {
      if (manual) {
        showAttention({
          title: '刷新',
          message: '还没有学期。请先在数据源页完成一次完整导入，系统会自动创建学期。',
        });
      }
      return;
    }
    const sourceIds = await eligibleRefreshSourceIds();
    if (sourceIds.length === 0) {
      if (manual) {
        showAttention({
          title: '刷新',
          message: '没有已登录或已记住密码的数据源。请先在数据源页登录。',
        });
      }
      return;
    }
    const targetWeek = currentWeekInfo(semester, localDateString()).week;
    state.refreshBusy = true;
    state.lastRefreshError = null;
    if (manual && state.route === 'schedule') render();
    const errors = [];
    let updated = 0;
    let pendingNew = 0;
    let pendingFull = 0;
    for (const sourceId of sourceIds) {
      try {
        const result = await sourceService.fetchSnapshot(sourceId, { targetWeek });
        const snapshot = validateSourceSnapshot(result.snapshot, sourceId);
        const meta = sourceMetaFromSnapshot(snapshot);
        const { semester: targetSemester } = await applySourceSemesterMeta(snapshot, meta, {
          updateExisting: false,
        });
        const summary = await repo.refreshCurrentWeek({
          sourceId,
          semesterId: targetSemester.id,
          targetWeek,
          incomingCourses: snapshot.courses,
          sourceMeta: meta,
        });
        updated += summary.updated;
        pendingNew += summary.pendingNew;
        pendingFull += summary.pendingFullImport;
        await updateSourceStoredInfo(
          sourceId,
          result.authState ?? sourceService.getAuthState(sourceId),
        );
      } catch (error) {
        errors.push({ sourceId, error });
        await updateSourceStoredInfo(sourceId, sourceService.getAuthState(sourceId)).catch(
          () => {},
        );
      }
    }
    state.refreshBusy = false;
    state.pendingFullImport = pendingNew + pendingFull;
    state.lastRefreshAt = Date.now();
    state.lastRefreshError = errors.length ? friendlyError(errors[0].error) : null;
    try {
      await repo.setSetting('lastRefreshAt', state.lastRefreshAt);
      await repo.setSetting('lastRefreshError', state.lastRefreshError ?? '');
    } catch {
      // Sync timestamp persistence is best-effort.
    }
    await syncData();
    if (canRenderAfterBackground()) render();
    if (manual) {
      if (errors.length > 0) {
        showAttention({
          title: '刷新失败',
          message: errors
            .map(({ sourceId, error }) => `${sourceLabel(sourceId)}：${friendlyError(error)}`)
            .join('；'),
        });
      } else if (pendingNew + pendingFull > 0) {
        toast(`已刷新当前周；发现 ${pendingNew + pendingFull} 项变化，需要到数据源页完整导入。`);
      } else if (updated > 0) {
        toast(`当前周已刷新，更新 ${updated} 门课程。`);
      } else {
        toast('当前周已是最新。');
      }
    }
  }

  function startAutoRefreshTimer() {
    if (autoRefreshTimer) {
      window.clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
    if (!state.autoRefreshEnabled) return;
    autoRefreshTimer = window.setInterval(() => {
      if (document.hidden || !state.autoRefreshEnabled || state.refreshBusy) return;
      refreshCurrentWeek({ manual: false }).catch(() => {});
    }, 5 * 60 * 1000);
  }

  function autoRefreshIfPossible() {
    if (!state.autoRefreshEnabled || state.refreshBusy || document.hidden) return;
    if (attentionDialog?.open || captchaDialog?.open) return;
    if (!canRenderAfterBackground()) return;
    refreshCurrentWeek({ manual: false }).catch(() => {});
  }

  async function refreshNativeStatus() {
    if (notificationService) {
      try {
        const status = await notificationService.getPermissionStatus();
        state.notificationPermission = status?.notificationsEnabled === true;
        if (typeof notificationService.getStatus === 'function') {
          state.notificationPlanStatus = await notificationService.getStatus();
        }
      } catch (error) {
        state.notificationError = friendlyError(error);
      }
    }
    if (keepAliveService) {
      try {
        state.keepAliveStatus = await keepAliveService.getStatus();
      } catch {
        state.keepAliveStatus = null;
      }
    }
  }

  async function syncNotificationPlanNow() {
    if (!notificationService) return;
    try {
      if (!state.notificationsEnabled) {
        await notificationService.clearPlan();
        state.notificationError = null;
        state.notificationPlanStatus = await notificationService.getStatus().catch(() => null);
        return;
      }
      const semester = currentSemester(state);
      if (!semester) {
        await notificationService.clearPlan();
        return;
      }
      const today = localDateString();
      const semesterEnd = weekRange(semester, semester.totalWeeks).endDate;
      if (today > semesterEnd) {
        await notificationService.clearPlan();
        return;
      }
      const horizon = addDaysIso(today, 59);
      const toDate = horizon < semesterEnd ? horizon : semesterEnd;
      let plan = buildNotificationPlan({
        semester,
        courses: state.courses,
        fromDate: today,
        toDate,
        timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
        generatedAt: Date.now(),
      });
      if (plan.items.length > 1900) {
        const items = plan.items.slice(0, 1900);
        plan = {
          ...plan,
          items,
          toDate: items[items.length - 1]?.date ?? plan.toDate,
        };
      }
      await notificationService.syncPlan(plan);
      state.notificationError = null;
      state.notificationPlanStatus = await notificationService.getStatus().catch(() => null);
      if (state.route === 'settings') render();
    } catch (error) {
      state.notificationError = friendlyError(error);
      if (state.route === 'settings') render();
    }
  }

  function scheduleNotificationSync() {
    if (!notificationService) return;
    if (notificationSyncTimer) window.clearTimeout(notificationSyncTimer);
    notificationSyncTimer = window.setTimeout(() => {
      notificationSyncTimer = null;
      syncNotificationPlanNow().catch(() => {});
    }, 150);
  }

  async function handleNotificationOpened() {
    if (!notificationService) return;
    try {
      const pending = await notificationService.getPendingNavigation();
      if (!pending?.pending) return;
      const semester = currentSemester(state);
      state.route = 'schedule';
      state.dialog = null;
      state.notice = null;
      if (semester) {
        state.selectedWeek = currentWeekInfo(semester, localDateString()).week;
        rememberSelectedWeek();
      }
      writeHistory({ replace: true });
      render();
    } catch {
      // Notification navigation is best-effort; the next app start retries.
    }
  }

  function exportStamp() {
    const now = new Date();
    return `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(
      now.getHours(),
    )}${pad2(now.getMinutes())}`;
  }

  async function exportCoursesData() {
    if (!exportShareService) {
      showAttention({ title: '导出', message: '导出能力不可用。' });
      return;
    }
    try {
      const semesters = await repo.listSemesters();
      const courses = [];
      for (const semester of semesters) {
        const list = await repo.listCourses(semester.id, { includeHidden: true });
        for (const course of list) {
          courses.push({
            semesterId: semester.id,
            title: course.title,
            teacher: course.teacher,
            location: course.location,
            notes: course.notes,
            colorKey: course.colorKey,
            origin: course.origin,
            sourceId: course.sourceId,
            localStatus: course.localStatus,
            meetings: course.meetings.map((meeting) => ({
              dayOfWeek: meeting.dayOfWeek,
              startPeriod: meeting.startPeriod,
              span: meeting.span,
              startWeek: meeting.startWeek,
              endWeek: meeting.endWeek,
              weekParity: meeting.weekParity,
            })),
          });
        }
      }
      const payload = {
        exportVersion: 1,
        exportedAt: new Date().toISOString(),
        semesters: semesters.map((semester) => ({
          id: semester.id,
          name: semester.name,
          startDate: semester.startDate,
          totalWeeks: semester.totalWeeks,
          periodTimes: semester.periodTimes,
          isCurrent: semester.isCurrent,
        })),
        courses,
      };
      await exportShareService.shareTextFile({
        fileName: `foxclass-courses-${exportStamp()}.json`,
        mimeType: 'application/json',
        content: JSON.stringify(payload, null, 2),
        title: '分享 FoxClass 课程数据',
      });
      toast('已打开分享面板。');
    } catch (error) {
      handleError(error, { title: '导出失败' });
    }
  }

  async function exportDiagnosticsData() {
    if (!exportShareService) {
      showAttention({ title: '导出', message: '导出能力不可用。' });
      return;
    }
    try {
      await refreshNativeStatus();
      const payload = {
        exportVersion: 1,
        exportedAt: new Date().toISOString(),
        appVersion: APP_VERSION,
        platform: mode,
        settings: {
          themeMode: state.themeMode,
          autoRefreshEnabled: state.autoRefreshEnabled,
          notificationsEnabled: state.notificationsEnabled,
          keepAliveEnabled: state.keepAliveEnabled,
        },
        counts: {
          semesters: state.semesters.length,
          courses: state.courses.length,
          hiddenCourses: state.hiddenCourses.length,
        },
        notificationPermission: state.notificationPermission,
        keepAliveStatus: state.keepAliveStatus,
        notificationError: state.notificationError,
        lastRefreshAt: state.lastRefreshAt,
        lastRefreshError: state.lastRefreshError,
        sources: state.sources.map((source) => ({
          id: source.id,
          displayName: source.displayName,
          supportsPasswordLogin: source.supportsPasswordLogin,
          supportsSmsCodeLogin: source.supportsSmsCodeLogin,
          supportsSilentPasswordRelogin: source.supportsSilentPasswordRelogin,
        })),
        sourceStatus: Object.fromEntries(
          Object.entries(state.sourceStatus).map(([sourceId, status]) => [
            sourceId,
            {
              authState: status.authState ?? null,
              hasPassword: status.hasPassword === true,
              loginMethod: status.loginMethod ?? null,
              error: status.error ?? null,
            },
          ]),
        ),
      };
      await exportShareService.shareTextFile({
        fileName: `foxclass-diagnostics-${exportStamp()}.json`,
        mimeType: 'application/json',
        content: JSON.stringify(payload, null, 2),
        title: '分享 FoxClass 诊断信息',
      });
      toast('已打开分享面板。');
    } catch (error) {
      handleError(error, { title: '导出失败' });
    }
  }

  async function loadSourceCapabilities() {
    if (!sourceService) return;
    try {
      state.sources = await sourceService.loadCapabilities();
      state.sourceError = null;
    } catch (error) {
      state.sources = [];
      state.sourceError = friendlyError(error);
    }
  }

  async function refreshSourceStatuses({ renderAfter = true } = {}) {
    if (!sourceService || state.sourceStatusRefreshing) return;
    state.sourceStatusRefreshing = true;
    try {
      for (const source of state.sources) {
        const previous = state.sourceStatus[source.id] ?? {};
        state.sourceStatus[source.id] = { ...previous, loading: true, error: null };
        try {
          const [info, bootstrap] = await Promise.all([
            sourceService.hasStoredPassword(source.id).catch(() => null),
            sourceService.bootstrap(source.id).catch((error) => ({
              ok: false,
              authState: sourceService.getAuthState(source.id),
              error,
            })),
          ]);
          state.sourceStatus[source.id] = {
            loading: false,
            authState: bootstrap.authState ?? sourceService.getAuthState(source.id),
            hasPassword: info?.hasPassword === true,
            loginMethod: info?.loginMethod || null,
            usernameMasked: info?.usernameMasked || null,
            error: bootstrap.ok ? null : friendlyError(bootstrap.error),
          };
        } catch (error) {
          state.sourceStatus[source.id] = {
            ...previous,
            loading: false,
            authState: sourceService.getAuthState(source.id),
            error: friendlyError(error),
          };
        }
      }
    } finally {
      state.sourceStatusRefreshing = false;
      if (renderAfter && state.route === 'sources' && !state.sourceLogin) render();
    }
  }

  async function updateSourceStoredInfo(sourceId, authStateOverride = null) {
    if (!sourceService) return;
    const previous = state.sourceStatus[sourceId] ?? {};
    let info = null;
    try {
      info = await sourceService.hasStoredPassword(sourceId);
    } catch {
      info = null;
    }
    state.sourceStatus[sourceId] = {
      ...previous,
      loading: false,
      authState: authStateOverride ?? sourceService.getAuthState(sourceId),
      hasPassword: info?.hasPassword === true,
      loginMethod: info?.loginMethod || null,
      usernameMasked: info?.usernameMasked || null,
      error: null,
    };
  }

  function updateSourceCardDom(sourceId) {
    const source = state.sources.find((item) => item.id === sourceId);
    const card = root.querySelector(`.fc-source-card[data-source-id="${sourceId}"]`);
    if (!source || !card) return;
    const ui = sourceUiStatus(state, source);
    const badge = card.querySelector('[data-source-status]');
    if (badge) {
      badge.className = `fc-badge is-${ui.tone}`;
      badge.textContent = ui.label;
    }
    const feedback = state.sourceFeedback?.[sourceId];
    const message = feedback?.message || state.sourceStatus?.[sourceId]?.error || '';
    const feedbackNode = card.querySelector('[data-source-feedback]');
    if (feedbackNode) {
      feedbackNode.hidden = !message;
      feedbackNode.textContent = message;
      feedbackNode.dataset.flag =
        feedback?.kind === 'error' || state.sourceStatus?.[sourceId]?.error ? '注意' : '说明';
    }
  }

  function setSourceFeedback(sourceId, kind, message, { clearAfter = 0 } = {}) {
    state.sourceFeedback = {
      ...(state.sourceFeedback ?? {}),
      [sourceId]: { kind, message },
    };
    updateSourceCardDom(sourceId);
    if (clearAfter > 0) {
      window.setTimeout(() => {
        if (state.sourceFeedback?.[sourceId]?.kind === kind) {
          const next = { ...(state.sourceFeedback ?? {}) };
          delete next[sourceId];
          state.sourceFeedback = next;
          updateSourceCardDom(sourceId);
        }
      }, clearAfter);
    }
  }

  function ensureSourceCooldownTimer() {
    if (sourceCooldownTimer) return;
    sourceCooldownTimer = window.setInterval(() => {
      const button = root.querySelector('[data-action="request-source-code"]');
      const remaining = Math.ceil(((state.sourceLoginCooldownUntil ?? 0) - Date.now()) / 1000);
      if (!button || remaining <= 0) {
        if (button && remaining <= 0) {
          button.disabled = false;
          button.textContent = '发送验证码';
        }
        window.clearInterval(sourceCooldownTimer);
        sourceCooldownTimer = null;
        return;
      }
      button.disabled = true;
      button.textContent = `重新发送 ${remaining}s`;
    }, 500);
  }

  async function startImportPreview(sourceId) {
    if (!sourceService) {
      showAttention({ title: '导入', message: '数据源能力不可用。' });
      return;
    }
    state.importBusy = sourceId;
    render();
    try {
      const result = await sourceService.fetchSnapshot(sourceId, {});
      const snapshot = validateSourceSnapshot(result.snapshot, sourceId);
      const meta = sourceMetaFromSnapshot(snapshot);
      const { semester } = await applySourceSemesterMeta(snapshot, meta);
      if (Number.isInteger(snapshot.week?.viewed)) state.selectedWeek = snapshot.week.viewed;
      else if (Number.isInteger(snapshot.week?.current)) state.selectedWeek = snapshot.week.current;
      if (Number.isInteger(state.selectedWeek)) {
        state.selectedWeek = Math.min(Math.max(state.selectedWeek, 1), semester.totalWeeks);
      }
      rememberSelectedWeek();
      const preview = await repo.previewImport({
        sourceId,
        semesterId: semester.id,
        incomingCourses: snapshot.courses,
        sourceMeta: meta,
      });
      state.importBusy = null;
      state.importPreview = {
        sourceId,
        batch: preview.batch,
        plan: preview.plan,
        meta,
      };
      state.importResolutions = {};
      state.pendingFullImport = 0;
      state.sourceLogin = null;
      await updateSourceStoredInfo(sourceId, result.authState ?? sourceService.getAuthState(sourceId));
      showDialog({ type: 'import-preview' });
    } catch (error) {
      state.importBusy = null;
      const button = root.querySelector(
        `[data-action="fetch-source-preview"][data-source-id="${sourceId}"]`,
      );
      if (button) {
        button.disabled = false;
        button.textContent = '导入到当前学期';
      }
      handleError(error, { title: '导入失败' });
    }
  }

  async function syncData() {
    const previousSemesterId = state.currentSemesterId;
    state.today = localDateString();
    state.semesters = await repo.listSemesters();
    const current =
      state.semesters.find((semester) => semester.isCurrent) ?? state.semesters[0] ?? null;
    state.currentSemesterId = current?.id ?? null;
    if (!current) {
      state.courses = [];
      state.hiddenCourses = [];
      state.selectedWeek = null;
      scheduleNotificationSync();
      return;
    }
    if (previousSemesterId !== current.id) {
      state.sourceFilter = 'all';
      const savedWeek = state.viewWeekBySemester?.[current.id];
      state.selectedWeek = Number.isInteger(savedWeek) ? savedWeek : null;
    }
    const allCourses = await repo.listCourses(current.id, { includeHidden: true });
    state.hiddenCourses = allCourses.filter((course) => course.localStatus === 'hidden');
    state.courses = allCourses.filter((course) => course.localStatus !== 'hidden');
    const filters = buildSourceFilters(state.courses);
    if (!filters.some((filter) => filter.id === state.sourceFilter)) {
      state.sourceFilter = 'all';
    }
    const info = currentWeekInfo(current, state.today);
    if (!Number.isInteger(state.selectedWeek)) state.selectedWeek = info.week;
    state.selectedWeek = Math.min(Math.max(state.selectedWeek, 1), current.totalWeeks);
    scheduleNotificationSync();
  }

  function rememberSelectedWeek() {
    const semester = currentSemester(state);
    if (!semester || !Number.isInteger(state.selectedWeek)) return;
    state.viewWeekBySemester = {
      ...(state.viewWeekBySemester ?? {}),
      [semester.id]: state.selectedWeek,
    };
    repo.setSetting('viewWeekBySemester', state.viewWeekBySemester).catch(() => {});
  }

  function historyState() {
    return { foxclass: true, route: state.route, dialog: state.dialog ?? null };
  }

  function writeHistory({ replace = false } = {}) {
    if (typeof window === 'undefined' || !window.history) return;
    try {
      const url = `${window.location.pathname}${window.location.search}#${state.route}`;
      if (replace) window.history.replaceState(historyState(), '', url);
      else window.history.pushState(historyState(), '', url);
    } catch {
      // History is an enhancement; navigation still works without it.
    }
  }

  function showDialog(dialog) {
    state.dialog = dialog;
    writeHistory();
    render();
  }

  function discardImportPreview() {
    const preview = state.importPreview;
    state.importPreview = null;
    state.importResolutions = {};
    if (preview?.batch?.id) {
      repo.cancelImportBatch(preview.batch.id).catch(() => {});
    }
  }

  function closeDialog({ fromHistory = false } = {}) {
    if (
      !fromHistory &&
      window.history?.state?.foxclass &&
      window.history.state.dialog
    ) {
      window.history.back();
      return;
    }
    if (state.dialog?.type === 'import-preview') discardImportPreview();
    state.dialog = null;
    render();
  }

  function navigate(route, { backRoute = null, replace = false } = {}) {
    if (backRoute) state.backRoute = backRoute;
    if (state.dialog?.type === 'import-preview' && state.importPreview) discardImportPreview();
    state.route = route;
    state.dialog = null;
    state.notice = null;
    writeHistory({ replace });
    render();
    if (route === 'sources') refreshSourceStatuses().catch(() => {});
    if (route === 'settings') {
      refreshNativeStatus()
        .then(() => {
          if (state.route === 'settings' && !state.sourceLogin) render();
        })
        .catch(() => {});
    }
  }

  function openCourseEditor(course = null, backRoute = state.route, { replace = false } = {}) {
    const semester = currentSemester(state);
    if (!semester) {
      navigate('semesters', { backRoute });
      showAttention({ title: '新建课程', message: '请先创建学期，再添加课程。' });
      return;
    }
    state.editor = {
      mode: course ? 'edit' : 'create',
      courseId: course?.id ?? null,
      origin: course?.origin ?? 'manual',
      original: course ?? null,
      title: course?.title ?? '',
      teacher: course?.teacher ?? '',
      location: course?.location ?? '',
      notes: course?.notes ?? '',
      meetings: course
        ? course.meetings.map((meeting) => ({ ...meeting }))
        : [newMeeting(semester)],
    };
    state.backRoute = backRoute;
    state.route = 'course-editor';
    state.dialog = null;
    state.notice = null;
    writeHistory({ replace });
    render();
  }

  function openSemesterEditor(semester = null, backRoute = state.route, { replace = false } = {}) {
    state.semesterForm = {
      mode: semester ? 'edit' : 'create',
      id: semester?.id ?? null,
      name: semester?.name ?? '',
      startDate: semester?.startDate ?? localMondayIso(),
      totalWeeks: semester?.totalWeeks ?? '',
      periodTimesText: semester ? semester.periodTimes.join('\n') : '',
      isCurrent: semester ? semester.isCurrent : state.semesters.length === 0,
    };
    state.backRoute = backRoute;
    state.route = 'semester-editor';
    state.dialog = null;
    state.notice = null;
    writeHistory({ replace });
    render();
  }

  function render() {
    let page = '';
    if (state.route === 'schedule') page = renderSchedulePage(state);
    else if (state.route === 'semesters') page = renderSemestersPage(state);
    else if (state.route === 'sources') page = renderSourcesPage(state);
    else if (state.route === 'import-preview') page = renderSourcesPage(state);
    else if (state.route === 'settings') page = renderSettingsPage(state);
    else if (state.route === 'course-editor') page = renderCourseEditorPage(state);
    else if (state.route === 'semester-editor') page = renderSemesterEditorPage(state);
    const previousRoute = lastRenderedRoute;
    const previousContent = root.querySelector('.screen > .content');
    const previousScrollTop = previousContent?.scrollTop ?? 0;
    const activeTab =
      state.route === 'import-preview'
        ? 'sources'
        : state.route === 'course-editor'
        ? 'schedule'
        : state.route === 'semester-editor'
          ? 'semesters'
          : state.route;
    root.innerHTML = `${page}${renderTabbar(activeTab)}${renderDialog(state)}`;
    if (previousRoute !== state.route) {
      root.querySelector('.screen')?.classList.add('screen-enter');
      lastRenderedRoute = state.route;
    } else {
      const nextContent = root.querySelector('.screen > .content');
      if (nextContent) nextContent.scrollTop = previousScrollTop;
    }
    applyTheme(state.themeMode);
    const dialog = root.querySelector('#app-dialog');
    if (dialog) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      let backdropDown = false;
      dialog.addEventListener('pointerdown', (event) => {
        backdropDown = event.target === dialog;
      });
      dialog.addEventListener('click', (event) => {
        if (backdropDown && event.target === dialog) closeDialog();
        backdropDown = false;
      });
      dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        closeDialog();
      });
    }
    if (state.route === 'sources' && (state.sourceLoginCooldownUntil ?? 0) > Date.now()) {
      ensureSourceCooldownTimer();
    }
  }

  function readCourseForm(form) {
    const data = new FormData(form);
    const editor = state.editor;
    if (!editor) return;
    editor.title = String(data.get('title') ?? '');
    editor.teacher = String(data.get('teacher') ?? '');
    editor.location = String(data.get('location') ?? '');
    editor.notes = String(data.get('notes') ?? '');
    editor.meetings = editor.meetings.map((meeting, index) => ({
      ...meeting,
      dayOfWeek: parseInteger(data.get(`m.${index}.dayOfWeek`)),
      startPeriod: parseInteger(data.get(`m.${index}.startPeriod`)),
      span: parseInteger(data.get(`m.${index}.span`)),
      startWeek: parseInteger(data.get(`m.${index}.startWeek`)),
      endWeek: parseInteger(data.get(`m.${index}.endWeek`)),
      weekParity: String(data.get(`m.${index}.weekParity`) ?? 'all'),
    }));
  }

  function buildMeetingsFromForm(form, existingMeetings) {
    const data = new FormData(form);
    return existingMeetings.map((existing, index) => {
      const dayOfWeek = parseInteger(data.get(`m.${index}.dayOfWeek`));
      const startPeriod = parseInteger(data.get(`m.${index}.startPeriod`));
      const span = parseInteger(data.get(`m.${index}.span`));
      const startWeek = parseInteger(data.get(`m.${index}.startWeek`));
      const endWeek = parseInteger(data.get(`m.${index}.endWeek`));
      const weekParity = String(data.get(`m.${index}.weekParity`) ?? 'all');
      if (!Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7) {
        throw new FoxError(ErrorCode.VALIDATION, '请选择星期。');
      }
      if (!Number.isInteger(startPeriod) || startPeriod < 1) {
        throw new FoxError(ErrorCode.VALIDATION, '开始节次必须是大于等于 1 的整数。');
      }
      if (!Number.isInteger(span) || span < 1) {
        throw new FoxError(ErrorCode.VALIDATION, '连续节数必须是大于等于 1 的整数。');
      }
      if (!Number.isInteger(startWeek) || startWeek < 1) {
        throw new FoxError(ErrorCode.VALIDATION, '起始周必须是大于等于 1 的整数。');
      }
      if (!Number.isInteger(endWeek) || endWeek < startWeek) {
        throw new FoxError(ErrorCode.VALIDATION, '结束周不能早于起始周。');
      }
      if (!['all', 'odd', 'even'].includes(weekParity)) {
        throw new FoxError(ErrorCode.VALIDATION, '周次模式不正确。');
      }
      return {
        ...(existing?.id ? { id: existing.id } : {}),
        dayOfWeek,
        startPeriod,
        span,
        startWeek,
        endWeek,
        weekParity,
      };
    });
  }

  async function saveCourse(form) {
    const editor = state.editor;
    const semester = currentSemester(state);
    if (!editor || !semester) return;
    const data = new FormData(form);
    const rawTitle = String(data.get('title') ?? '');
    const rawMeetings = editor.meetings.map((existing, index) => ({
      ...existing,
      dayOfWeek: data.get(`m.${index}.dayOfWeek`),
      startPeriod: data.get(`m.${index}.startPeriod`),
      span: data.get(`m.${index}.span`),
      startWeek: data.get(`m.${index}.startWeek`),
      endWeek: data.get(`m.${index}.endWeek`),
      weekParity: String(data.get(`m.${index}.weekParity`) ?? 'all'),
    }));
    const errors = validateCourseForm({
      title: rawTitle,
      meetings: rawMeetings,
      totalWeeks: semester.totalWeeks,
    });
    if (Object.keys(errors).length > 0) {
      applyFieldErrors(form, errors);
      return;
    }
    clearFieldErrors(form);
    const title = rawTitle.trim();
    const teacher = nullableText(data.get('teacher'));
    const location = nullableText(data.get('location'));
    const notes = nullableText(data.get('notes'));
    const meetings = buildMeetingsFromForm(form, editor.meetings);
    if (meetings.some((meeting) => meeting.endWeek > semester.totalWeeks)) {
      throw new FoxError(ErrorCode.VALIDATION, `结束周不能超过本学期总周数（${semester.totalWeeks}）。`);
    }

    if (editor.mode === 'create' || editor.origin === 'manual') {
      const payload = {
        semesterId: semester.id,
        title,
        teacher,
        location,
        notes,
        colorKey: 'LAVENDER',
        meetings,
      };
      if (editor.mode === 'create') {
        await repo.createManualCourse(payload);
      } else {
        await repo.updateManualCourse(editor.courseId, payload);
      }
    } else {
      const original = editor.original;
      const fieldValues = { title, teacher, location, notes };
      const changes = [];
      for (const field of ['title', 'teacher', 'location', 'notes']) {
        const originalValue = original[field] ?? null;
        if (fieldValues[field] !== originalValue) {
          changes.push([field, fieldValues[field]]);
        }
      }
      if (!meetingsEqual(meetings, original.meetings)) changes.push(['meetings', meetings]);
      const changed = changes.length > 0;
      if (changed) {
        await repo.transaction(async () => {
          for (const [field, value] of changes) {
            await repo.setCourseOverride(editor.courseId, field, value);
          }
        });
      }
      if (!changed) {
        await syncData();
        toast('没有修改。');
        navigate('schedule', { replace: true });
        return;
      }
    }
    await syncData();
    toast('课程已保存。');
    navigate('schedule', { replace: true });
  }

  async function saveSemester(form) {
    const data = new FormData(form);
    const rawName = String(data.get('name') ?? '');
    const rawStartDate = String(data.get('startDate') ?? '');
    const rawTotalWeeks = data.get('totalWeeks');
    const errors = validateSemesterForm({
      name: rawName,
      startDate: rawStartDate,
      totalWeeks: rawTotalWeeks,
    });
    if (Object.keys(errors).length > 0) {
      applyFieldErrors(form, errors);
      return;
    }
    clearFieldErrors(form);
    const name = rawName.trim();
    const startDate = rawStartDate.trim();
    const totalWeeks = parseInteger(rawTotalWeeks);
    const isCurrent = data.get('isCurrent') === 'on';
    const lines = String(data.get('periodTimesText') ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim());
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    const formState = state.semesterForm;
    if (formState.mode === 'edit') {
      const existing = state.semesters.find((semester) => semester.id === formState.id);
      if (existing?.isCurrent && !isCurrent) {
        throw new FoxError(ErrorCode.VALIDATION, '当前学期不能直接取消，请先将其他学期设为当前。');
      }
      const updated = await repo.updateSemester(formState.id, {
        name,
        startDate,
        totalWeeks,
        periodTimes: lines,
        isCurrent,
      });
      if (updated.isCurrent) state.selectedWeek = null;
      await syncData();
      toast('学期已保存。');
      navigate('semesters', { replace: true });
    } else {
      const created = await repo.createSemester({
        id: `sem-${Date.now()}`,
        name,
        startDate,
        totalWeeks,
        periodTimes: lines,
        isCurrent,
      });
      if (created.isCurrent) state.selectedWeek = null;
      await syncData();
      if (created.isCurrent) {
        navigate('schedule', { replace: true });
      } else {
        navigate('semesters', { replace: true });
      }
      toast('学期已创建。');
    }
  }

  async function runSourceLoginAction({
    action,
    form,
    sourceId,
    retryCount = 0,
    button = null,
  }) {
    if (!sourceService) {
      showAttention({ title: '登录', message: '数据源能力不可用。' });
      return;
    }
    const data = new FormData(form);
    const username = String(data.get('username') ?? '').trim();
    const password = String(data.get('password') ?? '');
    const code = String(data.get('code') ?? '');
    const descriptor = sourceService.descriptor(sourceId);
    const usernameLabel = descriptor?.loginIdHint || '账号';
    const validationAction =
      action === 'request-source-code'
        ? 'request-code'
        : action === 'source-login-password'
          ? 'password'
          : 'sms';
    const errors = validateSourceLogin({
      action: validationAction,
      username,
      password,
      code,
      usernameLabel,
    });
    if (Object.keys(errors).length > 0) {
      applyFieldErrors(form, errors);
      return;
    }
    clearFieldErrors(form);
    const method = action === 'source-login-sms' ? 'sms' : state.sourceLogin?.method ?? 'password';
    state.sourceLogin = { sourceId, username, method };
    const originalLabel = button?.textContent ?? '';
    state.sourceBusy = {
      ...(state.sourceBusy ?? {}),
      [sourceId]: action === 'request-source-code' ? 'code' : 'login',
    };
    if (button) {
      button.disabled = true;
      button.textContent =
        action === 'request-source-code'
          ? '发送中…'
          : action === 'source-login-password'
            ? '登录中…'
            : '验证中…';
    }
    updateSourceCardDom(sourceId);
    try {
      if (action === 'request-source-code') {
        const result = await sourceService.requestLoginCode({ sourceId, username });
        if (!result.ok) {
          throw result.error ?? new FoxError(ErrorCode.UNKNOWN, '验证码发送失败');
        }
        const retry = Number(result?.result?.retryAfterSeconds ?? 60);
        state.sourceLoginCooldownUntil = Date.now() + retry * 1000;
        const codeButton = button ?? form.querySelector('[data-action="request-source-code"]');
        if (codeButton) {
          codeButton.disabled = true;
          codeButton.textContent = `重新发送 ${retry}s`;
        }
        const nextBusy = { ...(state.sourceBusy ?? {}) };
        delete nextBusy[sourceId];
        state.sourceBusy = nextBusy;
        setSourceFeedback(
          sourceId,
          'success',
          `验证码已发送，约 ${retry} 秒后可重新发送。`,
          { clearAfter: 2400 },
        );
        ensureSourceCooldownTimer();
        toast(`验证码已发送，约 ${retry} 秒后可重新发送。`);
        return;
      }
      if (action === 'source-login-password') {
        const result = await sourceService.loginWithPassword({
          sourceId,
          username,
          password,
          remember: data.get('remember') === 'on',
        });
        if (!result.ok) throw result.error ?? new FoxError(ErrorCode.UNKNOWN, '登录失败');
      } else {
        const result = await sourceService.loginWithSmsCode({ sourceId, username, code });
        if (!result.ok) throw result.error ?? new FoxError(ErrorCode.UNKNOWN, '登录失败');
      }
      const nextBusy = { ...(state.sourceBusy ?? {}) };
      delete nextBusy[sourceId];
      state.sourceBusy = nextBusy;
      state.sourceLogin = null;
      state.sourceLoginCooldownUntil = 0;
      await updateSourceStoredInfo(sourceId, 'AUTHENTICATED');
      setSourceFeedback(sourceId, 'success', '登录成功，会话已建立。', { clearAfter: 2400 });
      toast('登录成功。');
      render();
    } catch (error) {
      const nextBusy = { ...(state.sourceBusy ?? {}) };
      delete nextBusy[sourceId];
      state.sourceBusy = nextBusy;
      if (button) {
        button.disabled = false;
        button.textContent = originalLabel;
      }
      const canSolveCaptcha =
        action === 'request-source-code' || action === 'source-login-password';
      if (
        error?.code === ErrorCode.AUTH_REQUIRES_VERIFICATION &&
        canSolveCaptcha &&
        retryCount < 2
      ) {
        updateSourceCardDom(sourceId);
        const purpose = action === 'request-source-code' ? 'sms' : 'password';
        await openCaptchaFlow({
          sourceId,
          purpose,
          message: retryCount > 0 ? friendlyError(error) : '',
          onSolved: () =>
            runSourceLoginAction({
              action,
              form,
              sourceId,
              retryCount: retryCount + 1,
              button: form.querySelector(`[data-action="${action}"]`),
            }),
        });
        return;
      }
      if (action !== 'request-source-code') {
        await updateSourceStoredInfo(sourceId).catch(() => {});
      }
      setSourceFeedback(sourceId, 'error', friendlyError(error));
      handleError(error, { title: '登录失败' });
    }
  }

  async function handleClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target || !root.contains(target)) return;
    event.preventDefault();
    const action = target.dataset.action;
    if (action === 'tab') {
      navigate(target.dataset.tab);
      return;
    }
    if (action === 'back') {
      if (window.history?.length > 1) window.history.back();
      else navigate(state.backRoute || 'schedule', { replace: true });
      return;
    }
    if (action === 'refresh-current') {
      await refreshCurrentWeek({ manual: true });
      return;
    }
    if (action === 'request-notification-permission') {
      if (!notificationService) {
        showAttention({ title: '通知', message: '通知能力不可用。' });
        return;
      }
      try {
        const status = await notificationService.requestPermission();
        state.notificationPermission = status?.notificationsEnabled === true;
        await refreshNativeStatus();
        if (state.notificationsEnabled && state.notificationPermission) {
          await syncNotificationPlanNow();
        }
        render();
      } catch (error) {
        handleError(error, { title: '通知权限' });
      }
      return;
    }
    if (action === 'open-notification-settings') {
      if (!notificationService) {
        showAttention({ title: '通知', message: '通知能力不可用。' });
        return;
      }
      try {
        await notificationService.openNotificationSettings();
      } catch (error) {
        handleError(error, { title: '通知设置' });
      }
      return;
    }
    if (
      action === 'request-overlay-permission' ||
      action === 'request-battery-exemption' ||
      action === 'open-autostart-settings'
    ) {
      if (!keepAliveService) {
        showAttention({ title: '后台', message: '后台能力不可用。' });
        return;
      }
      try {
        if (action === 'request-overlay-permission') {
          await keepAliveService.requestOverlayPermission();
        } else if (action === 'request-battery-exemption') {
          await keepAliveService.requestBatteryOptimizationExemption();
        } else {
          await keepAliveService.openAutostartSettings();
        }
      } catch (error) {
        handleError(error, { title: '后台权限' });
      }
      return;
    }
    if (action === 'export-courses') {
      await exportCoursesData();
      return;
    }
    if (action === 'export-diagnostics') {
      await exportDiagnosticsData();
      return;
    }
    if (action === 'open-feedback' || action === 'open-author') {
      const url =
        action === 'open-feedback'
          ? 'https://qm.qq.com/q/cHenoHqIX6'
          : 'https://github.com/ArcticFox520';
      const link = document.createElement('a');
      link.href = url;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
      return;
    }
    if (action === 'open-source-login') {
      const sourceId = target.dataset.sourceId;
      const source = state.sources.find((item) => item.id === sourceId);
      const method = source?.supportsPasswordLogin ? 'password' : 'sms';
      state.sourceLogin = { sourceId, username: '', method };
      state.sourceLoginCooldownUntil = 0;
      state.notice = null;
      render();
      return;
    }
    if (action === 'source-login-method') {
      const form = target.closest('form[data-source-login-form]');
      const method = target.dataset.method;
      if (!form || !['password', 'sms'].includes(method)) return;
      const sourceId = target.dataset.sourceId;
      state.sourceLogin = {
        ...(state.sourceLogin ?? {}),
        sourceId,
        method,
      };
      form.querySelectorAll('[data-login-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.loginPanel !== method;
      });
      form.querySelectorAll('[data-action="source-login-method"]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.method === method));
      });
      clearFieldErrors(form);
      const firstField = form.querySelector(`[data-login-panel="${method}"] input`);
      firstField?.focus();
      return;
    }
    if (action === 'close-source-login') {
      state.sourceLogin = null;
      state.sourceLoginCooldownUntil = 0;
      render();
      return;
    }
    if (
      action === 'request-source-code' ||
      action === 'source-login-password' ||
      action === 'source-login-sms'
    ) {
      const form = target.closest('form[data-source-login-form]');
      if (!form) return;
      await runSourceLoginAction({
        action,
        form,
        sourceId: target.dataset.sourceId,
        button: target,
      });
      return;
    }
    if (action === 'request-logout-source') {
      showDialog({ type: 'confirm-logout-source', sourceId: target.dataset.sourceId });
      return;
    }
    if (action === 'confirm-logout-source') {
      if (!sourceService) return;
      const sourceId = target.dataset.sourceId;
      state.dialog = null;
      try {
        const result = await sourceService.logout(sourceId);
        if (!result.ok) throw result.error ?? new FoxError(ErrorCode.UNKNOWN, '退出登录失败');
        state.sourceLogin = null;
        state.sourceLoginCooldownUntil = 0;
        await updateSourceStoredInfo(sourceId, 'UNAUTHENTICATED');
        setSourceFeedback(sourceId, 'success', '已退出登录，本地课程未受影响。', {
          clearAfter: 2400,
        });
        writeHistory({ replace: true });
        toast('已退出登录，本地课程未受影响。');
        render();
      } catch (error) {
        handleError(error);
      }
      return;
    }
    if (action === 'fetch-source-preview') {
      await startImportPreview(target.dataset.sourceId);
      return;
    }
    if (action === 'resolve-conflict') {
      const preview = state.importPreview;
      if (!preview) return;
      const conflict = (preview.plan.conflicts ?? []).find(
        (item) => item.conflictId === target.dataset.conflictId,
      );
      if (!conflict) return;
      const resolution = target.dataset.resolution;
      const allowed =
        conflict.type === 'field_changed_both'
          ? ['keep_local', 'accept_source']
          : ['keep_local', 'remove_course'];
      if (!allowed.includes(resolution)) return;
      state.importResolutions = {
        ...(state.importResolutions ?? {}),
        [conflict.conflictId]: resolution,
      };
      render();
      return;
    }
    if (action === 'resolve-all') {
      const preview = state.importPreview;
      if (!preview) return;
      const mode = target.dataset.mode;
      const resolutions = {};
      for (const conflict of preview.plan.conflicts ?? []) {
        resolutions[conflict.conflictId] =
          mode === 'keep_local'
            ? 'keep_local'
            : conflict.type === 'field_changed_both'
              ? 'accept_source'
              : 'remove_course';
      }
      state.importResolutions = resolutions;
      render();
      return;
    }
    if (action === 'reset-resolutions') {
      state.importResolutions = {};
      render();
      return;
    }
    if (action === 'apply-import') {
      const preview = state.importPreview;
      if (!preview) return;
      const conflicts = preview.plan.conflicts ?? [];
      const unresolved = conflicts.filter(
        (conflict) => !state.importResolutions?.[conflict.conflictId],
      );
      if (unresolved.length > 0) {
        showAttention({
          title: '导入',
          message: `还有 ${unresolved.length} 个冲突未解决，解决后才能应用导入。`,
        });
        return;
      }
      try {
        const result = await repo.applyImportBatch({
          batchId: preview.batch.id,
          resolutions: state.importResolutions ?? {},
        });
        state.importPreview = null;
        state.importResolutions = {};
        state.pendingFullImport = 0;
        await syncData();
        const summary = result.summary ?? {};
        toast(
          `已应用导入：新增 ${summary.adds ?? 0}、更新 ${summary.updates ?? 0}、删除 ${summary.removals ?? 0}`,
        );
        navigate('schedule', { replace: true });
      } catch (error) {
        handleError(error);
      }
      return;
    }
    if (action === 'cancel-import') {
      const preview = state.importPreview;
      try {
        if (preview) await repo.cancelImportBatch(preview.batch.id);
        state.importPreview = null;
        state.importResolutions = {};
        toast('已取消导入。');
        navigate('sources', { replace: true });
      } catch (error) {
        handleError(error);
      }
      return;
    }
    if (action === 'cycle-theme') {
      state.themeMode = saveThemeMode(nextThemeMode(state.themeMode));
      render();
      return;
    }
    if (action === 'prev-week' || action === 'next-week' || action === 'current-week') {
      const semester = currentSemester(state);
      if (!semester) return;
      const info = currentWeekInfo(semester, state.today);
      if (action === 'current-week') state.selectedWeek = info.week;
      else {
        const delta = action === 'prev-week' ? -1 : 1;
        state.selectedWeek = Math.min(
          Math.max((state.selectedWeek ?? info.week) + delta, 1),
          semester.totalWeeks,
        );
      }
      rememberSelectedWeek();
      render();
      return;
    }
    if (action === 'filter-source') {
      state.sourceFilter = target.dataset.source ?? 'all';
      render();
      return;
    }
    if (action === 'new-course') {
      openCourseEditor(null, state.route);
      return;
    }
    if (action === 'open-course') {
      showDialog({ type: 'course-detail', courseId: target.dataset.courseId });
      return;
    }
    if (action === 'open-day') {
      const dayIndex = Number(target.dataset.dayIndex);
      if (Number.isInteger(dayIndex) && dayIndex >= 0 && dayIndex < 7) {
        showDialog({ type: 'day-detail', dayIndex });
      }
      return;
    }
    if (action === 'edit-course') {
      const course = courseById(state, target.dataset.courseId);
      if (course) {
        state.dialog = null;
        openCourseEditor(course, state.route, { replace: true });
      }
      return;
    }
    if (action === 'add-meeting') {
      const form = root.querySelector('#course-form');
      if (form) readCourseForm(form);
      const semester = currentSemester(state);
      state.editor.meetings.push(newMeeting(semester));
      render();
      return;
    }
    if (action === 'remove-meeting') {
      const form = root.querySelector('#course-form');
      if (form) readCourseForm(form);
      const index = Number(target.dataset.index);
      if (state.editor.meetings.length > 1 && Number.isInteger(index)) {
        state.editor.meetings.splice(index, 1);
      }
      render();
      return;
    }
    if (action === 'close-dialog') {
      closeDialog();
      return;
    }
    if (action === 'request-delete-course') {
      showDialog({ type: 'confirm-delete-course', courseId: target.dataset.courseId });
      return;
    }
    if (action === 'request-hide-course') {
      showDialog({ type: 'confirm-hide-course', courseId: target.dataset.courseId });
      return;
    }
    if (action === 'confirm-delete-course') {
      await repo.deleteManualCourse(target.dataset.courseId);
      state.dialog = null;
      await syncData();
      toast('课程已删除。');
      navigate('schedule', { replace: true });
      return;
    }
    if (action === 'confirm-hide-course') {
      await repo.setCourseHidden(target.dataset.courseId, true);
      state.dialog = null;
      await syncData();
      toast('课程已隐藏。');
      navigate('schedule', { replace: true });
      return;
    }
    if (action === 'restore-course') {
      await repo.setCourseHidden(target.dataset.courseId, false);
      await syncData();
      toast('课程已恢复。');
      render();
      return;
    }
    if (action === 'new-semester') {
      openSemesterEditor(null, state.route);
      return;
    }
    if (action === 'edit-semester') {
      const semester = state.semesters.find((item) => item.id === target.dataset.semesterId);
      if (semester) openSemesterEditor(semester, state.route);
      return;
    }
    if (action === 'request-delete-semester') {
      showDialog({ type: 'confirm-delete-semester', semesterId: target.dataset.semesterId });
      return;
    }
    if (action === 'confirm-delete-semester') {
      await repo.deleteSemester(target.dataset.semesterId);
      state.dialog = null;
      await syncData();
      toast('学期已删除。');
      navigate('semesters', { replace: true });
    }
  }

  async function handleSubmit(event) {
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();
    if (form.dataset.form === 'course-form') await saveCourse(form);
    else if (form.dataset.form === 'semester-form') await saveSemester(form);
  }

  root.addEventListener('click', (event) => {
    handleClick(event).catch(handleError);
  });
  root.addEventListener('submit', (event) => {
    handleSubmit(event).catch(handleError);
  });
  root.addEventListener('change', (event) => {
    const notifications = event.target.closest('input[data-setting="notifications"]');
    if (notifications) {
      state.notificationsEnabled = notifications.checked;
      repo.setSetting('notificationsEnabled', state.notificationsEnabled).catch(handleError);
      render();
      if (state.notificationsEnabled) {
        (async () => {
          if (notificationService && state.notificationPermission !== true) {
            const status = await notificationService.requestPermission().catch(() => null);
            if (status) state.notificationPermission = status.notificationsEnabled === true;
          }
          await refreshNativeStatus();
          await syncNotificationPlanNow();
          if (state.route === 'settings') render();
          if (state.notificationsEnabled && state.notificationPermission !== true) {
            showAttention({
              title: '通知权限',
              message: '系统通知权限未开启，课程通知不会显示。请前往“系统通知设置”开启。',
            });
          }
        })().catch(handleError);
      } else {
        scheduleNotificationSync();
        refreshNativeStatus()
          .then(() => {
            if (state.route === 'settings' && !state.sourceLogin) render();
          })
          .catch(() => {});
      }
      return;
    }
    const keepAlive = event.target.closest('input[data-setting="keep-alive"]');
    if (keepAlive) {
      state.keepAliveEnabled = keepAlive.checked;
      repo.setSetting('keepAliveEnabled', state.keepAliveEnabled).catch(handleError);
      if (keepAliveService) {
        keepAliveService
          .setEnabled(state.keepAliveEnabled)
          .then((status) => {
            state.keepAliveStatus = status;
            if (state.route === 'settings') render();
          })
          .catch(handleError);
      }
      render();
      return;
    }
    const autoRefresh = event.target.closest('input[data-setting="auto-refresh"]');
    if (autoRefresh) {
      state.autoRefreshEnabled = autoRefresh.checked;
      startAutoRefreshTimer();
      repo.setSetting('autoRefreshEnabled', state.autoRefreshEnabled).catch(handleError);
      render();
      if (state.autoRefreshEnabled) {
        window.setTimeout(() => refreshCurrentWeek({ manual: false }).catch(() => {}), 0);
      }
      return;
    }
    const input = event.target.closest('input[name="themeMode"]');
    if (!input) return;
    state.themeMode = saveThemeMode(input.value);
    render();
  });

  function handlePopState(event) {
    const historyStateValue = event.state;
    const previousDialog = state.dialog;
    if (!historyStateValue?.foxclass) {
      if (previousDialog?.type === 'import-preview') discardImportPreview();
      state.route = 'schedule';
      state.dialog = null;
      state.notice = null;
      render();
      return;
    }
    state.route = historyStateValue.route || 'schedule';
    state.dialog = historyStateValue.dialog ?? null;
    if (previousDialog?.type === 'import-preview' && state.dialog?.type !== 'import-preview') {
      discardImportPreview();
    }
    state.notice = null;
    if (
      state.route === 'semester-editor' &&
      state.semesterForm?.mode === 'edit' &&
      !state.semesters.some((semester) => semester.id === state.semesterForm.id)
    ) {
      state.route = 'semesters';
      state.dialog = null;
      writeHistory({ replace: true });
    }
    if (
      state.route === 'course-editor' &&
      state.editor?.mode === 'edit' &&
      !courseById(state, state.editor.courseId)
    ) {
      state.route = 'schedule';
      state.dialog = null;
      writeHistory({ replace: true });
    }
    if (state.route === 'semester-editor' && !state.semesterForm) {
      state.route = 'semesters';
      writeHistory({ replace: true });
    }
    if (state.route === 'course-editor' && !state.editor) {
      state.route = 'schedule';
      writeHistory({ replace: true });
    }
    render();
    if (state.route === 'sources') refreshSourceStatuses().catch(() => {});
    if (state.route === 'settings') {
      refreshNativeStatus()
        .then(() => {
          if (state.route === 'settings' && !state.sourceLogin) render();
        })
        .catch(() => {});
    }
  }

  async function boot() {
    applyTheme(state.themeMode);
    try {
      state.autoRefreshEnabled = (await repo.getSetting('autoRefreshEnabled', true)) !== false;
      state.lastRefreshAt = await repo.getSetting('lastRefreshAt', null);
      state.lastRefreshError = (await repo.getSetting('lastRefreshError', '')) || null;
      state.notificationsEnabled = (await repo.getSetting('notificationsEnabled', true)) !== false;
      state.keepAliveEnabled = (await repo.getSetting('keepAliveEnabled', false)) === true;
      const savedWeeks = await repo.getSetting('viewWeekBySemester', {});
      state.viewWeekBySemester =
        savedWeeks && typeof savedWeeks === 'object' && !Array.isArray(savedWeeks) ? savedWeeks : {};
    } catch {
      // Non-sensitive sync settings are optional at boot.
    }
    await syncData();
    await loadSourceCapabilities();
    await refreshNativeStatus();
    if (notificationService && state.notificationsEnabled && state.notificationPermission === false) {
      const asked = await repo.getSetting('notificationPermissionAsked', false).catch(() => false);
      if (!asked) {
        await repo.setSetting('notificationPermissionAsked', true).catch(() => {});
        const status = await notificationService.requestPermission().catch(() => null);
        if (status) state.notificationPermission = status.notificationsEnabled === true;
        await refreshNativeStatus();
        scheduleNotificationSync();
      }
    }
    if (keepAliveService) {
      keepAliveService
        .setEnabled(state.keepAliveEnabled)
        .then((status) => {
          state.keepAliveStatus = status;
          if (state.route === 'settings') render();
        })
        .catch(() => {});
    }
    if (notificationService) {
      notificationService
        .addListener('notificationOpened', () => {
          handleNotificationOpened().catch(() => {});
        })
        .catch(() => {});
    }
    writeHistory({ replace: true });
    window.addEventListener('popstate', handlePopState);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      handleNotificationOpened().catch(() => {});
      const before = JSON.stringify({
        permission: state.notificationPermission,
        keep: state.keepAliveStatus,
        plan: state.notificationPlanStatus,
      });
      refreshNativeStatus()
        .then(() => {
          const after = JSON.stringify({
            permission: state.notificationPermission,
            keep: state.keepAliveStatus,
            plan: state.notificationPlanStatus,
          });
          if (before !== after && state.route === 'settings' && !state.sourceLogin) render();
        })
        .catch(() => {});
    });
    render();
    await handleNotificationOpened();
    scheduleNotificationSync();
    startAutoRefreshTimer();
    window.setTimeout(() => autoRefreshIfPossible(), 700);
    window.setInterval(() => {
      const nextToday = localDateString();
      applyTheme(state.themeMode);
      if (nextToday !== state.today) {
        syncData()
          .then(() => render())
          .catch(handleError);
      }
    }, 60000);
  }

  const bootPromise = boot();
  return {
    state,
    boot: bootPromise,
    mode,
    refresh: async () => {
      await syncData();
      render();
    },
    refreshCurrentWeek,
    navigate,
  };
}
