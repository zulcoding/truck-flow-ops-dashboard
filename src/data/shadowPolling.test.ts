import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchShadowSnapshot, resolveShadowUrl } from "./shadowPolling.ts";
import { SHADOW_REPLAY } from "./shadowReplay.ts";

const page = "https://example.test/dashboard/index.html?shadow=/status.json";

test("accepts relative and same-origin shadow URLs", () => {
  assert.equal(resolveShadowUrl("/status.json?camera=all", page)?.href, "https://example.test/status.json?camera=all");
  assert.equal(resolveShadowUrl("./status.json#tag", page)?.href, "https://example.test/dashboard/status.json");
  assert.equal(resolveShadowUrl("https://example.test/status.json", page)?.href, "https://example.test/status.json");
});

test("rejects cross-origin, credentialed, non-HTTP(S), and empty URLs", () => {
  for (const invalid of ["", "#fragment", "http://example.test/status.json", "https://example.test:444/status.json",
    "https://example.test.evil.test/status.json", "https://example.test@evil.test/status.json", "//evil.test/status.json",
    "\\\\evil.test\\status.json", "https://user@example.test/status.json", "data:application/json,{}", "file:///status.json",
    "blob:https://example.test/abc", "rtsp://example.test/102", "https://["]) {
    assert.equal(resolveShadowUrl(invalid, page), null, invalid);
  }
  assert.equal(resolveShadowUrl("/status.json", "file:///dashboard/index.html"), null);
});

test("fetch validates before sending and disallows redirects and credentials", async ({ mock }) => {
  const fetchMock = mock.method(globalThis, "fetch", async () => Response.json(SHADOW_REPLAY));
  const signal = new AbortController().signal;
  await assert.rejects(fetchShadowSnapshot("https://evil.test/sample.json", page, signal));
  assert.equal(fetchMock.mock.callCount(), 0);
  assert.deepEqual(await fetchShadowSnapshot("/status.json", page, signal), SHADOW_REPLAY);
  const [url, init] = fetchMock.mock.calls[0].arguments;
  assert.equal(String(url), "https://example.test/status.json");
  assert.equal(init?.mode, "same-origin");
  assert.equal(init?.redirect, "error");
  assert.equal(init?.credentials, "omit");
  assert.equal(init?.signal, signal);
  fetchMock.mock.mockImplementationOnce(async () => Response.json({}, { status: 503 }));
  await assert.rejects(fetchShadowSnapshot("/status.json", page, signal), /request failed/);
  fetchMock.mock.mockImplementationOnce(async () => Response.json({ wrong: "shape" }));
  await assert.rejects(fetchShadowSnapshot("/status.json", page, signal), /Invalid shadow snapshot/);
});
