# Agent

Agent turns a text request into Markdown documents for a project's [Contractor](https://github.com/piontkovsk11andre1/contractor) processors. The project chooses which processors accept new input. Agent checks each document against its selected pattern and leaves the processor's actions for a later invocation.

## Configure the project

In a trusted project, add this section to `AGENTS.md` alongside normal instructions:

```md
## Processors

| Name | Processor | Destination |
| --- | --- | --- |
| Intake | [Request](Processors/Request.md) | Inbox |
```

Create the destination subdirectory first. Each row needs a unique name, a link to a processor and an existing output directory inside the project. Only list entry processors. The [interpretation contract](sources/Interpret.md) sends the project instructions and those patterns to a separate ACP agent. That worker proposes a batch of 1–32 new Markdown files. Use a trusted worker and trusted processor definitions: the worker runs with its host permissions and do-md patterns are executable.

## Preview a request

Use Node.js 22.15 or newer. In the project containing `AGENTS.md`, replace `my-acp-worker` with your interpreter's launch command. The worker needs HTTP MCP callback support.

```sh
npm install @p10i/agent
export CONTRACTOR_ACP_CONNECTION='{"command":"my-acp-worker","args":[]}'
npx rundown --commands npm:@p10i/agent/commands interpret 'Request text' --preview
```

Omit `--preview` to request a fresh translation and publish accepted documents. A preview does not reserve filenames or guarantee that a later translation will be identical.

## Connect an ACP client

Launch `p10i-agent /absolute/project` over stdio with the same environment. The session's `cwd` must resolve to this project. Send text prompts, with no additional directories or client MCP servers. Requests are independent, with one active prompt per session. A successful turn sends the intake report as JSON in an `agent_message_chunk`. A cancelled turn ends with `stopReason: cancelled` and the session can accept another request.

Successful intake returns `status: published`; preview returns `status: preview`. Publication uses temporary siblings and exclusive hard links, so destinations must support hard links. When publication stops after creating some documents, `status: partial` lists only those created, plus `failedPath` and `error`. Reconcile those files before retrying. Cancellation stops further work and preserves any documents already created.

## Development

Run `npm ci` and `npm run check` from a source checkout. The integration test installs a packed tarball into a fresh project and uses a local ACP client and interpreting worker. No hosted provider credentials are needed.
