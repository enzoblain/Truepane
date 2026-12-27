/** Keeps what a command prints, for the tests to read. */
import { afterEach, beforeEach, mock } from "node:test";

/** What was printed since the test started. */
export const output = { printed: "", errors: "" };

/** Captures the console in each test of the file, then restores everything. */
export function captureOutput() {
  const { argv } = process;
  beforeEach(() => {
    output.printed = "";
    output.errors = "";
    mock.method(console, "log", (text) => {
      output.printed += `${text}\n`;
    });
    mock.method(console, "error", (text) => {
      output.errors += `${text}\n`;
    });
  });
  // Arguments and exit code are the script's, not the ones of the test file.
  afterEach(() => {
    process.argv = argv;
    process.exitCode = undefined;
    mock.restoreAll();
  });
}
