import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeConnectUrl } from "../features/online-class/connect-url.ts";

test("localhost placeholder on a public page becomes live.<domain>", () => {
  assert.equal(
    normalizeConnectUrl("ws://localhost:7880", "https:", "arezoo-art-academy.ir"),
    "wss://live.arezoo-art-academy.ir",
  );
  assert.equal(
    normalizeConnectUrl("ws://127.0.0.1:7880", "https:", "www.arezoo-art-academy.ir"),
    "wss://live.arezoo-art-academy.ir",
  );
});

test("plain ws on an https page is upgraded to wss", () => {
  assert.equal(
    normalizeConnectUrl("ws://live.arezoo-art-academy.ir", "https:", "arezoo-art-academy.ir"),
    "wss://live.arezoo-art-academy.ir",
  );
  assert.equal(
    normalizeConnectUrl("ws://live.arezoo-art-academy.ir:7880", "https:", "arezoo-art-academy.ir"),
    "wss://live.arezoo-art-academy.ir",
  );
});

test("correct and local-dev addresses are untouched", () => {
  assert.equal(
    normalizeConnectUrl("wss://live.arezoo-art-academy.ir", "https:", "arezoo-art-academy.ir"),
    "wss://live.arezoo-art-academy.ir",
  );
  assert.equal(
    normalizeConnectUrl("ws://localhost:7880", "http:", "localhost"),
    "ws://localhost:7880",
  );
  assert.equal(normalizeConnectUrl("", "https:", "arezoo-art-academy.ir"), "");
});
