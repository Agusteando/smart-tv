# Sala TV for Windows

Open your personal **SalaTV.exe** once on the Windows PC already paired with your TV. It installs the bridge for the current account, starts it in the background, and opens the private Sala TV page. Windows runs the installed copy at sign-in. The installer has no setup wizard, source picker or permission questionnaire.

The private executable includes all 21 bridge modules and a verified copy of Node.js for Windows x64. Keep your existing Android platform tools and pairing under `%LOCALAPPDATA%\TVRemote`. The hosted relay still needs a signed-in browser tab. Windows security warnings, browser permissions and account sign-in are controlled by the operating system and browser.

## Settings and maintenance

- The first installation enables automatic startup, the browser tab, TV menu screenshots and local YouTube ad skipping. **Start → Sala TV Bridge** opens the optional controls. Changes to bridge permissions apply when the process next starts.
- The installer writes a per-user copy under `%LOCALAPPDATA%\Programs\SalaTV`. The Start menu and Startup shortcuts are checked after writing. If activation fails, the previous shortcuts are restored. The launcher checks the loopback port before starting a child. An existing listener is left alone until sign-out.
- Opening the downloaded installer again reuses a healthy installation of the same build. If a module is missing it creates a fresh copy and carries over the saved options. It never edits the original ZIP or TV pairing.
- To remove, disable startup in settings, sign out and back in, remove **Sala TV Bridge.lnk** from `shell:Programs`, and delete `%LOCALAPPDATA%\Programs\SalaTV`. To troubleshoot, see `inicio.log` in that folder.

## Private builds

This public repository holds the installer and the bridge source with sample configuration. Keep the original ZIP, intermediate archives and personalized executable private. The executable contains the relay URL and TV address. The former generic installer has been retired.

The following commands are for maintainers rebuilding the executable. Installation requires only the finished file. The build reads two validated settings from a trusted 2.10.1 backup. The runtime code comes from `bridge/`. The pinned Windows Node 24.24.0 binary and license are verified by SHA-256 and embedded at build time.

On a Windows build PC with .NET Framework 4.8 and Python 3, run

```bat
build.cmd "C:\private\Sala-TV-Windows-2.10.1.zip" test
```

On a Linux build host with Mono's 4.7.2 profile, Node 24 and Python 3, run

```sh
sh tools/test-mono.sh /private/Sala-TV-Windows-2.10.1.zip
```

Both builds produce `dist/SalaTV.exe`. Build outputs are ignored by Git. For an offline build, prepopulate `dist/cache` with the pinned `node.exe` and `LICENSE` listed in `tools/bundle.py`.

## Verification

Tests cover nested relay hostnames, the required panel module, archive validation, options, repair, rollback, port contention, startup failures and the bridge protocol. The Linux smoke test uses the staged release, a temporary profile and an ADB stand-in on an isolated host with port 38941 free. It never operates a TV. The Windows suite also reads back a temporary Windows shortcut. Actual sign-in, browser authentication and TV connectivity depend on the target PC.
