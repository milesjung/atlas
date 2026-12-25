# Agent Canvas

Open **Agents** inside a project. For offline testing, enable **Settings → Developer tools → Use offline mock for testing** first. Re-enable the mock after a reload to return to its own draft.

- Double-click the workspace or choose Agent. Edit the card in the inspector. Drag a library entry onto the canvas or click it to place a copy. Saving an agent to the library copies its settings and clears dependencies and file permissions.
- Drag from a right port to a left port, use the Connect tool, or expand Inputs and Outputs in an inspector. The destination waits for every incoming agent. Each handoff carries the sender ID and its full output, which may include file excerpts. Direct file permissions are separate.
- Select a cable to change either endpoint, reverse it, disconnect it or insert another agent. A cycle, self-connection, duplicate or missing endpoint rejects the entire edit.
- Shift-select agents and choose Group in frame. With no selection, draw a frame and choose its members. Frame bounds and membership are independent. Move the frame header to move its members. Checking an agent expands the frame as needed. Unchecking it restores the previous bounds while accommodating remaining members. Drag the lower-right handle or set Width and Height in the inspector to establish a new size. Fit to members wraps the current members. Collapsing bundles visible cables while retaining each dependency. Ungroup keeps agents. Duplicating a frame copies only internal dependencies and clears all file grants.
- Drag open space to pan. Shift-drag to box select. Use F to fit, or choose Tidy layout in the canvas title menu to reposition the team. Press / for searchable commands. Use arrows and Enter to choose, Escape to dismiss. Use Command on macOS or Control elsewhere with D to duplicate, G to group, Shift+G to ungroup, Z to undo or Shift+Z to redo. Tab to a card or cable and press Enter to inspect it.
- Set the objective and execution limits in Run settings. Review directs you to incomplete fields. Confirm the separate dispatch only after inspecting the assignments, file versions and handoffs. Planner requests also require confirmation. History and replay read recorded events. Prepare rerun creates an editable copy.

## Local data

The browser saves a versioned working draft, viewport and library per project and route in local storage on this origin. This data includes typed text and identifiers. Keep credentials out of prompts. The editor does not store file contents or provider credentials. Clearing site storage removes drafts and presets. Database backups cover recorded runs separately. Editing the same draft in multiple windows can overwrite newer changes.

Use New canvas in the title menu for an empty draft. Undo history holds up to 80 edits in memory until the project editor unmounts. Only workflow settings and agent definitions in stable dependency order are reviewed and submitted. Display coordinates, frame membership, canvas title, library and viewport are editor-only.
