// The manual: one page per command, shown by `man` and grouped by `help`.
// page(summary, synopsis, description, examples)

const page = (summary, synopsis, description, examples = []) => ({ summary, synopsis, description, examples });

export const GROUPS = [
  ['Files', ['pwd', 'cd', 'ls', 'tree', 'cat', 'touch', 'mkdir', 'rm', 'rmdir', 'mv', 'cp', 'find', 'du', 'stat', 'zip', 'unzip', 'download', 'trash', 'restore']],
  ['Text', ['echo', 'printf', 'grep', 'head', 'tail', 'wc', 'sort', 'uniq', 'cut', 'tr', 'sed', 'diff', 'tee', 'seq']],
  ['Shell', ['help', 'man', 'history', 'alias', 'unalias', 'export', 'unset', 'env', 'which', 'clear', 'exit', 'fontsize']],
  ['Scripts', ['sh', 'source', 'for', 'while', 'if', 'test', 'break', 'continue', 'xargs', 'set', 'sleep', 'true', 'false']],
  ['System', ['date', 'cal', 'whoami', 'hostname', 'uptime', 'moss', 'calc', 'js', 'theme', 'accent', 'notify', 'remind']],
  ['Apps', ['open', 'edit', 'apps', 'task', 'note']],
];

export const SYNTAX = `Shell syntax
  a | b          the output of a becomes the input of b
  > file         write output to a file (>> adds to the end, < reads from a file)
  a ; b          run a, then b
  a && b         run b only if a worked (a || b: only if it failed)
  "..."  '...'   keep spaces; $variables still work inside "double" quotes
  { a; b; } > f  treat several commands as one
  $NAME  $(cmd)  the value of a variable, or the output of a command
  *  ?  [ab]     match file names, as in *.txt
  !!  !3  !ls    run the last line, line 3 of history, or the last line starting with ls
  ~              your home folder, the same as /
  $((2 + 3))     whole-number arithmetic
  {a,b} {1..5}   several words from one
  for x in *; do echo $x; done        if [ -f a ]; then cat a; fi`;

export const KEYS = `Keys
  Tab            complete a command or a path (twice to see every choice)
  Up / Down      earlier and later lines       Ctrl+R   search history
  Ctrl+C         stop or drop the line         Ctrl+L   clear the screen
  Ctrl+A/E/U     start, end, delete to start   Ctrl+D   close the tab (empty line)
  Alt+T          new tab                       Ctrl + / -   text size
  PageUp/Down    scroll`;

