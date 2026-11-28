#!/usr/bin/env node
/**
 * Loads every node and credential that package.json declares, from dist/.
 *
 * `npm run build` succeeding does not prove dist/ is complete: an incremental
 * tsc build once emitted only the files that had changed into a freshly
 * cleaned dist/, leaving `require('./errors')` and friends dangling. n8n would
 * then fail to load the package after install. Requiring each entry point
 * pulls in its whole relative import graph, so a missing file fails here.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const packageDir = process.argv[2] ?? process.cwd();
const require = createRequire(resolve(packageDir, 'package.json'));
const pkg = JSON.parse(readFileSync(resolve(packageDir, 'package.json'), 'utf8'));
const entries = [...(pkg.n8n?.nodes ?? []), ...(pkg.n8n?.credentials ?? [])];

if (entries.length === 0) {
	console.error('check-dist: package.json declares no n8n nodes or credentials');
	process.exit(1);
}

let failed = false;
for (const entry of entries) {
	try {
		require(resolve(packageDir, entry));
	} catch (error) {
		failed = true;
		console.error(`check-dist: ${entry} does not load: ${error.message}`);
	}
}

if (failed) {
	process.exit(1);
}
console.log(`check-dist: ${entries.length} entry points load from dist/`);
