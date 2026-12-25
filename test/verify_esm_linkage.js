const fs = require('fs');
const path = require('path');

const jsDir = path.join(__dirname, '../public/js');
const files = ['app.js', 'router.js', 'components.js', 'reader.js', 'editor.js', 'profile.js', 'auth.js', 'theme.js', 'api.js', 'likes.js', 'continuationNotebook.js', 'openingSequence.js'];

const exportsMap = {};
const importsList = [];

files.forEach(f => {
  const code = fs.readFileSync(path.join(jsDir, f), 'utf8');
  exportsMap[f] = new Set();

  // Match export function / export const / export let / export var / export { ... }
  const funcRegex = /export\s+(?:async\s+)?function\s+(\w+)/g;
  let m;
  while ((m = funcRegex.exec(code)) !== null) {
    exportsMap[f].add(m[1]);
  }

  const varRegex = /export\s+(?:const|let|var)\s+(\w+)/g;
  while ((m = varRegex.exec(code)) !== null) {
    exportsMap[f].add(m[1]);
  }

  const blockRegex = /export\s+{\s*([^}]+)\s*}/g;
  while ((m = blockRegex.exec(code)) !== null) {
    m[1].split(',').forEach(item => {
      const parts = item.trim().split(/\s+as\s+/);
      const name = parts[parts.length - 1].trim();
      if (name) exportsMap[f].add(name);
    });
  }

  // Also check export default
  if (/export\s+default/g.test(code)) {
    exportsMap[f].add('default');
  }

  // Check imports
  const importNamed = /import\s+{\s*([^}]+)\s*}\s+from\s+['"](\.[^'"]+)['"]/g;
  while ((m = importNamed.exec(code)) !== null) {
    const srcFile = m[2].replace('./', '');
    m[1].split(',').forEach(item => {
      const imp = item.trim().split(/\s+as\s+/)[0].trim();
      if (imp) importsList.push({ file: f, from: srcFile, name: imp });
    });
  }

  const importDefault = /import\s+(\w+)\s+from\s+['"](\.[^'"]+)['"]/g;
  while ((m = importDefault.exec(code)) !== null) {
    const srcFile = m[2].replace('./', '');
    importsList.push({ file: f, from: srcFile, name: 'default' });
  }
});

console.log('--- Discovered Module Exports ---');
for (const [f, expSet] of Object.entries(exportsMap)) {
  console.log(`  ${f}: [${Array.from(expSet).join(', ')}]`);
}

console.log('\n--- Checking All Import Usages ---');
let hasError = false;
importsList.forEach(imp => {
  if (!exportsMap[imp.from]) {
    console.error(`ERROR: ${imp.file} imports from '${imp.from}', but file was not found!`);
    hasError = true;
  } else if (!exportsMap[imp.from].has(imp.name)) {
    console.error(`ERROR: ${imp.file} imports '${imp.name}' from '${imp.from}', but '${imp.from}' does NOT export it!`);
    hasError = true;
  }
});

if (!hasError) {
  console.log('\n✓ ALL ES MODULE IMPORTS AND EXPORTS LINK PERFECTLY!');
  process.exit(0);
} else {
  console.error('\n✗ Module linkage errors detected!');
  process.exit(1);
}
