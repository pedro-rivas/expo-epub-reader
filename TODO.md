# TODO

Open work, roughly in order of interest. See CHANGELOG.md for what's done.

- [ ] **Read aloud, part two:** keep reading in the background and on the locked screen, with lock-screen controls and a voice picker. This needs native code (a small Swift/Kotlin Expo module for the audio session and now-playing controls).
- [ ] **Learned reading speed:** estimate the reader's own words per minute from how long they spend on each page, instead of the fixed `wordsPerMinute`, for better "minutes left" estimates.
- [ ] **Two-page spreads with the page curl:** curl only the right-hand page, with the next spread's left page on its back, like a real book. Today the whole spread curls as one sheet.
