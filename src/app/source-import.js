import { ErrorCode, FoxError } from '../domain/errors.js';

function pickFields(source, keys) {
  if (!source || typeof source !== 'object') return null;
  const result = {};
  for (const key of keys) {
    if (source[key] !== undefined) result[key] = source[key];
  }
  return result;
}

export function validateSourceSnapshot(snapshot, expectedSourceId = null) {
  if (!snapshot || typeof snapshot !== 'object') {
    throw new FoxError(ErrorCode.COURSE_FETCH_FAILED, '来源返回的课表数据格式异常');
  }
  if (expectedSourceId && snapshot.sourceId !== expectedSourceId) {
    throw new FoxError(ErrorCode.VALIDATION, '来源快照与数据源不匹配');
  }
  if (!Array.isArray(snapshot.courses)) {
    throw new FoxError(ErrorCode.COURSE_FETCH_FAILED, '来源课表缺少课程列表');
  }
  for (const [index, course] of snapshot.courses.entries()) {
    if (
      !course ||
      typeof course !== 'object' ||
      typeof course.externalId !== 'string' ||
      course.externalId.trim() === '' ||
      typeof course.title !== 'string' ||
      course.title.trim() === '' ||
      !Array.isArray(course.meetings)
    ) {
      throw new FoxError(
        ErrorCode.COURSE_FETCH_FAILED,
        `来源课程数据无效（第 ${index + 1} 条）`,
      );
    }
  }
  return snapshot;
}

export function sourceMetaFromSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const warnings = Array.isArray(snapshot.warnings)
    ? snapshot.warnings
        .filter((warning) => warning && typeof warning === 'object')
        .map((warning) => {
          const item = {
            code: warning.code ?? 'UNKNOWN',
            count: Number(warning.count ?? 0),
          };
          if (typeof warning.message === 'string' && warning.message.trim() !== '') {
            item.message = warning.message;
          }
          return item;
        })
    : [];
  return {
    semesterHint: pickFields(snapshot.semesterHint, ['name', 'startDate', 'totalWeeks']),
    capturedAt: snapshot.capturedAt ?? null,
    week: pickFields(snapshot.week, ['viewed', 'current', 'max']),
    lessonTimes: Array.isArray(snapshot.lessonTimes)
      ? snapshot.lessonTimes.filter((item) => typeof item === 'string')
      : [],
    warnings,
  };
}
