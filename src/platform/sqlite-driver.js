export function createCapacitorSqliteDriver(dbConnection) {
  return {
    async execute(sql) {
      await dbConnection.execute(sql, false, true);
      return { changes: 0 };
    },
    async run(sql, params = []) {
      const result = await dbConnection.run(sql, params, false, 'no', true);
      return {
        changes: Number(result?.changes?.changes ?? 0),
        lastId: result?.changes?.lastId ?? null,
      };
    },
    async query(sql, params = []) {
      const result = await dbConnection.query(sql, params, true);
      return (result?.values ?? []).map((row) => ({ ...row }));
    },
    async beginTransaction() {
      await dbConnection.beginTransaction();
    },
    async commitTransaction() {
      await dbConnection.commitTransaction();
    },
    async rollbackTransaction() {
      await dbConnection.rollbackTransaction();
    },
    async close() {
      await dbConnection.close();
    },
  };
}
