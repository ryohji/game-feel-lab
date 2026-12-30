// enemy-defend.mjs --part=battle --json= の 2 つの結果を比べる（PBI-80b）: node scripts/enemy-defend-diff.mjs 前.json 後.json
// 合計の比（小 ÷ 中の当て数）と、同じ seed どうしの比の差の平均 ± SE、比が縮んだ本数
import { readFileSync } from 'node:fs';
const [a, b] = process.argv.slice(2, 4).map((f) => JSON.parse(readFileSync(f, 'utf8')));
const all = (r) => r.reduce((n, x) => n + x.s, 0) / r.reduce((n, x) => n + x.m, 0);
const d = b.map((x, i) => { if (x.seed !== a[i].seed) throw new Error('seed が違う'); return x.s / x.m - a[i].s / a[i].m; });
const mean = d.reduce((x, y) => x + y, 0) / d.length;
const se = Math.sqrt(d.reduce((x, y) => x + (y - mean) ** 2, 0) / (d.length - 1) / d.length);
console.log(`合計の比 ${all(a).toFixed(2)} → ${all(b).toFixed(2)}、対の差 ${mean.toFixed(2)} ± SE ${se.toFixed(2)}、縮んだ ${d.filter((x) => x < 0).length}/${d.length}`);
