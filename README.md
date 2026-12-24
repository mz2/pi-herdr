# Herdr

Follow a Herdr workspace together in Pi Roam. Open the dashboard or keep the board beside a conversation. **Needs input** filters for blocked agents. A participant can choose **I’ll review** so everyone else knows somebody is looking at that pane.

## Install on the Pi Roam server

Install the plugin on the machine running the Pi server. If the Mac app connects to a remote Pi, the remote machine also runs the feed receiver. The plugin has been installed on Pi Roam 1.10.0 and 1.11.0 and tested with Herdr 0.9.0.

In **Settings → Plugins → Add plugin**, enter this source and review the installation as the Pi owner.

```text
git:github.com/mz2/pi-herdr@v0.1.0
```

Alternatively, use the CLI for the running Pi instance.

```sh
pi-roam plugin install git:github.com/mz2/pi-herdr@v0.1.0
```

The tag pins this version. Pi plugins run with the server account’s access. Enable the transcript plugin if prompted. If you already installed this plugin from a folder, keep that installation or remove its source before adding the GitHub one. Pi only loads one copy of a plugin name.

## Create a board

1. In **Coding**, open Settings for the session you want to share. Choose **New here → Herdr board**.
2. Open the board to copy its 32-character code. Check who inherits access before connecting a feed.
3. Open **+ → Herdr** beside that session, or open the board directly. For a dashboard in Global, create the board in Global Settings and choose **Home → Herdr**. Each view lists boards created in that place.

## Get the feed helper

The plugin displays a feed that you start separately. On the Pi server and the Herdr host, get a copy of the helper. Skip this step wherever you already have the release folder.

```sh
mkdir -p ~/Developer
git clone --branch v0.1.0 --depth 1 https://github.com/mz2/pi-herdr.git ~/Developer/pi-herdr
```

You can also extract the [release ZIP](https://github.com/mz2/pi-herdr/releases/download/v0.1.0/pi-herdr-0.1.0.zip) into `~/Developer`. To install entirely from a local folder, use its full path as the plugin source and keep the folder in place. The helper runs directly from that folder without an npm install. It was tested with Node.js 24.22.1 and 26.15.1.

## Connect a remote Herdr session

Keep a copy of the folder on both hosts. Run these commands on the **Pi server** as the account running Pi. Substitute your SSH destination. The remote shell needs `node` on its path.

```sh
cd ~/Developer/pi-herdr
remote=user@herdr-host
ssh -T "$remote" 'cd ~/Developer/pi-herdr && node bin/feed.ts --socket ~/.config/herdr/herdr.sock --list'
```

For a named session, replace the socket in both commands with `~/.config/herdr/sessions/NAME/herdr.sock`. Choose the workspace ID and exact label from the list. Replace the three example values below with the board code, workspace ID and label.

```sh
code=PASTE_BOARD_CODE
ssh -T "$remote" 'cd ~/Developer/pi-herdr && node bin/feed.ts --socket ~/.config/herdr/herdr.sock --workspace w1 --label "Pi demo" --stdout' |
  node bin/feed.ts --receive --board "$code"
```

Leave this running. Ctrl-C stops the feed. SSH carries the selected data in one direction. No socket forwarding or additional listening port is needed. Use a trusted SSH host and keep both clocks synchronized.

If Herdr and Pi share the same account and machine, skip SSH. From the extracted folder run the following commands.

```sh
socket="$HOME/.config/herdr/herdr.sock"
node bin/feed.ts --socket "$socket" --list
node bin/feed.ts --socket "$socket" --workspace w1 --label "Pi demo" --board "$code"
```

## Choose what to share

- The publisher sends workspace, tab and pane labels, agent names and status for **all panes in the chosen workspace**, including new panes. Review labels first. By default the publisher never calls `pane.read`.
- To add a preview, insert `--preview term_…` using one terminal ID from `--list` on the Herdr side. This sends up to 12 visible lines and 4,096 characters. **Every reader receives that text even with the preview collapsed.** It may contain secrets. Stop and restart without the flag to turn it off.
- Give people **Viewer** to follow or **Participant** to claim and release reviews. A review belongs to one participant for up to five minutes for that pane and status. Markers live in the Pi plugin process and disappear on restart. The board cannot type, run commands or approve prompts in Herdr.
- Run one publisher per board. The code identifies a local file. Writing it requires access to the Pi server account. The receiver replaces `~/.local/state/pi-herdr/CODE.json` privately on each update and removes its file on normal shutdown. If killed abruptly, the last frame may remain on disk. A stale board hides pane data after updates stop.
- The publisher samples every two seconds. If the board stays offline, check the board code, the receiver account and its home directory. If stale, check the connection and clocks. After a Herdr restart or workspace rename, run `--list` again and reconnect. Frames over 128 KiB or 128 panes are rejected.

## Development

Use Node.js 26.15.1 or later. Run `npm ci`, `npm run check`, `npm test` and `npm run test:page`. The tests use a temporary Herdr socket, Pi’s permission runtime and a browser DOM. They do not connect to your Herdr server.
