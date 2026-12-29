// What there is to discover. `needs` + `test` are answered from the server, so things done while the
// guide was closed still count; the others are watched live by tracker.js.
// at: [x, y, scale] in the 900×300 grove.
// `touch` and `phone` replace `how` there; `wide` needs a bigger screen than a phone.
const live = (docs) => (docs || []).filter((d) => !d.trashed);
const files = (s, re) => (s.files || []).filter((f) => f.type === 'file' && re.test(f.name));
const has = (key) => ({ needs: [key], test: (s) => live(s[key]).length > 0 });
const hasFile = (re) => ({ needs: ['files'], test: (s) => files(s, re).length > 0 });

export const DISCOVERIES = [
  { id: 'note', chapter: 'garden', title: 'Plant a first note', how: 'Write a note. A fern takes root in your garden.', art: 'fern', at: [70, 262, 1], act: 'plantNote', ...has('db:notes') },
  { id: 'task', chapter: 'garden', title: 'Set a task', how: 'Add a to-do in Tasks, or type “new task …” in Forage.', art: 'mushroom', at: [132, 268, 0.95], act: 'addTask', ...has('db:tasks') },
  { id: 'done', chapter: 'garden', title: 'Finish a task', how: 'Tick the round box beside any task.', touch: 'Tap the round box beside any task.', art: 'mushroom', color: '#edae49', at: [160, 272, 0.6], act: 'app:tasks', needs: ['db:tasks'], test: (s) => (s['db:tasks'] || []).some((t) => t.done) },
  { id: 'event', chapter: 'garden', title: 'Mark a day', how: 'Put an event on the Calendar.', art: 'bush', at: [215, 252, 1], act: 'app:calendar', app: 'calendar', ...has('db:events') },
  { id: 'plant', chapter: 'garden', title: 'Pick something from the Garden', how: 'Show the desktop and click one of the plants that grew.', touch: 'Go to the home screen and tap one of the plants that grew.', art: 'butterfly', at: [186, 208, 0.9], act: 'desktop' },
  { id: 'forage', chapter: 'forage', title: 'Go foraging', how: 'Press Ctrl+K and look for anything.', touch: 'Tap the search button at the top and look for anything.', art: 'bird', at: [318, 176, 0.9], act: 'forage', needs: ['forage'], test: (s) => (s.forage?.searches || []).length > 0 },
  { id: 'star', chapter: 'forage', title: 'Star a file', how: 'In Files, right-click a file and choose Star.', touch: 'In Files, touch and hold a file and choose Star.', art: 'star', at: [345, 62, 0.8], act: 'app:files', needs: ['files'], test: (s) => (s.files || []).some((f) => f.starred) },
  { id: 'clearing', chapter: 'clearings', title: 'Walk to another clearing', how: 'Press Alt+2, or click the 2 at the top of the screen.', touch: 'Tap the 2 at the top of the screen.', phone: 'Tap the layers button at the top, then tap “Clearing 2”.', art: 'fireflies', at: [640, 214, 1], act: 'clearing2', needs: ['shell'], test: (s) => s.shell?.clearing > 1 || (s.shell?.windows || []).some((w) => w.clearing > 1) },
  { id: 'canopy', chapter: 'clearings', title: 'Climb to the Canopy', how: 'Press Alt+E to see every window from above.', touch: 'Tap the layers button at the top to see your open apps.', art: 'owl', at: [800, 132, 0.95], act: 'canopy' },
  { id: 'snap', chapter: 'clearings', title: 'Snap a window aside', how: 'Drag a window to the edge of the screen, or press Alt+Left.', touch: 'Drag a window to the edge of the screen.', wide: true, art: 'snail', at: [520, 272, 0.9], act: 'snap', needs: ['shell'], test: (s) => (s.shell?.windows || []).some((w) => w.snapped) },
  { id: 'root', chapter: 'roots', title: 'Tie two things with a root', how: 'Link any two items, for example a note and a task.', art: 'roots', at: [450, 262, 1.1], act: 'page:roots', needs: ['links'], test: (s) => (s.links || []).length > 0 },
  { id: 'mycelium', chapter: 'roots', title: 'See the Mycelium', how: 'Open Mycelium to see how your things connect.', art: 'web', at: [575, 180, 0.9], act: 'app:mycelium', app: 'mycelium', window: 'mycelium' },
  { id: 'version', chapter: 'rings', title: 'Grow a ring', how: 'Save over a file, so that it keeps the older version.', art: 'stump', at: [392, 250, 0.95], act: 'page:rings' },
  { id: 'compost', chapter: 'rings', title: 'Compost something', how: 'Move a file to the trash. It can still be restored.', art: 'compost', at: [345, 272, 0.9], act: 'app:files', needs: ['trash'], test: (s) => (s.trash || []).length > 0 },
  { id: 'rings', chapter: 'rings', title: 'Read the Rings', how: 'Open Rings, the timeline of what you did.', art: 'acorn', at: [430, 282, 1], act: 'app:rings', app: 'rings', window: 'rings' },
  { id: 'look', chapter: 'home', title: 'Change the light', how: 'Switch theme, accent colour or wallpaper.', art: 'moon', at: [770, 62, 1], act: 'page:home', needs: ['settings'], test: (s) => !!s.settings && (s.settings.theme !== 'dark' || s.settings.accent !== 'moss' || s.settings.wallpaper !== 'forest') },
  { id: 'lock', chapter: 'home', title: 'Lock up and come back', how: 'Press Alt+L, then enter your password.', touch: 'Tap your initial at the top right, choose Lock screen, then enter your password.', art: 'lantern', at: [860, 260, 1], act: 'lock' },
  { id: 'sheet', chapter: 'apps', title: 'Count something', how: 'Make a spreadsheet in Sheets.', art: 'flower', color: '#8cc474', at: [590, 262, 0.95], act: 'app:sheets', app: 'sheets', ...hasFile(/\.sheet$/i) },
  { id: 'page', chapter: 'apps', title: 'Write a longer piece', how: 'Create a document in Writer.', art: 'flower', color: '#f3eee0', at: [622, 274, 0.8], act: 'app:writer', app: 'writer', ...hasFile(/\.page$/i) },
  { id: 'deck', chapter: 'apps', title: 'Prepare a talk', how: 'Make a deck in Slides and press Present.', art: 'flower', color: '#ab9ae8', at: [682, 266, 1], act: 'app:slides', app: 'slides', ...hasFile(/\.deck$/i) },
  { id: 'picture', chapter: 'apps', title: 'Paint or keep a picture', how: 'Save a painting in Sketch, or upload an image.', art: 'flower', color: '#e07a9d', at: [720, 278, 0.85], act: 'app:sketch', app: 'sketch', ...hasFile(/\.(png|jpe?g|gif|webp|svg)$/i) },
  { id: 'song', chapter: 'apps', title: 'Make a little music', how: 'Save a song in Studio.', art: 'bird', at: [748, 196, 0.7], act: 'app:studio', app: 'studio', ...hasFile(/\.song$/i) },
  { id: 'person', chapter: 'apps', title: 'Remember someone', how: 'Add a person in Contacts.', art: 'pebble', at: [275, 272, 1], act: 'app:contacts', app: 'contacts', ...has('db:contacts') },
  { id: 'habit', chapter: 'apps', title: 'Start a habit', how: 'Add a habit in Habits.', art: 'sapling', at: [488, 244, 1], act: 'app:habits', app: 'habits', ...has('db:habits') },
  { id: 'journal', chapter: 'apps', title: 'Write in the journal', how: 'Keep an entry in Journal.', art: 'oak', at: [92, 232, 1.05], act: 'app:journal', app: 'journal', ...has('db:journal') },
  { id: 'terminal', chapter: 'keys', title: 'Speak to the Terminal', how: 'Open Terminal and run a command, such as ls.', art: 'pine', at: [852, 232, 0.95], act: 'app:terminal', app: 'terminal' },
  { id: 'shortcuts', chapter: 'keys', title: 'Learn the paths', how: 'Press Ctrl+/ to see every shortcut.', touch: 'See every touch move on one sheet.', art: 'stream', at: [262, 290, 0.8], act: 'shortcuts' },
  { id: 'launcher', chapter: 'keys', title: 'Survey all the apps', how: 'Press Alt+A, or click the grid at the end of the dock.', touch: 'Tap the grid button at the end of the dock.', art: 'pine', at: [30, 226, 0.8], act: 'launcher' },
];
