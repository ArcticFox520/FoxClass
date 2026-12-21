import { OVERRIDABLE_FIELDS } from './models.js';

function sortMeetings(meetings) {
  if (!Array.isArray(meetings)) return [];
  return meetings
    .map((meeting) => ({
      dayOfWeek: meeting.dayOfWeek,
      startPeriod: meeting.startPeriod,
      span: meeting.span,
      startWeek: meeting.startWeek,
      endWeek: meeting.endWeek,
      weekParity: meeting.weekParity ?? 'all',
    }))
    .sort(
      (a, b) =>
        a.dayOfWeek - b.dayOfWeek ||
        a.startPeriod - b.startPeriod ||
        a.startWeek - b.startWeek ||
        a.span - b.span ||
        a.endWeek - b.endWeek ||
        String(a.weekParity).localeCompare(String(b.weekParity)),
    );
}

export function normalizeCourseSnapshot(course) {
  return {
    title: course?.title ?? null,
    teacher: course?.teacher ?? null,
    location: course?.location ?? null,
    colorKey: course?.colorKey ?? 'LAVENDER',
    notes: course?.notes ?? null,
    meetings: sortMeetings(course?.meetings),
  };
}

function isEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => isEqual(item, b[index]));
  }
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    if (keysA[i] !== keysB[i]) return false;
    if (!isEqual(a[keysA[i]], b[keysB[i]])) return false;
  }
  return true;
}

function overrideKey(courseId, fieldKey) {
  return `${courseId}\u0000${fieldKey}`;
}

export function planImport({ sourceId, semesterId, incomingCourses = [], sourceLinks = [], overrides = [] }) {
  const incomingByExternalId = new Map();
  for (const course of incomingCourses) {
    if (!course?.externalId) continue;
    incomingByExternalId.set(course.externalId, normalizeCourseSnapshot(course));
  }

  const overrideMap = new Map();
  for (const override of overrides) {
    if (!override?.courseId || !OVERRIDABLE_FIELDS.includes(override.fieldKey)) continue;
    overrideMap.set(overrideKey(override.courseId, override.fieldKey), override.value);
  }

  const links = sourceLinks.filter(
    (link) => link.sourceId === sourceId && link.semesterId === semesterId,
  );

  const plan = {
    sourceId,
    semesterId,
    adds: [],
    updates: [],
    removals: [],
    conflicts: [],
    skippedHidden: [],
    clearedOverrides: [],
    noops: [],
    summary: {
      adds: 0,
      updates: 0,
      removals: 0,
      conflicts: 0,
      skippedHidden: 0,
      clearedOverrides: 0,
    },
  };

  const seenExternalIds = new Set();

  for (const link of links) {
    if (link.sourceStatus === 'removed') continue;
    const incomingSnapshot = incomingByExternalId.get(link.externalId);
    if (!incomingSnapshot) continue;
    seenExternalIds.add(link.externalId);

    if (link.localStatus === 'hidden') {
      plan.skippedHidden.push({
        sourceLinkId: link.id,
        courseId: link.courseId,
        externalId: link.externalId,
      });
      continue;
    }

    const baseSnapshot = normalizeCourseSnapshot(link.sourceSnapshot);
    const fieldChanges = {};
    const linkConflicts = [];
    const linkCleared = [];
    let hasConflict = false;

    for (const field of OVERRIDABLE_FIELDS) {
      const baseValue = baseSnapshot[field];
      const incomingValue = incomingSnapshot[field];
      const incomingChanged = !isEqual(incomingValue, baseValue);
      const key = overrideKey(link.courseId, field);
      const hasOverride = overrideMap.has(key);

      if (hasOverride) {
        if (!incomingChanged) continue;
        const localValue = overrideMap.get(key);
        if (isEqual(localValue, incomingValue)) {
          linkCleared.push({
            sourceLinkId: link.id,
            courseId: link.courseId,
            fieldKey: field,
            incomingSnapshot,
          });
        } else {
          hasConflict = true;
          linkConflicts.push({
            sourceLinkId: link.id,
            courseId: link.courseId,
            externalId: link.externalId,
            type: 'field_changed_both',
            fieldKey: field,
            localValue,
            incomingValue,
          });
        }
        continue;
      }

      if (incomingChanged) {
        fieldChanges[field] = incomingValue;
      }
    }

    plan.conflicts.push(...linkConflicts);
    plan.clearedOverrides.push(...linkCleared);

    if (Object.keys(fieldChanges).length > 0) {
      plan.updates.push({
        sourceLinkId: link.id,
        courseId: link.courseId,
        externalId: link.externalId,
        fieldChanges,
        sourceSnapshotAfter: hasConflict ? null : incomingSnapshot,
      });
    } else if (linkConflicts.length === 0 && linkCleared.length === 0) {
      plan.noops.push({
        sourceLinkId: link.id,
        courseId: link.courseId,
        externalId: link.externalId,
      });
    }
  }

  for (const link of links) {
    if (link.sourceStatus === 'removed') continue;
    if (incomingByExternalId.has(link.externalId)) continue;

    if (link.localStatus === 'hidden') {
      plan.skippedHidden.push({
        sourceLinkId: link.id,
        courseId: link.courseId,
        externalId: link.externalId,
      });
      continue;
    }

    const overrideFields = overrides
      .filter((override) => override.courseId === link.courseId)
      .map((override) => override.fieldKey);
    if (overrideFields.length > 0) {
      plan.conflicts.push({
        sourceLinkId: link.id,
        courseId: link.courseId,
        externalId: link.externalId,
        type: 'source_removed_local_modified',
        fieldKey: null,
        localValue: { overriddenFields: overrideFields },
        incomingValue: null,
      });
    } else {
      plan.removals.push({
        sourceLinkId: link.id,
        courseId: link.courseId,
        externalId: link.externalId,
      });
    }
  }

  for (const [externalId, incomingSnapshot] of incomingByExternalId.entries()) {
    const linked = links.some((link) => link.externalId === externalId);
    if (linked) continue;
    plan.adds.push({
      externalId,
      sourceSnapshot: incomingSnapshot,
      fields: incomingSnapshot,
    });
  }

  plan.summary = {
    adds: plan.adds.length,
    updates: plan.updates.length,
    removals: plan.removals.length,
    conflicts: plan.conflicts.length,
    skippedHidden: plan.skippedHidden.length,
    clearedOverrides: plan.clearedOverrides.length,
  };
  return plan;
}
