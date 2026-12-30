import { assert, it } from "@effect/vitest";
import type { ManagedPolicyDocument } from "@cctools/contracts/managedPolicy";
import * as RelayTracing from "@cctools/shared/relayTracing";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import { allowedFor, relayLayer } from "./relayTracing.ts";

const tracesTo = (policy?: ManagedPolicyDocument) =>
  Effect.service(RelayTracing.RelayClientTracer).pipe(
    Effect.provide(
      relayLayer(
        { serviceName: "chatandcode-server", runtime: "node", client: "environment-server" },
        (set) => Effect.sync(() => set("minimal")),
        { tracesUrl: "https://traces.example.com", tracesDataset: "relay", tracesToken: "token" },
      ).pipe(Layer.provide(ManagedPolicy.layerTest(policy)), Layer.provide(FetchHttpClient.layer)),
    ),
    Effect.map(Option.isSome),
  );

it.effect("a policy with telemetry off stops relay tracing to ChatAndCode Connect", () =>
  Effect.gen(function* () {
    assert.isTrue(yield* tracesTo());
    assert.isFalse(
      yield* tracesTo({
        schemaVersion: 1,
        organization: "Example Corp",
        limits: { telemetry: false },
      }),
    );
  }),
);

it("reports the server's relay tracing policy to clients", () => {
  assert.isTrue(allowedFor({}, undefined));
  assert.isFalse(allowedFor({ CHATANDCODE_TELEMETRY_ENABLED: "false" }, undefined));
  assert.isFalse(allowedFor({ CI: "true" }, undefined));
  assert.isTrue(allowedFor({ CI: "true", CHATANDCODE_TELEMETRY_ENABLED: "true" }, undefined));
  assert.isFalse(allowedFor({}, undefined, "off"));
  assert.isFalse(
    allowedFor({ CHATANDCODE_DESKTOP_SHELL_DISCOVERY_PENDING: "1" }, undefined, "full"),
  );
  assert.isFalse(
    allowedFor(
      { CHATANDCODE_TELEMETRY_ENABLED: "true" },
      { organization: "Example Corp", lockedSettings: [], limits: { telemetry: false } },
    ),
  );
});
