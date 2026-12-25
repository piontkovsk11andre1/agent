# Project entry points

## Dependencies

| Source | Kind | Binding | Description |
| --- | --- | --- | --- |
| @p10i/do-md | javascript | docs | Bind policy and pattern readers. |
| @p10i/contractor | javascript | contractor | Check entry definitions. |
| node:fs/promises | javascript | fs | Read and recheck documents. |
| node:path | javascript | paths | Resolve destinations. |

## Method: read

Only the Processors table in AGENTS.md authorizes routes. No directory discovery is performed.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| context | object | yes | | Invocation with a fixed working directory. |

### Returns

| Type | Description |
| --- | --- |
| object | Resolved project and its named routes. |

### Implementation

```js
const root = await fs.realpath(context.workdir);
const file = await inside(root, 'AGENTS.md');
const {source:instructions, data} = await readWith(file, 'agents');
const entries = new Map();
for (const [i,[name,,destination]] of data.processors.rows.entries()) {
  const link = data.links[i];
  if (!name || entries.has(name) || !link || !destination) throw Error('Expected unique name, processor link and destination');
  const entry = await route(root,decodeURIComponent(link),destination,context);
  entries.set(name,{name,...entry});
}
return {root,file,instructions,entries};
```

## Method: readWith

Return both the original contents for drift detection and the bound do-md fields.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| file | string | yes | | Document path. |
| grammar | string | yes | | Packaged reader name. |

### Returns

| Type | Description |
| --- | --- |
| object | Source and captures. |

### Implementation

```js
const url = new URL(`../templates/${grammar}.md.template`, import.meta.url);
const source = await fs.readFile(file,'utf8');
const reader = new docs.Reader(source,{file});
const template = docs.Template.compile((await fs.readFile(url,'utf8')).trimEnd(),{file:url.href});
template.execute(reader,reader.context,null);
if (reader.errors.length) throw reader.errors[0];
return {source,data:reader.context};
```

## Method: route

Resolve and validate a single entry. An output directory must already exist below the project root.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| root | string | yes | | Project root. |
| link | string | yes | | Processor link. |
| destination | string | yes | | Output folder. |
| context | object | yes | | Invocation owner. |

### Returns

| Type | Description |
| --- | --- |
| object | Resolved processor, its pattern and destination. |

### Implementation

```js
const definition = await inside(root,link);
const directory = await inside(root,destination);
if (directory === root || !(await fs.stat(directory)).isDirectory()) throw Error('Use an existing intake subdirectory');
const check = await contractor.validate({definition},{context});
if (!check.valid) throw Error(JSON.stringify(check.diagnostics));
const {source,data} = await readWith(definition,'pattern');
if (data.pattern?.language !== 'do-md') throw Error(`Expected a processor: ${definition}`);
return {link,destination,definition,directory,source,pattern:data.pattern.value};
```

## Method: inside

Check containment after resolving symbolic links.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| root | string | yes | | Canonical project directory. |
| path | string | yes | | Existing path. |

### Returns

| Type | Description |
| --- | --- |
| string | Canonical path. |

### Implementation

```js
const resolved = await fs.realpath(paths.resolve(root,path));
const relative = paths.relative(root,resolved);
if (relative === '..' || relative.startsWith('..'+paths.sep) || paths.isAbsolute(relative)) throw Error('Path outside project');
return resolved;
```

## Method: confirm

Reject results prepared under a different policy or processor revision.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| project | object | yes | | Policy used for translation. |

### Returns

| Type | Description |
| --- | --- |
| void | All route definitions remain current. |

### Implementation

```js
if (await inside(project.root,'AGENTS.md') !== project.file ||
    await fs.readFile(project.file,'utf8') !== project.instructions) throw Error('AGENTS.md changed during intake');
for (const entry of project.entries.values()) {
  if (await inside(project.root,entry.link) !== entry.definition ||
      await fs.readFile(entry.definition,'utf8') !== entry.source) throw Error('Processor changed during intake');
  if (await inside(project.root,entry.destination) !== entry.directory) throw Error('Destination changed during intake');
}
```
