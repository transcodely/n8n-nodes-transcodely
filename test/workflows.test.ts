import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import type { INodeProperties } from 'n8n-workflow';

import { Transcodely } from '../nodes/Transcodely/Transcodely.node';

// `npm test` runs from the repository root.
const WORKFLOW_DIR = resolve('workflows');
const properties = new Transcodely().description.properties as INodeProperties[];

function operationsFor(resource: string): string[] {
	const property = properties.find(
		(p) => p.name === 'operation' && p.displayOptions?.show?.resource?.includes(resource),
	);
	return (property?.options ?? []).map((option) => (option as { value: string }).value);
}

function isShown(property: INodeProperties, resource: string, operation: string): boolean {
	const show = property.displayOptions?.show;
	if (!show) {
		return true;
	}
	const resources = show.resource as string[] | undefined;
	const operations = show.operation as string[] | undefined;
	return (
		(!resources || resources.includes(resource)) && (!operations || operations.includes(operation))
	);
}

describe('Workflow templates', () => {
	const files = readdirSync(WORKFLOW_DIR).filter((file) => file.endsWith('.json'));

	it('ships the two templates', () => {
		assert.equal(files.length, 2);
	});

	for (const file of files) {
		it(`${file} only uses operations and parameters the node has`, () => {
			const workflow = JSON.parse(readFileSync(join(WORKFLOW_DIR, file), 'utf8')) as {
				nodes: Array<{ name: string; type: string; parameters: Record<string, unknown> }>;
				connections: Record<string, { main: Array<Array<{ node: string }>> }>;
			};
			const names = new Set(workflow.nodes.map((node) => node.name));
			for (const [from, outputs] of Object.entries(workflow.connections)) {
				assert.ok(names.has(from), `connection from unknown node ${from}`);
				for (const target of outputs.main.flat()) {
					assert.ok(names.has(target.node), `connection to unknown node ${target.node}`);
				}
			}

			const ours = workflow.nodes.filter(
				(node) => node.type === 'n8n-nodes-transcodely.transcodely',
			);
			assert.ok(ours.length > 0);
			for (const node of ours) {
				const { resource, operation } = node.parameters as { resource: string; operation: string };
				assert.ok(operationsFor(resource).includes(operation), `${resource}.${operation}`);
				for (const [name, value] of Object.entries(node.parameters)) {
					if (name === 'resource' || name === 'operation') {
						continue;
					}
					const property = properties.find(
						(p) => p.name === name && isShown(p, resource, operation),
					);
					assert.ok(
						property,
						`${node.name}: parameter ${name} is not shown for ${resource}.${operation}`,
					);
					if (property.type === 'collection' && value && typeof value === 'object') {
						const known = (property.options ?? []).map(
							(option) => (option as { name: string }).name,
						);
						for (const key of Object.keys(value)) {
							assert.ok(known.includes(key), `${node.name}: option ${name}.${key} does not exist`);
						}
					}
				}
			}
		});
	}
});
