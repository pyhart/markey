import { test } from "node:test"; import { setup, teardown } from "./helpers.ts";
test("migrations run on an empty database", async () => { await setup(); await teardown(); });
