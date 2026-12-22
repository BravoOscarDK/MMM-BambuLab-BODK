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

test("use the local project URL and plate file when param is unrelated", () => {
  const update = thumbnails({}, () => {}, async (config, paths, plate) => {
    received = [paths[0], plate];
    return null;
  });
  let received;
  update({ gcode_state: "running", url: "file:///mnt/sdcard0/cache/My%20Pot.3mf",
    param: "other", gcode_file: "Metadata/plate_2.gcode" });
  assert.deepEqual(received, ["/cache/My Pot.3mf", 2]);
  assert.deepEqual(candidates({ url: "ftp:///sdcard/cache/A.3mf" }).slice(0, 1), ["/cache/A.3mf"]);
  for (const url of ["https://example.org/A.3mf", "file:///cache/%2e%2e/A.3mf", "file:///A%0A.3mf"])
    assert.deepEqual(candidates({ url }), []);
});
