# Canvas collaboration (BC-47)

This is local UI for the existing loopback MCP server, not a remote sharing service.
There are no new storage fields, account permissions, worker APIs or tools.

## Decisions and integration points

- Each successful `initialize` creates a random public ID independent of the HTTP session key. `getSessionIdentity(session?: CanvasSession): SessionIdentity | undefined` in `src/mcp-presence.ts` returns only a frozen `{ id, name, kind }`. Use it for attribution, never authorization. Unrecognized client names become **Agent**. Identical clients count separately; the menu numbers duplicates. No account name is required for **You**.
- Successful board calls publish only after the router resolves and validates a live target. A subscription invalidates the affected path; call `presence.list(path)` for the latest public snapshot. A session can work on multiple boards using explicit paths. Binding replaces the previous board set. Sequence numbers are reserved before asynchronous work, and unbind, rebind and disconnect invalidate outstanding callbacks.
- Node reads, selections, creates, updates and generation starts point to an actual node. Connections point to the extent of their endpoints. Batches use the last applied item. List reads can refresh membership but never synthesize movement. No saved cursor history, screenshots, prompts or file contents are needed. Without a session there is no avatar or private selection.
- A pointer flashes for 2.2 seconds. After one minute without a target the participant is idle; after five minutes without a board call membership expires. The five-second sweep does not expire the underlying MCP binding. Explicit session closure, server shutdown and closed or renamed views invalidate presence independently.
- `select_node` is private even without a path. `get_selection` prefers private selection; `visibleOnly: true` bypasses it. Older builds can change the visible selection on unscoped calls. Discover the optional field before relying on this behavior.
- Hover never moves the viewport. Follow coalesces changes on the owning window's animation frame and never calls node focus or selection APIs. Explicit exit restores the original viewport, including after switching participants. Direct canvas input, a lost target, inline editing or a tab change ends the grant without moving the view back.
- The bottom toolbar reserves one slot after `[data-bragi-tool="hand"]`. The comment controller owns the button and input. It sets the local cursor first, then `wrapper.dataset.bragiCommentActive = 'true'`. On `bragi:comment-exit` it clears that flag. The participant stack is independent of comment authors.
- Both invitation buttons open **MCP server**. Only the configured numeric port is interpolated. Restart the server after a port change. Configure authentication separately.

## Validation

Run `npm run test:multi-canvas` for loopback routing and `npm run test:canvas-collaboration` for the offline UI boundary. Before release, verify both themes and sidebar widths on desktop with two real canvases and clients. Check zoom, actual native help, import/export, update modal, clipboard denial, inline tool restoration, tab changes, reloading, and the integrated comment slot.

The hand mark adapts [Font Awesome Free 6.7.2 Regular Hand](https://fontawesome.com/icons/classic/regular/hand), © Fonticons, Inc., licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with editable centerline strokes in the Bragi design. Both invitation variants use Simon's original mark at their respective toolbar and menu stroke widths.
