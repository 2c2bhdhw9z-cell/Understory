import { fileCommands } from './files.js';
import { textCommands } from './text.js';
import { systemCommands } from './system.js';
import { appCommands } from './apps.js';

/** name -> async (io) => exit status */
export const commands = { ...fileCommands, ...textCommands, ...systemCommands, ...appCommands };

/** These get their arguments as typed: "calc 2 * 3" must not turn * into file names. */
export const NOGLOB = new Set(['calc', 'js', 'task', 'note', 'remind', 'notify']);
