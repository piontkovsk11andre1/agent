# Request intake

## Dependencies

| Source | Kind | Binding | Description |
| --- | --- | --- | --- |
| ./policy.md | markdown | policy | Read the authorized entry points. |
| ./batch.md | markdown | batch | Check and publish complete batches. |
| @p10i/contractor | javascript | contractor | Invoke the interpreting worker. |
| node:url | javascript | urls | Locate the bundled contract. |

## Method: interpret

Preview and publication use the same admission rules. Recheck the project policy after the agent finishes and before writing anything.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| input | object | yes | | Prompt and preview flag. |
| context | object | yes | | Invocation owner. |

### Returns

| Type | Description |
| --- | --- |
| object | Accepted documents. |

### Implementation

```js
if (!input.prompt.trim()) throw Error('Empty request');
const project = await policy.read(context);
const accepted = await translate(input.prompt, project, context);
await policy.confirm(project);
if (input.preview) return batch.report(accepted, true);
return batch.publish(accepted, project.root, context.signal);
```

## Method: translate

The [interpreter](Interpret.md) receives only the listed patterns. A rejected batch remains available for correction during the same turn.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| request | string | yes | | User request. |
| project | object | yes | | Checked project policy. |
| context | object | yes | | Invocation owner. |

### Returns

| Type | Description |
| --- | --- |
| object | Batch keyed by destination. |

### Implementation

```js
const definition = urls.fileURLToPath(new URL('./Interpret.md', import.meta.url));
const entries = [...project.entries.values()].map(({name,pattern}) => ({name,pattern}));
let accepted;
const accept = async documents => {
  await policy.confirm(project);
  accepted = await batch.check(documents,project,context);
};
const parameters = {request, instructions:project.instructions, entries:JSON.stringify(entries), accept};
const result = await contractor.execute({definition,parameters},{context});
if (result.status !== 'completed' || !accepted) throw Error('No documents submitted');
return accepted;
```
