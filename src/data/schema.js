export const MIGRATIONS = [
  {
    version: 1,
    name: 'initial_schema',
    statements: [
      `CREATE TABLE semesters (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        start_date TEXT NOT NULL,
        total_weeks INTEGER NOT NULL CHECK(total_weeks >= 1),
        period_times_json TEXT NOT NULL,
        is_current INTEGER NOT NULL DEFAULT 0 CHECK(is_current IN (0, 1)),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );`,
      `CREATE UNIQUE INDEX idx_semesters_one_current
        ON semesters(is_current) WHERE is_current = 1;`,
      `CREATE TABLE courses (
        id TEXT PRIMARY KEY,
        semester_id TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        teacher TEXT,
        location TEXT,
        color_key TEXT NOT NULL,
        notes TEXT,
        origin TEXT NOT NULL CHECK(origin IN ('manual', 'imported')),
        local_status TEXT NOT NULL DEFAULT 'visible'
          CHECK(local_status IN ('visible', 'hidden')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );`,
      `CREATE INDEX idx_courses_semester ON courses(semester_id);`,
      `CREATE INDEX idx_courses_origin ON courses(origin);`,
      `CREATE TABLE course_meetings (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
        day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 1 AND 7),
        start_period INTEGER NOT NULL CHECK(start_period >= 1),
        span INTEGER NOT NULL CHECK(span >= 1),
        start_week INTEGER NOT NULL CHECK(start_week >= 1),
        end_week INTEGER NOT NULL CHECK(end_week >= start_week),
        week_parity TEXT NOT NULL DEFAULT 'all'
          CHECK(week_parity IN ('all', 'odd', 'even'))
      );`,
      `CREATE INDEX idx_meetings_course ON course_meetings(course_id);`,
      `CREATE TABLE import_batches (
        id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL,
        semester_id TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
        status TEXT NOT NULL
          CHECK(status IN ('previewed', 'applied', 'cancelled', 'failed')),
        preview_json TEXT NOT NULL,
        source_meta_json TEXT,
        created_at INTEGER NOT NULL,
        applied_at INTEGER
      );`,
      `CREATE INDEX idx_import_batches_source_semester
        ON import_batches(source_id, semester_id, created_at);`,
      `CREATE TABLE source_links (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
        source_id TEXT NOT NULL,
        external_id TEXT NOT NULL,
        semester_id TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
        source_snapshot_json TEXT NOT NULL,
        source_status TEXT NOT NULL DEFAULT 'active'
          CHECK(source_status IN ('active', 'removed')),
        local_status TEXT NOT NULL DEFAULT 'visible'
          CHECK(local_status IN ('visible', 'hidden')),
        last_import_batch_id TEXT REFERENCES import_batches(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(source_id, semester_id, external_id)
      );`,
      `CREATE INDEX idx_source_links_course ON source_links(course_id);`,
      `CREATE INDEX idx_source_links_semester ON source_links(semester_id);`,
      `CREATE TABLE course_overrides (
        course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
        field_key TEXT NOT NULL
          CHECK(field_key IN ('title', 'teacher', 'location', 'colorKey', 'notes', 'meetings')),
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY(course_id, field_key)
      );`,
      `CREATE TABLE import_conflicts (
        id TEXT PRIMARY KEY,
        batch_id TEXT NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
        course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
        source_link_id TEXT REFERENCES source_links(id) ON DELETE SET NULL,
        conflict_type TEXT NOT NULL
          CHECK(conflict_type IN ('field_changed_both', 'source_removed_local_modified')),
        field_key TEXT,
        local_value_json TEXT NOT NULL,
        incoming_value_json TEXT,
        resolution TEXT
          CHECK(resolution IN ('keep_local', 'accept_source', 'remove_course', 'restore_course')),
        resolved_at INTEGER
      );`,
      `CREATE INDEX idx_import_conflicts_batch ON import_conflicts(batch_id);`,
      `CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );`,
    ],
  },
];