export const MAN = {
  pwd: page('print the current folder', 'pwd', 'Prints the folder you are in. / is your home folder.'),
  cd: page('change folder', 'cd [folder | -]', 'Goes to a folder. Without a folder it goes home; "cd -" goes back to the previous one. The folder is remembered for each tab, also after a reload.', ['cd ~/Documents', 'cd ..', 'cd -']),
  ls: page('list a folder', 'ls [-l] [-a] [-h] [-t] [-S] [-r] [-1] [-d] [path...]', 'Lists files and folders. Names are clickable: a folder opens here, a file opens in its app; right-click for more.\n-l  long form: type, star (*), size, date changed\n-a  also names starting with a dot\n-h  sizes as KB, MB\n-t  newest first     -S  largest first     -r  reverse\n-1  one name per line     -d  the folder itself, not its contents', ['ls -la', 'ls -lht ~/Documents', 'touch a.txt b.txt; ls *.txt']),
  tree: page('draw a folder and everything in it', 'tree [-a] [-d] [-L levels] [folder]', '-a  include dot names\n-d  folders only\n-L  how many levels deep', ['tree', 'tree -L 1']),
  cat: page('print files', 'cat [-n] [file...]', 'Prints files one after another, or passes its input through. -n numbers the lines.', ['echo moss > a.txt; cat -n a.txt', 'echo one > a.txt; echo two > b.txt; cat a.txt b.txt > both.txt']),
  touch: page('create an empty file or update its date', 'touch file...', 'Creates each file that does not exist yet. A file that exists keeps its content and gets the current time.', ['touch ideas.txt']),
  mkdir: page('create folders', 'mkdir [-p] [-v] folder...', '-p  also create missing parent folders, and do not complain if the folder exists\n-v  say what was created', ['mkdir -p ~/Projects/garden/seeds']),
  rm: page('move files to the Trash', 'rm [-r] [-f] [-v] path...', 'Nothing is destroyed: items go to the Trash, where "restore" or the Files app can bring them back.\n-r  folders and everything in them\n-f  say nothing about missing files\n-v  say what was moved', ['touch old.txt; rm old.txt', 'mkdir -p drafts; rm -r drafts']),
  rmdir: page('remove empty folders', 'rmdir folder...', 'Moves a folder to the Trash only if it is empty.'),
  mv: page('move or rename', 'mv [-n] [-v] source... destination', 'Renames a file, or moves items into a folder. A file that is replaced goes to the Trash.\n-n  never replace an existing file\n-v  say what moved', ['touch draft.txt; mv draft.txt final.txt', 'touch plan.txt; mv plan.txt ~/Documents']),
  cp: page('copy', 'cp [-r] [-n] [-v] source... destination', 'Copies files, or with -r whole folders. An overwritten file keeps its old content as a version.\n-r  folders and everything in them\n-n  never replace an existing file', ['echo hi > a.txt; cp a.txt b.txt', 'cp -r ~/Projects ~/Backup']),
  find: page('search for files by name', 'find [folder...] [-name pattern] [-iname pattern] [-type f|d] [-size +N|-N[k|M]] [-empty] [-maxdepth N]', 'Walks folders and prints every match. Quote patterns so the shell leaves them alone.\n-iname  like -name, ignoring capitals', ["find . -name '*.txt'", 'find ~/Documents -type d', 'find . -size +100k']),
  du: page('show how much space folders use', 'du [-s] [-a] [-b] [-c] [folder...]', 'Sizes are in KB or MB.\n-s  only the total\n-a  also list files\n-b  exact bytes\n-c  add a grand total', ['du -s ~/*', 'du -a ~/Documents']),
  stat: page('show everything about a file', 'stat path...', 'Name, path, type, size, created, modified and star.', ['stat ~/Documents']),
  zip: page('pack files into a .zip', 'zip archive.zip path...', 'Folders are packed with everything in them.', ['echo moss > moss.txt; zip packed.zip moss.txt ~/Documents']),
  unzip: page('unpack a .zip', 'unzip [-l] [-o] archive.zip [-d folder]', '-l  only list what is inside\n-d  unpack into this folder (made if needed)\n-o  replace files that exist', ['echo moss > moss.txt; zip packed.zip moss.txt; unzip packed.zip -d unpacked']),
  download: page('save a file to your computer', 'download path...', 'Downloads files. A folder is downloaded as a .zip.', ['echo moss > moss.txt; download moss.txt', 'download ~/Documents']),
  trash: page('list the Trash', 'trash', 'Shows what is in the Trash, newest first. Use "restore" to bring something back.'),
  restore: page('bring something back from the Trash', 'restore name...', 'Restores the newest item with that name to where it was.', ['touch old.txt; rm old.txt; restore old.txt']),

  echo: page('print words', 'echo [-n] [-e] [words...]', '-n  no new line at the end\n-e  understand \\n and \\t', ['echo "Hello $USER"', 'echo -e "a\\nb" > list.txt']),
  grep: page('find lines that match', 'grep [-i] [-n] [-r] [-v] [-c] [-l] [-w] [-F] pattern [file...]', 'The pattern is a regular expression.\n-i  ignore capitals      -n  show line numbers\n-r  search folders       -v  lines that do NOT match\n-c  only count them      -l  only name the files\n-w  whole words          -F  plain text, no regular expression\n-o  print only the matching parts', ['echo "Moss grows" > notes.txt; grep -in moss notes.txt', 'grep -r moss .', 'ls / | grep o']),
  head: page('first lines', 'head [-n N] [file...]', 'Prints the first 10 lines, or N with -n N (or -N). -n -N prints all but the last N.', ['seq 20 > list.txt; head -n 3 list.txt']),
  tail: page('last lines', 'tail [-n N] [file...]', 'Prints the last 10 lines, or N. "tail -n +3" starts at line 3.', ['seq 20 > log.txt; tail -5 log.txt']),
  wc: page('count lines, words and bytes', 'wc [-l] [-w] [-c] [-m] [file...]', '-l  lines (newline characters)\n-w  words\n-c  bytes\n-m  characters', ['seq 7 > list.txt; wc -l list.txt', 'ls / | wc -l']),
  sort: page('sort lines', 'sort [-r] [-n] [-u] [-f] [file...]', '-r  reverse\n-n  by number\n-u  drop repeats\n-f  ignore capitals', ['echo -e "10\\n9\\n1" > scores.txt; sort -n scores.txt']),
  uniq: page('collapse repeated lines', 'uniq [-c] [-d] [-u] [-i] [file]', 'Repeats must be next to each other, so sort first.\n-c  count them\n-d  only repeated lines\n-u  only lines seen once\n-i  ignore capitals', ['echo -e "fern\\nmoss\\nfern" | sort | uniq -c']),
  sed: page('rewrite lines', "sed [-n] 'script' [file...]", "Script: s/old/new/g replaces, /pattern/d or 3d deletes, -n with 2,4p prints only those. Patterns are regular expressions, as with sed -E.", ['echo moss grows | sed s/moss/fern/', "seq 5 | sed -n '2,4p'"]),
  diff: page('show how two files differ', 'diff [-q] [-i] first second', 'Lines starting with - are only in the first file, + only in the second.\n-q  just say whether they differ\n-i  ignore capitals', ['echo -e "a\\nb" > one.txt; echo -e "a\\nc" > two.txt; diff one.txt two.txt']),
  tee: page('write input to a file and pass it on', 'tee [-a] file...', '-a  add to the end instead of replacing', ['date | tee -a log.txt']),
  seq: page('count', 'seq [first [step]] last', 'Prints numbers, one per line.', ['seq 5', 'seq 10 -2 0']),
  printf: page('print with a format', "printf 'format' [words...]", '%s text, %d whole number, %f decimal, %% a percent sign; \\n and \\t work. The format repeats while words remain.', ["printf '%-6s|%3d\\n' fern 3 moss 12"]),
  cut: page('pick columns out of lines', 'cut -d SEP -f LIST [file...] | cut -c LIST [file...]', '-d  what separates the columns (a tab if not given)\n-f  which columns, such as 1,3 or 2-\n-c  which characters', ['echo -e "ada,fern\\nbob,moss" > people.csv; cut -d , -f 1 people.csv', 'date | cut -c 1-3']),
  tr: page('swap or delete characters', 'tr SET1 SET2 | tr -d SET1', 'Works on piped text. Ranges such as a-z and classes such as [:upper:] are understood.', ['echo moss | tr a-z A-Z', 'echo 2026-12-29 | tr -d -']),

  help: page('list the commands', 'help [command]', 'Lists every command. "help ls" is the same as "man ls".'),
  man: page('read the manual of a command', 'man command', 'Also: command --help.', ['man grep']),
  history: page('lines you have typed', 'history [N] | history -c', 'History is stored on the server for your account and shared by all tabs.\nN   the last N lines\n-c  forget everything', ['history 20', '!!']),
  alias: page('name a command line', "alias [name='command']", 'Without arguments lists aliases. Aliases are kept for your account.', ["alias ll='ls -l'", 'alias']),
  unalias: page('remove aliases', 'unalias name... | unalias -a', '-a removes all of them.', ['unalias ll']),
  export: page('set variables', 'export [NAME=value...]', 'Sets a variable and keeps it for your account. "NAME=value" without export lasts only in this tab.', ['export GARDEN=~/Projects', 'cd $GARDEN']),
  unset: page('remove variables', 'unset NAME...', 'Forgets variables.'),
  env: page('show variables', 'env', 'Prints the environment: HOME, PWD, USER, SHELL and everything exported.'),
  which: page('where a command comes from', 'which name...', 'Says whether a name is built in or an alias. "type" does the same.'),
  sh: page('run a script', 'sh script.sh [args...]', 'Runs the file line by line. # starts a comment, $1 $2 are the arguments, and "set -e" stops at the first failure. Changes of folder and variables stay inside the script. ./script.sh works too.', ["echo 'echo Hello $1' > hi.sh", 'sh hi.sh moss']),
  source: page('run a script in this shell', 'source script.sh', 'Like sh, but cd, variables and aliases stay. ". script.sh" is the same.'),
  for: page('repeat for each word', 'for NAME in words...; do commands; done', 'Runs the commands once per word, with $NAME set to it. Patterns such as *.txt and {1..5} work. Over several lines, "do" and "done" may each have their own.', ['touch a.txt b.txt; for f in *.txt; do wc -l $f; done', 'for i in {1..3}; do echo round $i; done']),
  while: page('repeat while a command succeeds', 'while test; do commands; done', 'Stops after 10,000 rounds, or with Ctrl+C.', ['i=0; while [ $i -lt 3 ]; do echo $i; i=$((i+1)); done']),
  if: page('choose what to run', 'if test; then commands; [elif test; then commands;] [else commands;] fi', 'A test is any command: it counts as true when it succeeds.', ['echo moss > notes.txt; if grep -q moss notes.txt; then echo found; else echo none; fi']),
  test: page('check a condition', 'test condition | [ condition ]', '-e -f -d NAME   exists, is a file, is a folder\n-s NAME         is not empty\n-z -n TEXT      is empty, is not empty\nA = B, A != B   same or different text\n-eq -ne -lt -le -gt -ge   compare numbers\n! condition     the opposite', ['[ -d ~/Documents ] && echo yes', 'test 3 -gt 2 && echo bigger']),
  break: page('leave a loop', 'break', 'Inside for or while: stop repeating.'),
  continue: page('go to the next round', 'continue', 'Inside for or while: skip to the next round.'),
  xargs: page('turn input into arguments', 'xargs [-n N] [-I {}] command...', 'Runs the command with the piped words added at the end.\n-n  at most N words per run\n-I  one run per line, putting the line where {} is', ["touch a.txt; find . -name '*.txt' | xargs wc -l", 'seq 3 | xargs -I {} echo item {}']),
  set: page('script options', 'set -e | set +e', 'With -e a script stops at the first command that fails.'),
  sleep: page('wait', 'sleep seconds', 'Accepts 2, 0.5, 30s or 1m. Ctrl+C stops it.', ['sleep 2 && notify Done']),
  true: page('succeed', 'true', 'Does nothing, successfully.'),
  false: page('fail', 'false', 'Does nothing, and reports failure.'),
  clear: page('clear the screen', 'clear', 'Same as Ctrl+L.'),
  exit: page('close this tab', 'exit', 'Closes the tab; the last tab closes the window. In a script it stops the script.'),
  fontsize: page('text size', 'fontsize [+ | - | number | reset]', 'Also the A- and A+ buttons, or Ctrl + and Ctrl -. From 10 to 28.', ['fontsize +', 'fontsize 16']),

  date: page('date and time', 'date [-u] [-I] [+format]', '-u  UTC\n-I  just YYYY-MM-DD\nFormat: %Y %m %d %H %M %S %A %a %B %b %j %F %T', ['date', "date +'%A %d %B, %H:%M'"]),
  cal: page('calendar', 'cal [month] [year] | cal year', 'Shows a month, or a whole year. Today is marked.', ['cal', 'cal 3 2027', 'cal 2027']),
  whoami: page('your user name', 'whoami', 'Prints the account you are signed in to.'),
  hostname: page('the name of this computer', 'hostname', 'Prints "understory".'),
  uptime: page('how long things have been running', 'uptime', 'Time since the server started and since this page was opened.'),
  moss: page('about this forest computer', 'moss', 'A portrait of your Understory: user, theme, apps, files and space used.'),
  calc: page('calculator and unit converter', 'calc expression', '+ - * / % ^ ! ( ), sqrt abs round floor ceil sin cos tan ln log log2 exp min max pow, pi e tau.\n"200 + 15%" adds 15 percent. Units: "calc 10 km to mi", "calc 72 f to c".', ['calc (2 + 3) * 4', 'calc sqrt(2)', 'calc 5 kg in lb']),
  js: page('run JavaScript', 'js code', 'Runs the rest of the line as JavaScript, walled off from your data: it cannot read files or reach the network of this computer. Names set with var, let or const stay for the next line. console.log prints. Stops after 4 seconds.', ['js [1,2,3].map(x => x * x)', 'js new Date(2027, 0, 1).getDay()']),
  theme: page('switch light and dark', 'theme [dusk | mist | auto]', 'dusk is dark, mist is light, auto follows your device.', ['theme mist']),
  accent: page('change the accent colour', 'accent [moss | amber | berry | lake | clay | violet]', 'Without a name, lists the accents.', ['accent berry']),
  notify: page('send yourself a notification', 'notify [-t title] message...', 'Shows a notification and keeps it in the notification list.\n-t  a title above the message', ['sleep 5 && notify Tea is ready']),
  remind: page('reminders that arrive even if the app is closed', 'remind when message... | remind list | remind cancel N', 'when: 30s, 10m, 2h, 1d, "1h 30m", "in 10 minutes", 17:30, 5pm, "tomorrow 9:00".', ['remind 10m stretch your legs', 'remind "tomorrow 9am" water the plants', 'remind list']),

  open: page('open a file, folder or app', 'open [-a app] name...', 'Files open in their app, folders in Files, app names start the app.\n-a  choose the app', ['echo "# Moss" > moss.md; open moss.md', 'open .', 'open settings', 'seq 3 > list.txt; open -a notes list.txt']),
  edit: page('open a file in an editor', 'edit file...', 'Creates the file if it is new and opens it. "nano", "vim" and "vi" do the same.', ['edit plan.md']),
  apps: page('list the apps', 'apps', 'Every installed app; click a name to open it.'),
  task: page('your to-do list', 'task add words... | task list [--all | --done] | task done N | task undone N', 'Words like "tomorrow 5pm", "friday", "every week", "!high", "#tag" and "@list" are understood.\nN is the number from the last "task list", or part of the title.', ['task add Water the ferns tomorrow 9am #garden', 'task list', 'task done 1']),
  note: page('your notes', 'note new [title] [-m text] | note list | note show N | note append N text | note open N', 'Notes made here appear in the Notes app. Text piped into "note new" becomes its body. N is a number from "note list", or part of the title.', ['note new Seed list -m "basil, mint"', 'ls | note new Folder listing', 'note list']),
};
MAN.type = { ...MAN.which, synopsis: 'type name...' };
MAN['.'] = MAN.source;
MAN['['] = MAN['[['] = MAN.test;
MAN.nano = MAN.vim = MAN.vi = MAN.edit;
