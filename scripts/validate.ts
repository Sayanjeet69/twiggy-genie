import { readDataset, validate } from "./dataset.js";
try {
  const report = validate(readDataset());
  console.log(JSON.stringify(report, null, 2));
  if (report.errors.length) process.exitCode = 1;
} catch {
  console.error(
    "Unable to read dataset. Check data/ files and JSON or CSV syntax.",
  );
  process.exitCode = 1;
}
