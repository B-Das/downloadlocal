import { readFileSync, writeFileSync } from "node:fs";
import { zipSync } from "fflate";
const files = ["manifest.json", "worker.js", "bridge.js"];
writeFileSync(
  "cloud-dist/still-photos.zip",
  zipSync(
    Object.fromEntries(
      files.map((f) => [f, readFileSync("photo-helper/" + f)]),
    ),
  ),
);
