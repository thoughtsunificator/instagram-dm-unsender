# src/

Layers, from the lowest to the highest. A layer only imports from the layers below it.

| Directory        | Description                                                                                                  |
|------------------|--------------------------------------------------------------------------------------------------------------|
| event/           | `Observable`, the event emitter shared by workflows, navigation and UI components                           |
| dom/             | Generic DOM helpers: wait for an element, click and wait for an element (with timeouts and abort support)   |
| workflow/        | Generic workflow system: `Workflow` (abort, retry with backoff, metrics, status), `pipe`, timing helpers, `WorkflowElement` |
| i18n/            | `t()` and the locale catalogs (`locales/en.js` is the source of truth)                                       |
| changelog/       | Parser that turns `CHANGELOG.md` into the entries of the "What's new" panel                                 |
| instagram/       | Instagram's DOM as objects: `Thread`, `MessagesWrapper`, `Message`, selectors, cancel labels, hover/overlay helpers |
| unsend-workflow/ | Workflows built on the above: `LoadMessages`, `MessageUnsend`, `MessageValidateUnsend`, `UnsendWorkflow`     |
| runtime/         | Context where idmu runs (the userscript): page navigation, features, OSD                                     |

See [the workflow design](./workflow/README.md) for how a workflow is composed, and [the end-to-end design](../documentation/design.md) for the full runtime, UI, workflow and testing design.
