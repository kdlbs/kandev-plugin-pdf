# PDF viewer for Kandev

Read PDF reports and drawings in **Files** or in an expanded chat preview.
The viewer runs in the browser and leaves the original file unchanged.

## Compatibility

- Kandev **0.103.0 or later** with native file viewer support.
- Plugin version **0.1.0** uses manifest API 2 and plugin SDK 0.4.0.
- The full package supports Linux and macOS on x64 and arm64, and Windows
  on x64. Choose the platform of the Kandev server, even when you read
  the document on a phone.

## Installation

This preview is available as source. There is no published release or
marketplace entry yet. If you have a trusted build of the plugin, go
directly to step 3.

1. Get the source containing `manifest.yaml`. While the implementation
   PR is open, open its **Commits** tab, browse the files at the latest
   commit, and select **Code → Download ZIP**. Extract the ZIP.
2. Follow [Build from source](#build-from-source) in the extracted directory.
3. In Kandev, open **Settings → Plugins**. Select **Install plugin**,
   choose the upload tab and select `kandev-plugin-pdf-0.1.0.tar.gz`.
   Upload the package as built. A GitHub source ZIP cannot be installed.
4. Open a file with the `.pdf` extension in **Files**, or expand a PDF
   preview in chat. Check the path before you grant access to an external file.

## Reading a PDF

| To | Action |
| --- | --- |
| Change pages | Scroll, use the arrows, or enter a page number and press Enter. |
| Change the scale | Use the zoom buttons, **Fit width** or **Fit page**. On a phone, open **Zoom** or pinch the page. |
| Copy text | Select text on the page and use the system Copy command. |
| Search | Open **Find** and enter a phrase. Search ignores case. Enter goes to the next match and Shift+Enter goes back. |
| Return to the page controls | Close Find or Zoom, or press Escape. |

For example, enter `maximum load` to find `Maximum load`. The count shows
your position among the matches. Going past the last match returns to the first.

## Permissions and privacy

Kandev controls access to the selected file. The plugin requests no extra
host capabilities. It receives the file bytes from Kandev and renders them
with the bundled PDF.js library and worker. It loads its own fonts, character
maps and decoders from the installed package.

The viewer does not send documents or searches to a third party or an agent.
It keeps extracted text, queries and reading position in memory for the
current preview. Copying text puts it on your system clipboard. PDF links,
scripts and forms are inactive. Install only packages you trust. Native
plugins run code on the Kandev server and in the browser.

## Limits and recovery

- Each PDF can contain up to 2,000 pages and use up to 64 MiB. The viewer
  limits individual images and page canvases to 4,194,304 pixels. It uses
  a 256 MiB memory estimate. Actual browser memory use can differ.
- Password entry, editing, annotations and OCR are unavailable. Use an
  authorized unlocked copy for a protected file. Image-only pages remain
  readable, but **Find** needs extractable text.
- **Search incomplete** means that extraction failed or a limit was reached.
  The viewer allows up to 10,000 matches. Try a more specific phrase.
  You can keep reading even when search is incomplete.
- If the file is damaged, obtain a complete copy. If the viewer times out
  or is unavailable, close the preview and reopen it. For a preview limit
  error, try a smaller PDF or reduce the image resolution.

## Build from source

Use Git, GNU Make, Go 1.26, Node.js 24 and npm in a Unix shell. Run the
commands from the plugin root. The first build needs network access to
download the dependencies and Kandev packaging tools.

```sh
npm ci --ignore-scripts
git clone --filter=blob:none --no-checkout https://github.com/kdlbs/kandev.git .build/kandev-tooling
git -C .build/kandev-tooling sparse-checkout set apps/backend pluginsdk
git -C .build/kandev-tooling checkout --detach "$(cat .kandev-tooling-ref)"
make verify-package-host
make -s package-file
```

The last command prints the archive name. The archive is in the plugin
root and works on the build machine's platform. For a later build, reuse
the checkout at the pinned revision. Run `make verify-package` to replace
the archive with a package for all five platforms.

## Development and testing

The reader is in `src/`. The server in `server/` provides the plugin
lifecycle. The tests generate small PDF fixtures locally.

After installing dependencies, check the SDK, Go code, reader and real
Chromium worker.

```sh
make sdk-check check-format vet test audit build
npx playwright install chromium
make test-renderer
```

On Linux x64, run `sh scripts/test-minimum-host.sh` after packaging.
It downloads Kandev 0.103.0, checks its checksum and tests the archive
in a temporary host.

For end-to-end testing, set `KANDEV_HOST_SOURCE` to the absolute path of a
full [Kandev checkout](https://github.com/kdlbs/kandev). Install the host
workspace dependencies with `pnpm install --frozen-lockfile` from its
`apps/` directory. From the plugin root, run `node scripts/test-host.mjs`.
The runner installs the archive in isolated desktop and emulated phone
sessions, then removes its temporary specs. Set `PDF_EVIDENCE` to an
absolute directory to retain captures and traces.

See the [build inputs](docs/sdk-migration.md) and
[package checks](docs/repository-baseline.md).
