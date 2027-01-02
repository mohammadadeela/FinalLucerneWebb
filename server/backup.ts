import { spawn } from "child_process";
import { existsSync } from "fs";
import { pool } from "./db";

/* The whole database as one SQL file. In an empty database it brings everything back, as it was at that moment:

     psql "$DATABASE_URL" -f the-file.sql        (that the schema "public" already exists is all it may complain about)

   Photos are not in it (they are on R2), nor is the server's .env. */

const PG_DUMP = [
  process.env.PG_DUMP_PATH,
  "/usr/bin/pg_dump",
  "/usr/lib/postgresql/16/bin/pg_dump",
  "/usr/lib/postgresql/17/bin/pg_dump",
].find((path) => path && existsSync(path)) ?? "pg_dump";

/** PostgreSQL's own way. */
function withPgDump(): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const dump = spawn(PG_DUMP, ["--no-owner", "--no-acl", "--schema=public", "--column-inserts", process.env.DATABASE_URL!]);
    dump.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    dump.stderr.on("data", (said: Buffer) => console.error("[backup] pg_dump:", said.toString().trim()));
    dump.on("error", reject);
    dump.on("close", (code) => (code === 0 && chunks.length ? resolve(Buffer.concat(chunks)) : reject(new Error(`pg_dump ended with ${code}`))));
  });
}

/** The same without it, for a server where it can't run. PostgreSQL writes every type, value and rule itself, so nothing is
 *  said in other words than its own. */
async function withQueries(): Promise<Buffer> {
  const client = await pool.connect();
  const ask = async (text: string): Promise<any[]> => (await client.query(text)).rows;
  try {
    // All of it as it is at one moment, whatever is sold meanwhile.
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const out = ["SET client_encoding = 'UTF8';", "SET standard_conforming_strings = on;", "SET client_min_messages = warning;"];

    const sequences = await ask(`
      SELECT s.seqrelid::regclass AS name, format_type(s.seqtypid, NULL) AS type, s.seqstart, s.seqincrement, s.seqmin, s.seqmax, s.seqcache, s.seqcycle,
        d.refobjid::regclass AS "table", quote_ident(a.attname) AS "column"
      FROM pg_sequence s JOIN pg_class c ON c.oid = s.seqrelid
      LEFT JOIN pg_depend d ON d.objid = s.seqrelid AND d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_class'::regclass AND d.deptype = 'a'
      LEFT JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
      WHERE c.relnamespace = 'public'::regnamespace ORDER BY c.relname`);
    for (const s of sequences) {
      out.push(`CREATE SEQUENCE ${s.name} AS ${s.type} START WITH ${s.seqstart} INCREMENT BY ${s.seqincrement} MINVALUE ${s.seqmin} MAXVALUE ${s.seqmax} CACHE ${s.seqcache}${s.seqcycle ? " CYCLE" : ""};`);
    }

    const tables = await ask(`
      SELECT c.oid::regclass AS name, json_agg(json_build_object('name', quote_ident(a.attname), 'is',
        format_type(a.atttypid, a.atttypmod) || coalesce(' DEFAULT ' || pg_get_expr(d.adbin, d.adrelid), '') || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END) ORDER BY a.attnum) AS columns
      FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' GROUP BY c.oid, c.relname ORDER BY c.relname`);
    for (const { name, columns } of tables) out.push(`CREATE TABLE ${name} (\n${columns.map((c: any) => `  ${c.name} ${c.is}`).join(",\n")}\n);`);
    for (const { name, columns } of tables) {
      const rows = await ask(`SELECT concat_ws(', ', ${columns.map((c: any) => `quote_nullable(${c.name}::text)`).join(", ")}) AS line FROM ${name}`);
      const into = `INSERT INTO ${name} (${columns.map((c: any) => c.name).join(", ")}) VALUES`;
      for (const { line } of rows) out.push(`${into} (${line});`);
    }

    for (const s of sequences) {
      const [at] = await ask(`SELECT last_value, is_called FROM ${s.name}`);
      if (s.table) out.push(`ALTER SEQUENCE ${s.name} OWNED BY ${s.table}.${s.column};`);
      out.push(`SELECT setval('${s.name}', ${at.last_value}, ${at.is_called});`);
    }

    // The links between the tables come last: both of their sides have to be there.
    const rules = await ask(`
      SELECT conrelid::regclass AS "table", quote_ident(conname) AS name, pg_get_constraintdef(oid) AS is, contype = 'f' AS link
      FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conrelid <> 0 AND contype IN ('p', 'u', 'c', 'x', 'f') ORDER BY conrelid::regclass::text, conname`);
    const indexes = await ask(`
      SELECT pg_get_indexdef(i.indexrelid) AS is FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
      WHERE c.relnamespace = 'public'::regnamespace AND NOT EXISTS (SELECT 1 FROM pg_constraint r WHERE r.conindid = i.indexrelid AND r.contype IN ('p', 'u', 'x')) ORDER BY c.relname`);
    const rule = (r: any) => `ALTER TABLE ${r.table} ADD CONSTRAINT ${r.name} ${r.is};`;
    out.push(...rules.filter((r) => !r.link).map(rule), ...indexes.map((i) => `${i.is};`), ...rules.filter((r) => r.link).map(rule));
    return Buffer.from(out.join("\n") + "\n", "utf-8");
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
}

export async function backupSql(): Promise<Buffer> {
  try {
    return await withPgDump();
  } catch (err: any) {
    console.warn("[backup] made without pg_dump:", err?.message || err);
    return withQueries();
  }
}
