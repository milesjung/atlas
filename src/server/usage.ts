import { db, transaction } from "./store";

// Preserve billing observations without retaining an erased conversation or its findings.
export function trackChecks(table: "audit_runs" | "canary_runs") {
  const d = db();
  const trigger = "record_" + table;
  if (d.prepare("SELECT 1 FROM sqlite_schema WHERE name=?").get(trigger))
    return;
  transaction(() =>
    d.exec(`
 CREATE TABLE IF NOT EXISTS check_usage(
  kind TEXT NOT NULL,id TEXT NOT NULL,projectId TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
  created INTEGER NOT NULL,route TEXT NOT NULL,usage TEXT,status TEXT NOT NULL,
  PRIMARY KEY(kind,id)
 ) STRICT;
 CREATE INDEX IF NOT EXISTS check_window ON check_usage(projectId,kind,created);
 INSERT OR IGNORE INTO check_usage SELECT '${table}',id,projectId,created,route,usage,status FROM ${table};
 CREATE TRIGGER IF NOT EXISTS ${trigger} AFTER INSERT ON ${table}
 BEGIN
 INSERT INTO check_usage VALUES('${table}',new.id,new.projectId,new.created,new.route,new.usage,new.status);
 END;
 CREATE TRIGGER IF NOT EXISTS update_${trigger} AFTER UPDATE OF usage,status ON ${table}
 BEGIN
 UPDATE check_usage SET status=new.status,usage=new.usage WHERE kind='${table}' AND id=new.id;
 END;
 `),
  );
}
