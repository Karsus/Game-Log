# Game-Log on TrueNAS

Push day-to-day work to `Dev`. When you want to offer a TrueNAS update, merge a pull request with **base `Publish/Online`** and **compare `Dev`**. Every push to `Publish/Online` runs the tests and builds a Linux amd64 image if they pass. A successful build of the current branch head publishes `ghcr.io/karsus/game-log:stable` and `sha-<full-commit-id>` for that same image. GitHub keeps the three most recent published builds. The workflow needs package admin access for retention. GitHub normally grants this to the repository that first publishes the package.

## Promote from PowerShell

Push the commits you want on `Dev`, then run the following from the repository root.

```powershell
.\Publish-GameLog.ps1
```

Add `-WhatIf` to fetch both branch tips and preview the promotion. The script uses the pushed `Dev` commit, fast-forwards `Publish/Online` when possible, and creates a merge commit if the branches have diverged and merge cleanly. A conflict or a concurrent change to the publish branch stops the push. An up-to-date branch skips the build.

## First install

Use the TrueNAS Apps screen to install `game-log` as a custom YAML app. Use `compose.yaml` as the template. Replace the Compose variables with the actual NAS LAN address, HTTPS port and absolute path to a private server environment file before pasting the YAML into the TrueNAS editor. The default HTTPS port is 24443. For a private GHCR package, configure a registry login for `ghcr.io` in Apps using a credential with package read access.

The private environment file needs the existing collection's `MONGO_URI` and a persistent random `SESSION_SECRET`. Carry over any optional integrations you use. Store this file outside shares accessible to other users. Caddy keeps its local certificate authority in the persistent `caddy_data` volume. On each client device, trust the public certificate from `/data/caddy/pki/authorities/local/root.crt` in the Caddy container.

Open `https://<nas-ip>:<port>/api/health` and confirm the status is `ok`. Sign in at the same origin and check a known collection record.

### Plain HTTP on a trusted home network

Use `compose.http.yaml` to bind the app directly to the NAS LAN address on port 24050. Set the environment file and NAS address as above. When switching an existing install, first update the app image to a build that supports `ALLOW_LAN_HTTP`, then edit the existing app and keep its MongoDB settings and session secret. Open `http://<nas-ip>:24050` to sign in. HTTP carries passwords and session cookies in cleartext. Keep this port on your trusted LAN.

## Updates and disk usage

When TrueNAS detects a changed image, select Game-Log in Apps and click **Update**. The NAS stays on the installed build until you update it. To select a previous retained build, use its `sha-<full-commit-id>` image tag. Check database compatibility before reverting the application.

To limit local image storage, place `retain-images.py` in an administrator-owned directory on a persistent dataset. Only the NAS administrator should be able to modify that directory or the script. Run `/usr/bin/python3 /absolute/path/retain-images.py` to preview cleanup. In TrueNAS **System → Advanced Settings → Cron Jobs**, schedule that command with `--apply` as root once daily. It keeps three distinct Game-Log images, including the stable tag and any versions used by running or stopped containers. If more than three builds are in use, they stay until the containers release them. MongoDB data and other apps are outside this cleanup.
