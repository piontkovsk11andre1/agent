# Proposed documents

## Dependencies

| Source | Kind | Binding | Description |
| --- | --- | --- | --- |
| ./policy.md | markdown | policy | Check project containment. |
| @p10i/contractor | javascript | contractor | Dry-run each document. |
| node:fs/promises | javascript | fs | Private staging and exclusive writes. |
| node:path | javascript | paths | Resolve output names. |
| node:os | javascript | os | Locate temporary storage. |
| node:crypto | javascript | crypto | Name private staging files. |

## Method: check

Validate the complete proposal in a private staging directory. Do not run any processor actions.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| documents | array | yes | | Submitted batch. |
| project | object | yes | | Checked routes. |
| context | object | yes | | Invocation owner. |

### Returns

| Type | Description |
| --- | --- |
| object | Accepted documents indexed by filename. |

### Implementation

```js
if (!documents.length || documents.length > 32) throw Error('Expected 1–32 documents');
const stage = await fs.mkdtemp(paths.join(os.tmpdir(),'intake-'));
const batch = new Map();
try {
  for (const item of documents) {
    context.signal.throwIfAborted();
    const file = await destination(project,item);
    if (batch.has(file)) throw Error('Duplicate output');
    const temp = paths.join(stage,`${batch.size}.md`);
    await fs.writeFile(temp,item.markdown);
    const {definition} = project.entries.get(item.processor);
    const result = await contractor.match({definition,sources:[temp]},{context});
    if (!result.matches.length) throw Error(`Document does not match ${item.processor}`);
    batch.set(file,{processor:item.processor,path:paths.relative(project.root,file),markdown:item.markdown});
  }
  return batch;
} finally { await fs.rm(stage,{recursive:true,force:true}); }
```

## Method: destination

Only accept new Markdown basenames on a listed route.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| project | object | yes | | Checked routes. |
| item | object | yes | | Proposed document. |

### Returns

| Type | Description |
| --- | --- |
| string | Absolute output path. |

### Implementation

```js
const entry = project.entries.get(item?.processor);
if (!entry || typeof item.filename !== 'string' || !/^[-\w ][-\w .]*\.md$/.test(item.filename)
    || typeof item.markdown !== 'string' || !item.markdown.trim()) throw Error('Invalid entry, filename or Markdown');
if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9]) *\./i.test(item.filename)) throw Error('Reserved filename');
const file = paths.join(entry.directory,item.filename);
if (await fs.lstat(file).catch(error => { if (error.code !== 'ENOENT') throw error; })) throw Error('Output already exists');
return file;
```

## Method: publish

Recheck destination containment and create each accepted document exclusively.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| batch | object | yes | | Accepted documents. |
| root | string | yes | | Project root. |
| signal | object | yes | | Cancellation signal. |

### Returns

| Type | Description |
| --- | --- |
| object | Published paths and, on partial publication, the first blocked path. |

### Implementation

```js
const written = new Map();
for (const [file,item] of batch) {
  try {
    signal.throwIfAborted();
    await publishOne(root, file, item.markdown, signal);
    written.set(file,item);
  } catch (error) {
    signal.throwIfAborted();
    if (!written.size) throw error;
    return {...await report(written,false),status:'partial',failedPath:item.path,error:error.message};
  }
}
return report(written,false);
```

## Method: publishOne

Stage the complete content in the destination directory. A hard link publishes it in one exclusive operation, including when another writer races to create the same document.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| root | string | yes | | Project root. |
| file | string | yes | | Checked destination. |
| markdown | string | yes | | Validated content. |
| signal | object | yes | | Cancellation signal. |

### Returns

| Type | Description |
| --- | --- |
| void | One file created. |

### Implementation

```js
const dir = paths.dirname(file);
if (await policy.inside(root,dir) !== dir) throw Error('Destination changed');
const stage = paths.join(dir,`.intake-${crypto.randomUUID()}`);
const handle = await fs.open(stage,'wx',0o600);
try {
  try { await handle.writeFile(markdown); } finally { await handle.close(); }
  signal.throwIfAborted();
  await fs.link(stage,file);
} finally { await fs.rm(stage,{force:true}); }
```

## Method: report

Include proposed content only in a preview.

### Parameters

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| batch | object | yes | | Accepted documents. |
| preview | boolean | no | false | Include contents. |

### Returns

| Type | Description |
| --- | --- |
| object | Response for the requesting client. |

### Implementation

```js
return {status:preview?'preview':'published',documents:[...batch.values()].map(({path,processor,markdown}) => ({path,processor,...(preview ? {markdown} : {})}))};
```
