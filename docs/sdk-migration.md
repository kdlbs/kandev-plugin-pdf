# Build inputs

This plugin started from kdlbs/kandev-plugin-template at `972ead9`.
Both installed SDK release records for 0.4.0 specify Kandev 0.103.0
and support manifest API 2. File viewers use this API. The manifest
declares one PDF viewer and requests no additional capabilities.

Use the published Go module and npm package. Run `make sdk-check` with
the installed packages after changing either version. The packaging
tool uses the separate host revision in `.kandev-tooling-ref`.

PDF.js 6.5.438 supplies both the display library and the worker.
On upgrade, retest the worker error messages and the text layer styles.
The renderer checks image and stream failures to avoid displaying a
partial page. Run `make test-renderer` and both host browser projects.
