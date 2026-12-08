import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
export function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0001_campaign_admin.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0002_email_preferences.sql', import.meta.url), 'utf8'));
  return {
    sqlite,
    prepare(sql) {
      let values = [];
      const statement = sqlite.prepare(sql);
      const bound = {
        bind(...args) { values = args; return bound; },
        async run() { return statement.run(...values); },
        async all() { return { results: statement.all(...values).map(row => ({ ...row })) }; },
        async first() { const row = statement.get(...values); return row ? { ...row } : null; },
      };
      return bound;
    },
  };
}
