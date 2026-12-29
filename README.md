# Understory

An operating system in the browser. A quiet place under the canopy where your work grows.

```sh
./start.sh            # http://127.0.0.1:8080/
PORT=9000 ./start.sh  # any other port
```

Needs Node.js 18 or newer. There is nothing to install: the server uses only Node's standard library and the browser libraries are vendored. Data lives in `data/` (set `DATA_DIR` to move it).

- [FEATURES.md](FEATURES.md): everything it can do and how to try each thing
- [CREDITS.md](CREDITS.md): outside code, fonts and icons with their licenses
- [PLAN.md](PLAN.md): the design and how the work was split
- [REPORT.md](REPORT.md): what was built, how it was tested, what does not work yet

## Tests

```sh
npm install && npx playwright install chromium
npm test
```
