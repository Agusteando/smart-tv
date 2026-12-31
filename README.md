# Sala TV for Windows

[Download the Windows setup](https://github.com/Agusteando/smart-tv/raw/refs/heads/main/dist/SalaTV-Setup.exe) · [SHA-256](dist/SHA256SUMS)

Set up the existing Sala TV bridge once. Each time you sign in, Windows starts the local bridge in the background and can open your private Sala TV tab. The browser must be signed in to the correct account. Leave the tab open for the remote to work.

## Install

1. On the Windows PC that already controls your TV, open **SalaTV-Setup.exe**. This build is unsigned. You can check the published SHA-256 or build it locally.
2. Check the source path and the private site displayed in the Spanish setup window. Only use a trusted copy. If automatic discovery misses it, select **Buscar…** and choose your original ZIP, `Sala-TV.cmd` or `bridge.cjs`.
3. Leave **Iniciar el puente al entrar en Windows** and the browser option checked. Review the two permissions for menu screenshots and local YouTube ad skipping. Select **Instalar**.

If the old bridge is still running, setup leaves it alone. The new settings take effect the next time the installed bridge starts. Sign out and back in, then check that the Sala TV tab connects without running the old launcher. The bridge starts at interactive sign-in, so it cannot serve the signed-in browser before anyone logs in.

## What gets installed

- Designed for 64-bit Windows 10/11 with .NET Framework 4.7.2 or later. Setup uses the current account and standard Windows Start menu and Startup shortcuts.
- The public repository contains the Windows installer, host, build scripts and tests. Supply your existing private Sala TV 2.10.1 package locally. The importer also recognizes 2.10 with the same modules. The code checks compatibility. It cannot establish the authenticity of your original files.
- Setup looks for a running bridge in the current Windows session, the installer folder, Downloads, Desktop, Documents and the local TVRemote folder. It can read a matching ZIP directly. It copies the runtime files to a dedicated folder under `%LOCALAPPDATA%\Programs\SalaTV`. The installer never uploads your bridge or configuration.
- Keep the existing ADB installation and pairing data in place, including `%LOCALAPPDATA%\TVRemote`. The installed copy is independent of the original Downloads folder. Keep your original ZIP as a backup.
- Setup shows which local Node.js executable it will copy. If needed, it downloads [Node.js 24.24.0 for Windows x64](https://nodejs.org/dist/v24.24.0/win-x64/node.exe) and verifies its [published SHA-256](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt). The private runtime is a snapshot. Reinstall from an updated trusted runtime to apply Node security updates.
- Setup validates the script with Node before writing shortcuts. A failed launch restores the previous shortcut files. A busy loopback port prevents a second launch. The port check sends no commands and cannot establish that the TV itself is reachable.

## Manage or remove

Search for **Sala TV Bridge** in Start. Use **Abrir Sala TV** to reconnect. To disable automatic startup, clear the sign-in option and select **Guardar cambios**. Changes to permissions apply when the bridge next starts. Closing the settings window leaves the background bridge running.

If startup fails, check that Windows allows the startup item, that your default browser has the correct session, and that another app is not using port 38941. **Ver instalación** opens the program folder containing `inicio.log`. The host records lifecycle events and error types there.

To remove the installer-managed files, first turn off automatic startup, then sign out and back in. Remove **Sala TV Bridge.lnk** from `shell:Programs` and delete `%LOCALAPPDATA%\Programs\SalaTV`. The original manual launcher and TV pairing remain available.

## Build and verify

- Windows with .NET Framework 4.8 and Node on PATH — run `build.cmd test`. The Windows-only check creates and reads a temporary shortcut without registering it for startup.
- Mono with the .NET 4.7.2 profile, Node and Python 3 — run `sh tools/test-mono.sh`.
- The automated suite uses synthetic bridge files and a real Node process on an ephemeral loopback port. No television or account is required. A sign-in cycle on the target PC is the final end-to-end check.
