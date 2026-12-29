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

## On a phone

On a small touch screen, one app fills the screen at a time. **‹** goes to the home screen, the **layers** button shows open apps, and **touch and hold** does what right-click does. Tried in an emulated phone only, not on a real device.

**Android, running on the phone itself**

1. Install [Termux from F-Droid](https://f-droid.org/packages/com.termux/) (the Google Play version is out of date).
2. In Termux, run:

   ```sh
   pkg update -y && pkg install -y git nodejs
   git clone -b mobile https://github.com/2c2bhdhw9z-cell/Understory.git
   cd Understory && sh start.sh
   ```
3. Leave Termux running and open http://127.0.0.1:8080 in your browser. Next time: `cd Understory && sh start.sh`.

**iPhone or Android, running on GitHub Codespaces**

1. Open [codespaces.new/2c2bhdhw9z-cell/Understory/tree/mobile](https://codespaces.new/2c2bhdhw9z-cell/Understory/tree/mobile) and create the codespace.
2. The server starts by itself. Open port 8080 when offered, or from the **Ports** tab. Keep the port private.

GitHub's free plan [includes 120 core-hours a month](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces) (60 hours on the smallest machine). Stop the codespace when you are done.

## Tests

```sh
npm install && npx playwright install chromium
npm test
```
