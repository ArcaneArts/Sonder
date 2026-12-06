import init from "sql.js";
import wasm from "sql.js/dist/sql-wasm.wasm?url";
const database = init({ locateFile: () => wasm }).then((SQL) => {
  const db = new SQL.Database();
  db.run(
    "CREATE TABLE passages(root TEXT, doc TEXT, path TEXT, passage TEXT, note TEXT, offset INTEGER, folded TEXT)",
  );
  return db;
});
type Row = [string, string, string, string, string, number];
type Request =
  | { kind: "replace"; rows: Row[] }
  | { kind: "query"; term: string; root: string; id: number };
let pending = Promise.resolve();
self.onmessage = (e: MessageEvent<Request>) => {
  pending = pending
    .then(async () => {
      const db = await database,
        msg = e.data;
      if (msg.kind === "replace") {
        db.run("BEGIN");
        try {
          db.run("DELETE FROM passages");
          const stmt = db.prepare("INSERT INTO passages VALUES(?,?,?,?,?,?,?)");
          try {
            for (const row of msg.rows)
              stmt.run([...row, row[3].toLocaleLowerCase()]);
          } finally {
            stmt.free();
          }
          db.run("COMMIT");
        } catch (e) {
          db.run("ROLLBACK");
          throw e;
        }
        return;
      }
      const stmt = db.prepare(
        "SELECT root,doc,path,passage,note,offset FROM passages WHERE (?='' OR root=?) AND instr(folded,?)>0 LIMIT 250",
      );
      const rows = [];
      try {
        stmt.bind([msg.root, msg.root, msg.term.toLocaleLowerCase()]);
        while (stmt.step()) rows.push(stmt.get());
      } finally {
        stmt.free();
      }
      self.postMessage({ id: msg.id, rows });
    })
    .catch((e) => self.postMessage({ error: String(e) }));
};
