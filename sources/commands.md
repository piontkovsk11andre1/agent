# Intake

## Command: interpret

Translate a request into documents accepted by this project's entry processors.

### Parameters

| Name | Type | Required | Default | CLI | Description |
| --- | --- | --- | --- | --- | --- |
| prompt | string | yes | | 1 | Request to interpret. |
| preview | boolean | no | false | --preview | Return proposed documents without writing them. |

### Returns

| Type | Description |
| --- | --- |
| object | Matched document names and destinations. |

### Handler

```js
const intake=await rundown.loadModule('./intake.md');
return intake.interpret(args,context);
```
