import {
  createCourse,
  createMeeting,
  createSemester,
  meetingOccursInWeek,
  OVERRIDABLE_FIELDS,
} from '../domain/models.js';
import { normalizeCourseSnapshot, planImport } from '../domain/conflict.js';
import { ErrorCode, FoxError } from '../domain/errors.js';

const FIELD_COLUMNS = {
  title: 'title',
  teacher: 'teacher',
  location: 'location',
  colorKey: 'color_key',
  notes: 'notes',
};

function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function mapSemester(row) {
  return createSemester({
    id: row.id,
    name: row.name,
    startDate: row.start_date,
    totalWeeks: Number(row.total_weeks),
    periodTimes: parseJson(row.period_times_json, []),
    isCurrent: Number(row.is_current) === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function mapMeeting(row) {
  return {
    id: row.id,
    dayOfWeek: Number(row.day_of_week),
    startPeriod: Number(row.start_period),
    span: Number(row.span),
    startWeek: Number(row.start_week),
    endWeek: Number(row.end_week),
    weekParity: row.week_parity,
  };
}

function mapCourse(row, meetingRows) {
  return {
    id: row.id,
    semesterId: row.semester_id,
    title: row.title,
    teacher: row.teacher,
    location: row.location,
    colorKey: row.color_key,
    notes: row.notes,
    origin: row.origin,
    localStatus: row.local_status,
    meetings: meetingRows.map(mapMeeting),
    sourceId: row.source_id ?? (row.origin === 'manual' ? 'manual' : null),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSourceLink(row) {
  return {
    id: row.id,
    courseId: row.course_id,
    sourceId: row.source_id,
    externalId: row.external_id,
    semesterId: row.semester_id,
    sourceSnapshot: parseJson(row.source_snapshot_json, {}),
    sourceStatus: row.source_status,
    localStatus: row.local_status,
    lastImportBatchId: row.last_import_batch_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function defaultIdGenerator() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function resolutionFrom(resolutions, conflictId) {
  if (Array.isArray(resolutions)) {
    const match = resolutions.find((item) => item?.conflictId === conflictId || item?.id === conflictId);
    return match?.resolution;
  }
  return resolutions?.[conflictId];
}

export class FoxClassRepository {
  constructor({ driver, now = () => Date.now(), idGenerator = defaultIdGenerator }) {
    if (!driver) throw new TypeError('driver is required');
    this.driver = driver;
    this.now = now;
    this.idGenerator = idGenerator;
    this._txDepth = 0;
  }

  async transaction(fn) {
    if (this._txDepth > 0) {
      this._txDepth += 1;
      try {
        return await fn();
      } finally {
        this._txDepth -= 1;
      }
    }
    await this.driver.beginTransaction();
    this._txDepth = 1;
    try {
      const result = await fn();
      await this.driver.commitTransaction();
      return result;
    } catch (error) {
      try {
        await this.driver.rollbackTransaction();
      } catch {
        // Preserve the original transaction error.
      }
      throw error;
    } finally {
      this._txDepth = 0;
    }
  }

  // --- semesters -----------------------------------------------------------

  async listSemesters() {
    const rows = await this.driver.query(
      'SELECT * FROM semesters ORDER BY is_current DESC, start_date DESC, id',
    );
    return rows.map(mapSemester);
  }

  async getSemester(id) {
    const rows = await this.driver.query('SELECT * FROM semesters WHERE id = ?', [id]);
    return rows.length ? mapSemester(rows[0]) : null;
  }

  async createSemester(input) {
    const now = this.now();
    const semester = createSemester({
      ...input,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    });
    return this.transaction(async () => {
      if (semester.isCurrent) {
        await this.driver.run('UPDATE semesters SET is_current = 0 WHERE is_current = 1');
      }
      await this.driver.run(
        `INSERT INTO semesters
          (id, name, start_date, total_weeks, period_times_json, is_current, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          semester.id,
          semester.name,
          semester.startDate,
          semester.totalWeeks,
          JSON.stringify(semester.periodTimes),
          semester.isCurrent ? 1 : 0,
          semester.createdAt,
          semester.updatedAt,
        ],
      );
      return this.getSemester(semester.id);
    });
  }

  async updateSemester(id, patch = {}) {
    const existing = await this.getSemester(id);
    if (!existing) throw new FoxError(ErrorCode.VALIDATION, 'Semester not found');
    const now = this.now();
    const merged = createSemester({
      ...existing,
      ...patch,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: now,
    });
    return this.transaction(async () => {
      if (merged.isCurrent) {
        await this.driver.run('UPDATE semesters SET is_current = 0 WHERE is_current = 1 AND id <> ?', [
          id,
        ]);
      }
      await this.driver.run(
        `UPDATE semesters
         SET name = ?, start_date = ?, total_weeks = ?, period_times_json = ?, is_current = ?, updated_at = ?
         WHERE id = ?`,
        [
          merged.name,
          merged.startDate,
          merged.totalWeeks,
          JSON.stringify(merged.periodTimes),
          merged.isCurrent ? 1 : 0,
          merged.updatedAt,
          id,
        ],
      );
      return this.getSemester(id);
    });
  }

  async setCurrentSemester(id) {
    return this.transaction(async () => {
      const existing = await this.getSemester(id);
      if (!existing) throw new FoxError(ErrorCode.VALIDATION, 'Semester not found');
      const now = this.now();
      await this.driver.run('UPDATE semesters SET is_current = 0 WHERE is_current = 1');
      await this.driver.run(
        'UPDATE semesters SET is_current = 1, updated_at = ? WHERE id = ?',
        [now, id],
      );
      return this.getSemester(id);
    });
  }

  async deleteSemester(id) {
    const result = await this.driver.run('DELETE FROM semesters WHERE id = ?', [id]);
    return result.changes > 0;
  }

  // --- courses -------------------------------------------------------------

  _prepareCourse(input, now) {
    const meetings = (input.meetings ?? []).map((meeting) =>
      createMeeting({
        ...meeting,
        id: meeting.id || this.idGenerator(),
      }),
    );
    return createCourse({
      id: input.id || this.idGenerator(),
      semesterId: input.semesterId,
      title: input.title,
      teacher: input.teacher ?? null,
      location: input.location ?? null,
      colorKey: input.colorKey ?? 'LAVENDER',
      notes: input.notes ?? null,
      origin: input.origin ?? 'manual',
      localStatus: input.localStatus ?? 'visible',
      meetings,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    });
  }

  async _insertCourse(course) {
    await this.driver.run(
      `INSERT INTO courses
        (id, semester_id, title, teacher, location, color_key, notes, origin, local_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        course.id,
        course.semesterId,
        course.title,
        course.teacher,
        course.location,
        course.colorKey,
        course.notes,
        course.origin,
        course.localStatus,
        course.createdAt,
        course.updatedAt,
      ],
    );
    await this._insertMeetings(course.id, course.meetings);
  }

  async _insertMeetings(courseId, meetings) {
    for (const meeting of meetings) {
      await this.driver.run(
        `INSERT INTO course_meetings
          (id, course_id, day_of_week, start_period, span, start_week, end_week, week_parity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          meeting.id,
          courseId,
          meeting.dayOfWeek,
          meeting.startPeriod,
          meeting.span,
          meeting.startWeek,
          meeting.endWeek,
          meeting.weekParity,
        ],
      );
    }
  }

  async _replaceMeetings(courseId, meetings) {
    await this.driver.run('DELETE FROM course_meetings WHERE course_id = ?', [courseId]);
    await this._insertMeetings(courseId, meetings);
  }

  async _meetingsForCourse(courseId) {
    return this.driver.query(
      'SELECT * FROM course_meetings WHERE course_id = ? ORDER BY day_of_week, start_period, id',
      [courseId],
    );
  }

  async _applyFieldChanges(courseId, fieldChanges, now) {
    const assignments = [];
    const params = [];
    let meetingsChanged = false;
    for (const [fieldKey, rawValue] of Object.entries(fieldChanges ?? {})) {
      if (!OVERRIDABLE_FIELDS.includes(fieldKey)) continue;
      if (fieldKey === 'meetings') {
        const normalized = (rawValue ?? []).map((meeting) =>
          createMeeting({ ...meeting, id: meeting.id || this.idGenerator() }),
        );
        await this._replaceMeetings(courseId, normalized);
        meetingsChanged = true;
      } else {
        assignments.push(`${FIELD_COLUMNS[fieldKey]} = ?`);
        params.push(rawValue ?? null);
      }
    }
    if (assignments.length > 0 || meetingsChanged) {
      assignments.push('updated_at = ?');
      params.push(now, courseId);
      await this.driver.run(`UPDATE courses SET ${assignments.join(', ')} WHERE id = ?`, params);
    }
  }

  async listCourses(semesterId, { includeHidden = false, sourceId = null } = {}) {
    const rows = await this.driver.query(
      `SELECT c.*, sl.source_id AS source_id
       FROM courses c
       LEFT JOIN source_links sl ON sl.course_id = c.id
       WHERE c.semester_id = ?
       ORDER BY c.created_at, c.id`,
      [semesterId],
    );
    const courses = [];
    for (const row of rows) {
      if (!includeHidden && row.local_status === 'hidden') continue;
      if (sourceId === 'manual' && row.origin !== 'manual') continue;
      if (sourceId && sourceId !== 'manual' && row.source_id !== sourceId) continue;
      const meetings = await this._meetingsForCourse(row.id);
      courses.push(mapCourse(row, meetings));
    }
    return courses;
  }

  async getCourse(id) {
    const rows = await this.driver.query(
      `SELECT c.*, sl.source_id AS source_id
       FROM courses c
       LEFT JOIN source_links sl ON sl.course_id = c.id
       WHERE c.id = ?`,
      [id],
    );
    if (!rows.length) return null;
    const meetings = await this._meetingsForCourse(id);
    return mapCourse(rows[0], meetings);
  }

  async createManualCourse(input) {
    const semester = await this.getSemester(input?.semesterId);
    if (!semester) throw new FoxError(ErrorCode.VALIDATION, 'Semester not found');
    const now = this.now();
    const course = this._prepareCourse(
      { ...input, id: input?.id, origin: 'manual', localStatus: 'visible' },
      now,
    );
    return this.transaction(async () => {
      await this._insertCourse(course);
      return this.getCourse(course.id);
    });
  }

  async updateManualCourse(id, patch = {}) {
    const existing = await this.getCourse(id);
    if (!existing) throw new FoxError(ErrorCode.VALIDATION, 'Course not found');
    if (existing.origin !== 'manual') {
      throw new FoxError(ErrorCode.VALIDATION, 'Only manual courses can be edited directly');
    }
    const now = this.now();
    const merged = this._prepareCourse(
      {
        ...existing,
        ...patch,
        id: existing.id,
        semesterId: existing.semesterId,
        origin: 'manual',
        localStatus: 'visible',
        meetings: patch.meetings ?? existing.meetings,
        createdAt: existing.createdAt,
        updatedAt: now,
      },
      now,
    );
    return this.transaction(async () => {
      await this.driver.run(
        `UPDATE courses
         SET title = ?, teacher = ?, location = ?, color_key = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
        [
          merged.title,
          merged.teacher,
          merged.location,
          merged.colorKey,
          merged.notes,
          merged.updatedAt,
          id,
        ],
      );
      await this._replaceMeetings(id, merged.meetings);
      return this.getCourse(id);
    });
  }

  async deleteManualCourse(id) {
    const existing = await this.getCourse(id);
    if (!existing) return false;
    if (existing.origin !== 'manual') {
      throw new FoxError(ErrorCode.VALIDATION, 'Only manual courses can be deleted directly');
    }
    const result = await this.driver.run('DELETE FROM courses WHERE id = ?', [id]);
    return result.changes > 0;
  }

  async listOverrides(courseId) {
    const rows = await this.driver.query(
      'SELECT course_id, field_key, value_json FROM course_overrides WHERE course_id = ? ORDER BY field_key',
      [courseId],
    );
    return rows.map((row) => ({
      courseId: row.course_id,
      fieldKey: row.field_key,
      value: parseJson(row.value_json, null),
    }));
  }

  async setCourseOverride(courseId, fieldKey, value) {
    const course = await this.getCourse(courseId);
    if (!course) throw new FoxError(ErrorCode.VALIDATION, 'Course not found');
    if (course.origin !== 'imported') {
      throw new FoxError(ErrorCode.VALIDATION, 'Manual courses do not use source overrides');
    }
    if (!OVERRIDABLE_FIELDS.includes(fieldKey)) {
      throw new FoxError(ErrorCode.VALIDATION, `Unsupported override field: ${fieldKey}`);
    }
    let storedValue = value;
    if (fieldKey === 'meetings') {
      storedValue = (value ?? []).map((meeting) =>
        createMeeting({ ...meeting, id: meeting.id || this.idGenerator() }),
      );
    }
    if (fieldKey === 'title' && (typeof value !== 'string' || value.trim() === '')) {
      throw new FoxError(ErrorCode.VALIDATION, 'title must be a non-empty string');
    }
    const now = this.now();
    return this.transaction(async () => {
      await this.driver.run(
        `INSERT INTO course_overrides (course_id, field_key, value_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(course_id, field_key)
         DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        [courseId, fieldKey, JSON.stringify(storedValue), now],
      );
      await this._applyFieldChanges(courseId, { [fieldKey]: storedValue }, now);
      return this.getCourse(courseId);
    });
  }

  async removeCourseOverride(courseId, fieldKey) {
    await this.driver.run(
      'DELETE FROM course_overrides WHERE course_id = ? AND field_key = ?',
      [courseId, fieldKey],
    );
  }

  async setCourseHidden(courseId, hidden) {
    const course = await this.getCourse(courseId);
    if (!course) throw new FoxError(ErrorCode.VALIDATION, 'Course not found');
    if (course.origin !== 'imported') {
      throw new FoxError(ErrorCode.VALIDATION, 'Manual courses cannot be hidden as a tombstone');
    }
    const now = this.now();
    const status = hidden ? 'hidden' : 'visible';
    return this.transaction(async () => {
      await this.driver.run(
        'UPDATE courses SET local_status = ?, updated_at = ? WHERE id = ?',
        [status, now, courseId],
      );
      await this.driver.run(
        'UPDATE source_links SET local_status = ?, updated_at = ? WHERE course_id = ?',
        [status, now, courseId],
      );
      return this.getCourse(courseId);
    });
  }

  // --- import --------------------------------------------------------------

  async listSourceLinks(semesterId, sourceId = null) {
    const rows = sourceId
      ? await this.driver.query(
          'SELECT * FROM source_links WHERE semester_id = ? AND source_id = ? ORDER BY id',
          [semesterId, sourceId],
        )
      : await this.driver.query(
          'SELECT * FROM source_links WHERE semester_id = ? ORDER BY id',
          [semesterId],
        );
    return rows.map(mapSourceLink);
  }

  async _overridesForSource(semesterId, sourceId) {
    const rows = await this.driver.query(
      `SELECT o.course_id, o.field_key, o.value_json
       FROM course_overrides o
       JOIN source_links sl ON sl.course_id = o.course_id
       WHERE sl.semester_id = ? AND sl.source_id = ?`,
      [semesterId, sourceId],
    );
    return rows.map((row) => ({
      courseId: row.course_id,
      fieldKey: row.field_key,
      value: parseJson(row.value_json, null),
    }));
  }

  async previewImport({ sourceId, semesterId, incomingCourses = [], sourceMeta = null }) {
    const semester = await this.getSemester(semesterId);
    if (!semester) throw new FoxError(ErrorCode.VALIDATION, 'Semester not found');
    const sourceLinks = await this.listSourceLinks(semesterId, sourceId);
    const overrides = await this._overridesForSource(semesterId, sourceId);
    const plan = planImport({
      sourceId,
      semesterId,
      incomingCourses,
      sourceLinks,
      overrides,
    });
    const incomingByExternalId = new Map(
      incomingCourses.filter((course) => course?.externalId).map((course) => [course.externalId, course]),
    );
    for (const conflict of plan.conflicts) {
      conflict.conflictId = this.idGenerator();
      if (conflict.type === 'field_changed_both') {
        const incoming = incomingByExternalId.get(conflict.externalId);
        conflict.incomingSnapshot = incoming ? normalizeCourseSnapshot(incoming) : null;
      }
    }
    const now = this.now();
    const batchId = this.idGenerator();
    return this.transaction(async () => {
      await this.driver.run(
        `INSERT INTO import_batches
          (id, source_id, semester_id, status, preview_json, source_meta_json, created_at, applied_at)
         VALUES (?, ?, ?, 'previewed', ?, ?, ?, NULL)`,
        [
          batchId,
          sourceId,
          semesterId,
          JSON.stringify(plan),
          sourceMeta === null ? null : JSON.stringify(sourceMeta),
          now,
        ],
      );
      for (const conflict of plan.conflicts) {
        await this.driver.run(
          `INSERT INTO import_conflicts
            (id, batch_id, course_id, source_link_id, conflict_type, field_key, local_value_json, incoming_value_json, resolution, resolved_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
          [
            conflict.conflictId,
            batchId,
            conflict.courseId ?? null,
            conflict.sourceLinkId ?? null,
            conflict.type,
            conflict.fieldKey ?? null,
            JSON.stringify(conflict.localValue ?? null),
            conflict.incomingValue === undefined ? null : JSON.stringify(conflict.incomingValue),
          ],
        );
      }
      return {
        batch: {
          id: batchId,
          sourceId,
          semesterId,
          status: 'previewed',
          createdAt: now,
        },
        plan,
      };
    });
  }

  async applyImportBatch({ batchId, resolutions = {} }) {
    const batchRows = await this.driver.query('SELECT * FROM import_batches WHERE id = ?', [batchId]);
    if (!batchRows.length) throw new FoxError(ErrorCode.VALIDATION, 'Import batch not found');
    const batch = batchRows[0];
    if (batch.status === 'applied') {
      return { applied: false, alreadyApplied: true, batchId };
    }
    if (batch.status !== 'previewed') {
      throw new FoxError(ErrorCode.VALIDATION, `Import batch is not applyable: ${batch.status}`);
    }
    const plan = parseJson(batch.preview_json, null);
    if (!plan) throw new FoxError(ErrorCode.STORAGE, 'Import preview is corrupt');
    const conflictRows = await this.driver.query(
      'SELECT * FROM import_conflicts WHERE batch_id = ? ORDER BY id',
      [batchId],
    );
    const resolved = new Map();
    for (const row of conflictRows) {
      const resolution = resolutionFrom(resolutions, row.id);
      const allowed =
        row.conflict_type === 'field_changed_both'
          ? ['keep_local', 'accept_source']
          : ['keep_local', 'remove_course'];
      if (!resolution || !allowed.includes(resolution)) {
        throw new FoxError(ErrorCode.VALIDATION, `Unresolved conflict (missing resolution): ${row.id}`);
      }
      resolved.set(row.id, resolution);
    }

    const now = this.now();
    return this.transaction(async () => {
      for (const add of plan.adds ?? []) {
        const snapshot = normalizeCourseSnapshot(add.fields ?? add.sourceSnapshot);
        const course = this._prepareCourse(
          {
            id: this.idGenerator(),
            semesterId: batch.semester_id,
            title: snapshot.title,
            teacher: snapshot.teacher,
            location: snapshot.location,
            colorKey: snapshot.colorKey,
            notes: snapshot.notes,
            meetings: snapshot.meetings,
            origin: 'imported',
            localStatus: 'visible',
            createdAt: now,
            updatedAt: now,
          },
          now,
        );
        await this._insertCourse(course);
        const linkId = this.idGenerator();
        await this.driver.run(
          `INSERT INTO source_links
            (id, course_id, source_id, external_id, semester_id, source_snapshot_json, source_status, local_status, last_import_batch_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'active', 'visible', ?, ?, ?)`,
          [
            linkId,
            course.id,
            batch.source_id,
            add.externalId,
            batch.semester_id,
            JSON.stringify(snapshot),
            batchId,
            now,
            now,
          ],
        );
      }

      for (const update of plan.updates ?? []) {
        if (update.fieldChanges && Object.keys(update.fieldChanges).length > 0) {
          await this._applyFieldChanges(update.courseId, update.fieldChanges, now);
        }
        if (update.sourceSnapshotAfter) {
          await this.driver.run(
            `UPDATE source_links
             SET source_snapshot_json = ?, last_import_batch_id = ?, updated_at = ?
             WHERE id = ?`,
            [JSON.stringify(update.sourceSnapshotAfter), batchId, now, update.sourceLinkId],
          );
        }
      }

      for (const removal of plan.removals ?? []) {
        await this.driver.run("DELETE FROM courses WHERE id = ? AND origin = 'imported'", [
          removal.courseId,
        ]);
      }

      const clearedSnapshots = new Map();
      for (const cleared of plan.clearedOverrides ?? []) {
        await this.driver.run(
          'DELETE FROM course_overrides WHERE course_id = ? AND field_key = ?',
          [cleared.courseId, cleared.fieldKey],
        );
        if (cleared.incomingSnapshot) {
          clearedSnapshots.set(cleared.sourceLinkId, cleared.incomingSnapshot);
        }
      }
      for (const [linkId, snapshot] of clearedSnapshots.entries()) {
        await this.driver.run(
          `UPDATE source_links
           SET source_snapshot_json = ?, last_import_batch_id = ?, updated_at = ?
           WHERE id = ?`,
          [JSON.stringify(snapshot), batchId, now, linkId],
        );
      }

      const planConflictById = new Map(
        (plan.conflicts ?? []).map((conflict) => [conflict.conflictId, conflict]),
      );
      const conflictSnapshots = new Map();
      for (const row of conflictRows) {
        const resolution = resolved.get(row.id);
        const planConflict = planConflictById.get(row.id);
        if (row.conflict_type === 'field_changed_both') {
          if (resolution === 'accept_source') {
            await this.driver.run(
              'DELETE FROM course_overrides WHERE course_id = ? AND field_key = ?',
              [row.course_id, row.field_key],
            );
            const incomingValue = parseJson(row.incoming_value_json, null);
            await this._applyFieldChanges(row.course_id, { [row.field_key]: incomingValue }, now);
          }
          if (planConflict?.incomingSnapshot) {
            conflictSnapshots.set(row.source_link_id, planConflict.incomingSnapshot);
          }
        } else if (row.conflict_type === 'source_removed_local_modified') {
          if (resolution === 'remove_course') {
            await this.driver.run("DELETE FROM courses WHERE id = ? AND origin = 'imported'", [
              row.course_id,
            ]);
          } else if (resolution === 'keep_local') {
            await this.driver.run(
              `UPDATE source_links
               SET source_status = 'removed', last_import_batch_id = ?, updated_at = ?
               WHERE id = ?`,
              [batchId, now, row.source_link_id],
            );
          }
        }
        await this.driver.run(
          'UPDATE import_conflicts SET resolution = ?, resolved_at = ? WHERE id = ?',
          [resolution, now, row.id],
        );
      }
      for (const [linkId, snapshot] of conflictSnapshots.entries()) {
        await this.driver.run(
          `UPDATE source_links
           SET source_snapshot_json = ?, last_import_batch_id = ?, updated_at = ?
           WHERE id = ?`,
          [JSON.stringify(snapshot), batchId, now, linkId],
        );
      }

      await this.driver.run(
        "UPDATE import_batches SET status = 'applied', applied_at = ? WHERE id = ?",
        [now, batchId],
      );
      return {
        applied: true,
        batchId,
        summary: {
          adds: (plan.adds ?? []).length,
          updates: (plan.updates ?? []).length,
          removals: (plan.removals ?? []).length,
          conflicts: conflictRows.length,
        },
      };
    });
  }

  async cancelImportBatch(batchId) {
    const batchRows = await this.driver.query('SELECT * FROM import_batches WHERE id = ?', [batchId]);
    if (!batchRows.length) throw new FoxError(ErrorCode.VALIDATION, 'Import batch not found');
    const batch = batchRows[0];
    if (batch.status === 'cancelled') {
      return { cancelled: true, alreadyCancelled: true };
    }
    if (batch.status !== 'previewed') {
      throw new FoxError(ErrorCode.VALIDATION, `Import batch cannot be cancelled: ${batch.status}`);
    }
    await this.driver.run(
      "UPDATE import_batches SET status = 'cancelled' WHERE id = ? AND status = 'previewed'",
      [batchId],
    );
    return { cancelled: true };
  }

  /**
   * Lightweight current-week refresh. Existing source-linked courses may have
   * their overridable fields updated; absent courses are never removed and
   * meetings are not mutated. New/changed structures are reported for a full
   * import instead of being applied destructively.
   */
  async refreshCurrentWeek({
    sourceId,
    semesterId,
    targetWeek,
    incomingCourses = [],
    sourceMeta = null,
  }) {
    const semester = await this.getSemester(semesterId);
    if (!semester) throw new FoxError(ErrorCode.VALIDATION, 'Semester not found');
    if (!Number.isInteger(targetWeek) || targetWeek < 1) {
      throw new FoxError(ErrorCode.VALIDATION, 'targetWeek must be a positive integer');
    }
    const links = await this.listSourceLinks(semesterId, sourceId);
    const overrides = await this._overridesForSource(semesterId, sourceId);
    const overrideKeys = new Set(
      overrides.map((override) => `${override.courseId}\u0000${override.fieldKey}`),
    );
    const linksByExternalId = new Map(links.map((link) => [link.externalId, link]));
    const incomingByExternalId = new Map();
    for (const course of incomingCourses) {
      if (!course?.externalId) continue;
      incomingByExternalId.set(course.externalId, normalizeCourseSnapshot(course));
    }
    const fields = ['title', 'teacher', 'location', 'colorKey', 'notes'];
    const now = this.now();
    const updates = [];
    const summary = {
      updated: 0,
      pendingNew: 0,
      pendingFullImport: 0,
      skippedHidden: 0,
      skippedOverrides: 0,
      noops: 0,
    };
    for (const [externalId, incoming] of incomingByExternalId.entries()) {
      const link = linksByExternalId.get(externalId);
      if (!link) {
        summary.pendingNew += 1;
        continue;
      }
      if (link.sourceStatus === 'removed') {
        summary.pendingFullImport += 1;
        continue;
      }
      if (link.localStatus === 'hidden') {
        summary.skippedHidden += 1;
        continue;
      }
      const base = normalizeCourseSnapshot(link.sourceSnapshot);
      const baseShapes = new Set(
        base.meetings
          .filter((meeting) => meetingOccursInWeek(meeting, targetWeek))
          .map((meeting) => `${meeting.dayOfWeek}:${meeting.startPeriod}:${meeting.span}`),
      );
      const incomingShapes = new Set(
        incoming.meetings.map(
          (meeting) => `${meeting.dayOfWeek}:${meeting.startPeriod}:${meeting.span}`,
        ),
      );
      const meetingsDiffer =
        baseShapes.size > 0 &&
        (incomingShapes.size !== baseShapes.size ||
          [...incomingShapes].some((shape) => !baseShapes.has(shape)));
      if (meetingsDiffer) summary.pendingFullImport += 1;
      const fieldChanges = {};
      let hadOverride = false;
      for (const field of fields) {
        if (Object.is(incoming[field], base[field])) continue;
        if (overrideKeys.has(`${link.courseId}\u0000${field}`)) {
          hadOverride = true;
          continue;
        }
        fieldChanges[field] = incoming[field];
      }
      if (Object.keys(fieldChanges).length > 0) {
        updates.push({
          link,
          base,
          fieldChanges,
          sourceSnapshotAfter: { ...base, ...fieldChanges },
        });
        summary.updated += 1;
      } else {
        summary.noops += 1;
        if (hadOverride) summary.skippedOverrides += 1;
      }
    }
    if (updates.length === 0) return summary;
    return this.transaction(async () => {
      for (const update of updates) {
        await this._applyFieldChanges(update.link.courseId, update.fieldChanges, now);
        await this.driver.run(
          `UPDATE source_links
           SET source_snapshot_json = ?, updated_at = ?
           WHERE id = ?`,
          [JSON.stringify(update.sourceSnapshotAfter), now, update.link.id],
        );
      }
      return summary;
    });
  }

  // --- settings ------------------------------------------------------------

  async getSetting(key, defaultValue = null) {
    const rows = await this.driver.query('SELECT value_json FROM settings WHERE key = ?', [key]);
    if (!rows.length) return defaultValue;
    return parseJson(rows[0].value_json, defaultValue);
  }

  async setSetting(key, value) {
    await this.driver.run(
      `INSERT INTO settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), this.now()],
    );
    return value;
  }
}
