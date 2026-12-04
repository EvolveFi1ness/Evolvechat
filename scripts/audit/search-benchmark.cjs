const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '../..');
const ctx = vm.createContext({ window: {}, console });
vm.runInContext(fs.readFileSync(path.join(root, 'shared.js'), 'utf8'), ctx);
const foods = JSON.parse(fs.readFileSync(path.join(root, 'data/nutr-foods.json'), 'utf8'));
function previousSearch(pool, query) {
  return pool.map(food => {
    const name = food.food_name.toLowerCase();
    const score = name.startsWith(query) ? 3 : name.split(/[, ]+/).some(word => word.startsWith(query)) ? 2 : name.includes(query) ? 1 : 0;
    return { ...food, _score: score };
  }).filter(food => food._score > 0).sort((a, b) => b._score - a._score);
}
const queries = ['chicken', 'rice', 'banana', 'bread', 'milk'];
function measure(search) {
  const samples = [];
  for (let run = 0; run < 11; run++) {
    const start = performance.now();
    for (let i = 0; i < 50; i++) search(foods, queries[i % queries.length]);
    if (run > 1) samples.push((performance.now() - start) / 50);
  }
  return samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)];
}
const beforeMs = measure(previousSearch);
const afterMs = measure(ctx.searchFoodCatalog);
const report = { catalogSize: foods.length, engine: process.version, measurement: 'Median milliseconds per local query over 9 warmed samples, each with 50 queries; old single-word ranking algorithm versus cached search. This is not a page-load or Core Web Vitals measurement.', beforeMs, afterMs, speedup: beforeMs / afterMs, resultObjectsClonedPerQuery: { before: foods.length, after: 0 } };
fs.writeFileSync(path.join(__dirname, 'search-performance-results.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
