import { parsePeriodTime } from '../domain/models.js';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

function positiveInteger(value) {
  if (typeof value === 'number') return Number.isInteger(value) && value > 0 ? value : null;
  const raw = String(value ?? '').trim();
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return parsed > 0 ? parsed : null;
}

function parseIsoDate(value) {
  const raw = String(value ?? '').trim();
  if (!ISO_DATE.test(raw)) return null;
  const [year, month, day] = raw.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function formatUtcDate(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function validMonday(value) {
  const date = parseIsoDate(value);
  if (!date || date.getUTCDay() !== 1) return null;
  return formatUtcDate(date);
}

export function mondayForCurrentWeek(today, currentWeek) {
  const week = positiveInteger(currentWeek);
  const date = parseIsoDate(today);
  if (!week || !date) return null;
  const day = date.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  const monday = new Date(date.getTime() + offset * DAY_MS);
  monday.setUTCDate(monday.getUTCDate() - (week - 1) * 7);
  return formatUtcDate(monday);
}

function normalizeLessonTimes(values) {
  if (!Array.isArray(values)) return [];
  return values.map((value) => {
    if (typeof value !== 'string') return '';
    const raw = value.trim();
    return parsePeriodTime(raw) ? raw : '';
  });
}

/**
 * Read source-provided semester metadata. When only the current week is known,
 * derive week 1 Monday from today's date so the user never has to type values
 * the API already returned.
 */
export function sourceSemesterInfo(meta, { today = null } = {}) {
  const hint = meta?.semesterHint ?? {};
  const week = meta?.week ?? {};
  const startDate = validMonday(hint.startDate) ?? mondayForCurrentWeek(today, week.current);
  const totalWeeks = positiveInteger(hint.totalWeeks) ?? positiveInteger(week.max);
  const name =
    typeof hint.name === 'string' && hint.name.trim() !== '' ? hint.name.trim() : null;
  const lessonTimes = normalizeLessonTimes(meta?.lessonTimes);
  return { name, startDate, totalWeeks, lessonTimes };
}

export function hasUsableLessonTimes(lessonTimes) {
  return Array.isArray(lessonTimes) && lessonTimes.some((value) => parsePeriodTime(value));
}

export function semesterPatchFromSource(info, existing) {
  const patch = {};
  if (info.startDate && existing?.startDate !== info.startDate) patch.startDate = info.startDate;
  if (info.totalWeeks && existing?.totalWeeks !== info.totalWeeks) patch.totalWeeks = info.totalWeeks;
  const existingTimes = Array.isArray(existing?.periodTimes) ? existing.periodTimes : [];
  if (hasUsableLessonTimes(existingTimes) === false && hasUsableLessonTimes(info.lessonTimes)) {
    patch.periodTimes = info.lessonTimes;
  }
  return patch;
}

export function newSemesterFromSource(info, { isCurrent = true } = {}) {
  return {
    name: info.name || '数据源学期',
    startDate: info.startDate,
    totalWeeks: info.totalWeeks,
    periodTimes: hasUsableLessonTimes(info.lessonTimes) ? info.lessonTimes : [],
    isCurrent,
  };
}
