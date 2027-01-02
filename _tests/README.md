# Leaderboard setting tests

Browser tests that load the real pages with a fake, in-memory Firebase
(`helpers/harness.js`), so they never touch the real project. Needs Node 18+ and
Playwright with Chromium (`npm i -g playwright`). From the repository root:

```
NODE_PATH=$(npm root -g) node _tests/leaderboard-visibility.test.js
NODE_PATH=$(npm root -g) node _tests/missing-record.test.js
```

The folder starts with an underscore so that GitHub Pages doesn't publish it.
