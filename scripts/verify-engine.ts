import { runRemediationAgent } from "../src/lib/agent";
import { DEMO_SITES } from "../src/lib/demos";
import { applyPatchesToHtml } from "../src/lib/patcher";
import { runWcagAudit } from "../src/lib/wcag-engine";

async function main() {
  console.log("=== AccessFix Engine Verification ===\n");

  let allPassed = true;

  for (const demo of DEMO_SITES) {
    const res = await runRemediationAgent({ mode: "demo", demoId: demo.id });
    const fixedCount = res.beforeAudit.totalIssues - res.afterAudit.totalIssues;
    console.log(
      `[${demo.name}] ${res.beforeAudit.score}/100 (${res.beforeAudit.grade}, ${res.beforeAudit.totalIssues} issues) -> ${res.afterAudit.score}/100 (${res.afterAudit.grade}, ${res.afterAudit.totalIssues} remaining)`
    );
    console.log(
      `  Fixed: ${fixedCount} | Patches: ${res.patches.length} | Iterations: ${res.iterationsCompleted} | Self-corrected: ${res.selfCorrectionTriggered} | SR blockers removed: ${res.screenReader.blockersRemoved}`
    );
    if (res.afterAudit.issues.length > 0) {
      console.log(
        `  Remaining:`,
        res.afterAudit.issues.map((i) => `${i.ruleId} @ ${i.selector} (${i.evidence.fgColor} on ${i.evidence.bgColor})`)
      );
    }
    if (res.afterAudit.score < 85 || res.afterAudit.score <= res.beforeAudit.score) {
      console.error(`  FAIL: score did not improve sufficiently for ${demo.id}`);
      allPassed = false;
    }

    // Verify human-in-the-loop toggle reversibility
    const halfPatches = res.patches.map((p, idx) => ({ ...p, enabled: idx % 2 === 0 }));
    const partialHtml = applyPatchesToHtml(res.originalHtml, halfPatches);
    const partialAudit = runWcagAudit(partialHtml);
    console.log(`  Toggle check (50% patches enabled): ${partialAudit.score}/100 (${partialAudit.totalIssues} issues)`);
    console.log("");
  }

  // Adversarial specificity test (inline !important low-contrast + duplicate ids)
  const adversarial = `<!DOCTYPE html><html><head><style>.note { color: #111111 !important; }</style></head><body><p class="note" style="color:#cccccc;background:#ffffff">Hard to read</p><input id="x" placeholder="First"><input id="x" placeholder="Second"></body></html>`;
  const advRes = await runRemediationAgent({ mode: "html", html: adversarial });
  console.log(
    `[Adversarial] ${advRes.beforeAudit.score} -> ${advRes.afterAudit.score} | Remaining: ${advRes.afterAudit.totalIssues} | Iterations: ${advRes.iterationsCompleted} | Self-corrected: ${advRes.selfCorrectionTriggered}`
  );
  if (advRes.afterAudit.issues.length > 0) {
    console.log(`  Adv remaining:`, advRes.afterAudit.issues.map((i) => `${i.ruleId} @ ${i.selector}`));
  }

  if (!allPassed) {
    process.exit(1);
  }
  console.log("\nALL DEMO CHECKS PASSED.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
