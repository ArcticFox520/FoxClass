import { ErrorCode, FoxError } from './errors.js';

export const COURSE_COLORS = Object.freeze([
  'LAVENDER',
  'MINT',
  'PEACH',
  'SKY',
  'SAND',
  'ROSE',
  'TEAL',
  'OLIVE',
]);

export const WEEK_PARITIES = Object.freeze(['all', 'odd', 'even']);

export const OVERRIDABLE_FIELDS = Object.freeze([
  'title',
  'teacher',
  'location',
  'colorKey',
  'notes',
  'meetings',
]);

const DAY_MS = 86400000;

function invalid(message) {
  return new FoxError(ErrorCode.VALIDATION, message);
}

function requireNonEmptyString(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalid(`${field} must be a non-empty string`);
  }
  return value;
}

function requireInteger(value, field, minimum = Number.MIN_SAFE_INTEGER) {
  if (!Number.isInteger(value) || value < minimum) {
    throw invalid(`${field} must be an integer >= ${minimum}`);
  }
  return value;
}

export function parseDateUTC(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw invalid('Invalid date');
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw invalid('Date must use YYYY-MM-DD');
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw invalid(`Invalid date: ${value}`);
  }
  return date;
}

export function formatDateUTC(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parsePeriodTime(value) {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (raw === '') return null;
  const parts = raw.split(/\s*[-~—–]\s*/);
  if (parts.length !== 2) return null;
  const [start, end] = parts;
  if (!/^\d{1,2}:\d{2}$/.test(start) || !/^\d{1,2}:\d{2}$/.test(end)) return null;

  const parseMinutes = (clock) => {
    const [hourText, minuteText] = clock.split(':');
    const hour = Number(hourText);
    const minute = Number(minuteText);
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return hour * 60 + minute;
  };
  const startMinutes = parseMinutes(start);
  const endMinutes = parseMinutes(end);
  if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) return null;
  return { raw, start, end, startMinutes, endMinutes };
}

export function parsePeriodTimes(lines) {
  if (!Array.isArray(lines)) return [];
  return lines.map((line) => parsePeriodTime(line));
}

export function createSemester(input) {
  const id = requireNonEmptyString(input?.id, 'id');
  const name = requireNonEmptyString(input?.name, 'name');
  const startDate = formatDateUTC(parseDateUTC(input?.startDate));
  const start = parseDateUTC(startDate);
  if (start.getUTCDay() !== 1) {
    throw invalid('startDate must be a Monday (week 1 start)');
  }
  const totalWeeks = requireInteger(input?.totalWeeks, 'totalWeeks', 1);
  const periodTimes = Array.isArray(input?.periodTimes) ? [...input.periodTimes] : [];
  return {
    id,
    name,
    startDate,
    totalWeeks,
    periodTimes,
    isCurrent: input?.isCurrent === true,
    createdAt: input?.createdAt ?? 0,
    updatedAt: input?.updatedAt ?? 0,
  };
}

export function currentWeekInfo(semester, date) {
  const start = parseDateUTC(semester.startDate);
  const current = parseDateUTC(date);
  const diffDays = Math.floor((current.getTime() - start.getTime()) / DAY_MS);
  const rawWeek = Math.floor(diffDays / 7) + 1;
  const status = rawWeek < 1 ? 'before' : rawWeek > semester.totalWeeks ? 'after' : 'current';
  const week = Math.min(Math.max(rawWeek, 1), semester.totalWeeks);
  return { week, rawWeek, status, inRange: status === 'current' };
}

export function weekRange(semester, week) {
  if (!Number.isInteger(week) || week < 1 || week > semester.totalWeeks) {
    throw invalid(`week must be an integer within 1..${semester.totalWeeks}`);
  }
  const start = parseDateUTC(semester.startDate);
  const startMs = start.getTime() + (week - 1) * 7 * DAY_MS;
  return {
    startDate: formatDateUTC(new Date(startMs)),
    endDate: formatDateUTC(new Date(startMs + 6 * DAY_MS)),
  };
}

export function meetingOccursInWeek(meeting, week) {
  if (!Number.isInteger(week) || week < 1) return false;
  if (week < meeting.startWeek || week > meeting.endWeek) return false;
  if (meeting.weekParity === 'odd') return week % 2 === 1;
  if (meeting.weekParity === 'even') return week % 2 === 0;
  return true;
}

export function createMeeting(input) {
  const id = requireNonEmptyString(input?.id, 'id');
  const dayOfWeek = requireInteger(input?.dayOfWeek, 'dayOfWeek', 1);
  if (dayOfWeek > 7) throw invalid('dayOfWeek must be within 1..7');
  const startPeriod = requireInteger(input?.startPeriod, 'startPeriod', 1);
  const span = requireInteger(input?.span, 'span', 1);
  const startWeek = requireInteger(input?.startWeek, 'startWeek', 1);
  const endWeek = requireInteger(input?.endWeek, 'endWeek', startWeek);
  const weekParity = input?.weekParity ?? 'all';
  if (!WEEK_PARITIES.includes(weekParity)) {
    throw invalid(`weekParity must be one of ${WEEK_PARITIES.join(', ')}`);
  }
  return { id, dayOfWeek, startPeriod, span, startWeek, endWeek, weekParity };
}

export function createCourse(input) {
  const id = requireNonEmptyString(input?.id, 'id');
  const semesterId = requireNonEmptyString(input?.semesterId, 'semesterId');
  const title = requireNonEmptyString(input?.title, 'title');
  const origin = input?.origin ?? 'manual';
  if (!['manual', 'imported'].includes(origin)) {
    throw invalid('origin must be manual or imported');
  }
  const colorKey = input?.colorKey ?? COURSE_COLORS[0];
  if (!COURSE_COLORS.includes(colorKey)) {
    throw invalid(`Unknown colorKey: ${colorKey}`);
  }
  const localStatus = input?.localStatus ?? 'visible';
  if (!['visible', 'hidden'].includes(localStatus)) {
    throw invalid('localStatus must be visible or hidden');
  }
  if (!Array.isArray(input?.meetings ?? [])) {
    throw invalid('meetings must be an array');
  }
  return {
    id,
    semesterId,
    title,
    teacher: input?.teacher ?? null,
    location: input?.location ?? null,
    colorKey,
    notes: input?.notes ?? null,
    origin,
    localStatus,
    sourceId: input?.sourceId ?? (origin === 'manual' ? 'manual' : null),
    meetings: (input?.meetings ?? []).map(createMeeting),
    createdAt: input?.createdAt ?? 0,
    updatedAt: input?.updatedAt ?? 0,
  };
}
