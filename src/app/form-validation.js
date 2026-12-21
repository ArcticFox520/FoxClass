function text(value) {
  return String(value ?? '').trim();
}

function integerOrNull(value) {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  const raw = text(value);
  if (!/^\d+$/.test(raw)) return null;
  return Number(raw);
}

function isBlank(value) {
  return value === null || value === undefined || String(value).trim() === '';
}

/**
 * Validate all required fields for a source-login action. Missing fields are
 * returned together so the UI can mark every one before the user retries.
 */
export function validateSourceLogin({
  action,
  username,
  password,
  code,
  usernameLabel = '账号',
}) {
  const errors = {};
  if (!text(username)) errors.username = `请填写${usernameLabel}`;
  if (action === 'password') {
    if (!String(password ?? '')) errors.password = '请填写密码';
  } else if (action === 'sms') {
    if (!text(code)) errors.code = '请填写短信验证码';
  }
  return errors;
}

/**
 * Validate required course fields and every meeting field at once.
 * Optional text fields (teacher/location/notes) are intentionally not required.
 */
export function validateCourseForm({ title, meetings, totalWeeks }) {
  const errors = {};
  if (!text(title)) errors.title = '请填写课程标题';
  const list = Array.isArray(meetings) ? meetings : [];
  if (list.length === 0) errors.meetings = '请至少添加一条上课安排';
  list.forEach((meeting, index) => {
    const prefix = `上课安排 ${index + 1} 的`;
    const dayOfWeek = integerOrNull(meeting?.dayOfWeek);
    if (isBlank(meeting?.dayOfWeek)) {
      errors[`m.${index}.dayOfWeek`] = `请选择${prefix}星期`;
    } else if (dayOfWeek === null || dayOfWeek < 1 || dayOfWeek > 7) {
      errors[`m.${index}.dayOfWeek`] = `${prefix}星期必须是周一至周日`;
    }

    const startPeriod = integerOrNull(meeting?.startPeriod);
    if (isBlank(meeting?.startPeriod)) {
      errors[`m.${index}.startPeriod`] = `请填写${prefix}开始节次`;
    } else if (startPeriod === null || startPeriod < 1) {
      errors[`m.${index}.startPeriod`] = `${prefix}开始节次必须是大于等于 1 的整数`;
    }

    const span = integerOrNull(meeting?.span);
    if (isBlank(meeting?.span)) {
      errors[`m.${index}.span`] = `请填写${prefix}连续节数`;
    } else if (span === null || span < 1) {
      errors[`m.${index}.span`] = `${prefix}连续节数必须是大于等于 1 的整数`;
    }

    const startWeek = integerOrNull(meeting?.startWeek);
    if (isBlank(meeting?.startWeek)) {
      errors[`m.${index}.startWeek`] = `请填写${prefix}起始周`;
    } else if (startWeek === null || startWeek < 1) {
      errors[`m.${index}.startWeek`] = `${prefix}起始周必须是大于等于 1 的整数`;
    }

    const endWeek = integerOrNull(meeting?.endWeek);
    if (isBlank(meeting?.endWeek)) {
      errors[`m.${index}.endWeek`] = `请填写${prefix}结束周`;
    } else if (endWeek === null || endWeek < 1) {
      errors[`m.${index}.endWeek`] = `${prefix}结束周必须是大于等于 1 的整数`;
    }

    if (startWeek !== null && endWeek !== null && endWeek < startWeek) {
      errors[`m.${index}.endWeek`] = `${prefix}结束周不能早于起始周`;
    } else if (
      endWeek !== null &&
      Number.isInteger(totalWeeks) &&
      totalWeeks > 0 &&
      endWeek > totalWeeks
    ) {
      errors[`m.${index}.endWeek`] = `${prefix}结束周不能超过本学期总周数（${totalWeeks}）`;
    }

    if (startWeek !== null && Number.isInteger(totalWeeks) && totalWeeks > 0 && startWeek > totalWeeks) {
      errors[`m.${index}.startWeek`] = `${prefix}起始周不能超过本学期总周数（${totalWeeks}）`;
    }

    if (!['all', 'odd', 'even'].includes(meeting?.weekParity ?? 'all')) {
      errors[`m.${index}.weekParity`] = `${prefix}周次模式不正确`;
    }
  });
  return errors;
}

/**
 * Validate required semester fields together. `startDate` is optional only when
 * the caller has already obtained it from a source; the UI passes the form value.
 */
export function validateSemesterForm({ name, startDate, totalWeeks }) {
  const errors = {};
  if (!text(name)) errors.name = '请填写学期名称';
  const dateText = text(startDate);
  if (!dateText) {
    errors.startDate = '请选择第 1 周周一';
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText) || Number.isNaN(Date.parse(`${dateText}T00:00:00Z`))) {
    errors.startDate = '第 1 周周一的日期格式不正确';
  } else {
    const date = new Date(`${dateText}T00:00:00Z`);
    const [year, month, day] = dateText.split('-').map(Number);
    const valid =
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day;
    if (!valid) errors.startDate = '第 1 周周一是无效日期';
    else if (date.getUTCDay() !== 1) errors.startDate = '第 1 周周一必须是周一';
  }
  if (isBlank(totalWeeks)) {
    errors.totalWeeks = '请填写总周数';
  } else if (integerOrNull(totalWeeks) === null || integerOrNull(totalWeeks) < 1) {
    errors.totalWeeks = '总周数必须是大于等于 1 的整数';
  }
  return errors;
}
