// RSMart — tạo collection + $jsonSchema validator (strict/error) + index.
// Dùng: DB_NAME=rsmart SCHEMA_DIR=database/schema mongosh "<MONGODB_URI>" --quiet --file database/scripts/apply_schema.js
const fs = require('fs');
const path = require('path');

const dbName = process.env.DB_NAME;
const dir = process.env.SCHEMA_DIR;
if (!dbName || !dir) throw new Error('Cần biến môi trường DB_NAME và SCHEMA_DIR');
const target = db.getSiblingDB(dbName);
const indexes = JSON.parse(fs.readFileSync(path.join(dir, 'indexes.json'), 'utf8'));
const existing = new Set(target.getCollectionNames());
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'indexes.json').sort();

let nIdx = 0;
for (const f of files) {
  const name = f.replace(/\.json$/, '');
  const schema = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const opts = { validator: { $jsonSchema: schema }, validationLevel: 'strict', validationAction: 'error' };
  if (existing.has(name)) {
    target.runCommand({ collMod: name, ...opts });
  } else {
    target.createCollection(name, opts);
  }
  for (const ix of indexes[name] || []) {
    target.getCollection(name).createIndex(ix.key, ix.options);
    nIdx += 1;
  }
}
print(`apply_schema: ${files.length} collection, ${nIdx} index trên DB '${dbName}'`);
