# SSH HostCards

English | [Русский](README.ru.md)

View and edit SSH configs on macOS and Windows. The app shows your `config` file as cards, gives you ready-made ssh commands for each host, and lets you add and change connections through a form.

![SSH HostCards window](screenshot.png)

Collapsed cards leave only titles and host names, so a long list fits on the screen:

![SSH HostCards window with collapsed cards](screenshot-collapsed.png)

## Features

- Each `Host` block is a card: the comment above it becomes the title, the parameters are shown as a tree.
- Commands for logging in, copying files, tunnels, keys and connection checks can be copied or run in a terminal.
- New connections and edits go through one form. Only the affected lines of the file change, and a backup is made before every save.
- The interface is in English, Simplified Chinese, Russian and German, with light and dark themes.

## Run from source

You need Node.js 22 or newer.

    npm install
    npm start

Run the tests with `npm test`.

## Build

`npm run build` builds the app for the current system into the `dist` folder.
For another system: `npm run build -- --platform=win32 --arch=x64` or `--platform=darwin --arch=arm64`.

The release archives are built by [GitHub Actions](.github/workflows/build.yml) from the code in this repository.
Every change to `main` and every pull request is tested and built for all three systems.
A tag such as `v0.7.0` must match the version in `package.json`. It creates a draft release with the archives, which is then published by hand.

The builds are not signed with a paid developer certificate, so macOS and Windows may show a warning at first launch.

## Code signing policy

Current builds are not signed. The project plans to apply to the SignPath Foundation program for open source projects. If it is accepted, the Windows builds will be signed under these terms: free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

- Committers and reviewers: [VikKing2000](https://github.com/VikKing2000)
- Approvers: [VikKing2000](https://github.com/VikKing2000)

Only archives built by GitHub Actions from this repository will be signed, and each release will be approved by hand.

### Privacy policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

SSH HostCards has no telemetry, accounts or automatic updates. It reads and changes the config file on your computer and keeps its settings and backups in the app data folder. A connection is made only when you run a command, by the `ssh` tools of your system.

## Commands

The underlined parts of a command (a file, a port) are examples. You can edit them in place before copying or running the command.

The "In terminal" button opens the system terminal in the working folder and runs the command there.
The working folder is `~/.ssh` by default, and you can choose another one above the login command.
On macOS the app that opens `.command` files is used, usually Terminal.

## Adding and editing connections

"New connection" adds a block at the start of the file, "Edit" on a card opens the same form.
Comment, host, HostName and user name are required, other parameters are added from a list.

- If the file starts with common settings, the new block goes right after them. Placed above, it would take them over, and they would stop applying to the other connections.
- Editing changes only the affected lines of the block. Other blocks, comments and commented-out parameters stay as they were.
- Blocks with a pattern, such as `Host *`, do not need HostName or a user name.
- Common settings, `Match` blocks and commented-out blocks cannot be changed through the form.
- Before every save the previous file is copied to the `backups` folder in the app data: `~/Library/Application Support/HostCards/backups` on macOS, `%APPDATA%\HostCards\backups` on Windows. The last 20 copies are kept.

## Settings

Use the "Settings" button, or Cmd+, on macOS and Ctrl+, on Windows. Changes apply immediately.

- Language: English, Simplified Chinese, Russian, German, or same as system. If the system language is not one of these, English is used.
- Appearance: light, dark, or same as system.

The texts are in `src/locales`, one file per language. All files have the same set of keys, which `test/i18n.test.js` checks.

## How the file is read

- A comment directly above `Host` becomes the card title, and its further lines become the description.
- Without a comment, the title is the name from `Host`.
- A commented-out parameter (`#ProxyCommand none`) is shown struck through.
- A fully commented-out block (`#Host …`) is shown as a gray card.
- Parameters before the first `Host` are collected in the "Common settings" card.
- Files from `Include` are not opened yet, only the path is shown.

## License

[MIT](LICENSE), © 2026 VikKing2000.
The builds include Electron and Chromium. Their licenses are in the archives next to the app.
