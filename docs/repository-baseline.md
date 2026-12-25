# Package checks

Follow the [build instructions](../README.md#build-from-source).
The package contains the manifest, binary, bundled reader, CSS, worker,
font and decoder resources, license notices and checksums. The verifier
compares the inventory with the pinned distribution. It excludes QuickJS.
The verifier rejects development files.

Use the same archive for installation, lifecycle checks and browser tests.
Record its SHA-256 digest, platform, plugin and host revisions, and any
checks that could not run. Do not publish from a local test run.
