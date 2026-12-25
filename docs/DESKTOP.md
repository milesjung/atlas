# Atlas menu bar launcher for macOS

This optional app starts the production checkout and opens [Atlas in your default browser](http://127.0.0.1:3000/). It uses the same Atlas workspace and sign-in flow as the [Terminal instructions](../README.md#start).

## Package locally

Use a trusted checkout with dependencies installed and a successful production build (`npm ci` and `npm run build`). Install the macOS Command Line Tools or Xcode with Swift, Node 24 and the standard npm installation alongside Node. From the checkout, choose a new absolute path in an existing directory you control.

```sh
node scripts/package-macos.mjs /absolute/path/Atlas.app
```

For example, use `"$HOME/Atlas.app"`. Packaging compiles a native launcher for this Mac, checks the property list, and applies and verifies a local ad hoc signature. No server or browser starts during packaging. Existing destinations are refused. If packaging fails after creating a partial bundle, inspect it and use a fresh path for the next attempt.

## Launch and quit

1. Stop any previous Atlas process. Double-click the app. If macOS prompts for access to the checkout in Documents, allow it only for your own trusted build.
2. Wait for **Atlas** in the menu bar. **Open Atlas** reopens the browser. Use **Settings → Continue with ChatGPT** for sign-in. The launcher stores no credentials and performs no automatic sign-in.
3. Finish active work before choosing **Stop Atlas and Quit**. Closing the browser leaves the server running. Quitting requests shutdown and can interrupt pending work.

The launcher runs `npm start` on IPv4 loopback port 3000. It refuses a busy port, including another copy of Atlas. Before opening the browser it uses macOS `lsof` and `ps` to check the listener address and process ancestry. If verification fails within 30 seconds, check for a leftover process, then run `npm start` in Terminal to see startup errors. The launcher discards server output. Use Terminal for custom ports or a custom data directory. The launcher starts with a minimal environment and normally uses `~/.atlas`.

## Trust and maintenance

The app contains absolute paths to the checkout, Node and npm. Keep those files, the production build, installed dependencies, npm configuration and local environment files under your control. They can execute code or affect startup with your user permissions. Local port checks do not protect against a hostile local account. The app has no bundled runtime, installer, automatic updates or distribution notarization.

Rebuild the checkout after source changes. Package a new launcher after moving the checkout, changing the launcher or replacing Node or npm at a different path. Removing the app leaves the checkout and local data intact.
