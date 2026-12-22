"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { thumbnails, candidates, extract } = require("../lib/thumbnail");

test("read embedded plate PNG from compressed 3MF archive", async () => {
  const zip = Buffer.from("UEsDBBQAAAAIAIhbll10H9aiPwAAAEQAAAAUAAAATWV0YWRhdGEvcGxhdGVfMi5wbmfrDPBz5+WS4mJgYOD19HAJAtKMIMzBAiS3yvAwASluTxfHkIpbyX/+yzMwMzMxvF/sOhMozODp6ueyzimhCQBQSwECFAAUAAAACACIW5ZddB/Woj8AAABEAAAAFAAAAAAAAAAAAAAAAAAAAAAATWV0YWRhdGEvcGxhdGVfMi5wbmdQSwUGAAAAAAEAAQBCAAAAcQAAAAAA", "base64");
  assert.match(await extract(zip, 2), /^data:image\/png;base64,iVBOR/);
  assert.equal(await extract(zip, 1), null);
  await assert.rejects(extract(Buffer.from("invalid")));
});

test("prefer reported paths and ignore delayed results after job changes", async () => {
  const report = { gcode_state: "RUNNING", gcode_file: "/sdcard/cache/Pot.3mf", subtask_name: "Pot" };
  assert.equal(candidates(report)[0], "/cache/Pot.3mf");
  assert.deepEqual(candidates({ subtask_name: "../bad" }), []);
  const pending = [], sent = [];
  const update = thumbnails({}, image => sent.push(image), () => new Promise(resolve => pending.push(resolve)));
  update(report);
  update(report);
  update({ ...report, task_id: "new" });
  assert.equal(pending.length, 2);
  pending[1]("new");
  pending[0]("old");
  await new Promise(resolve => setImmediate(resolve));
  update(null);
  assert.deepEqual(sent, [null, "new", null]);
});
