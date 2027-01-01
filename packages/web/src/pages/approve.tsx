import type { ConnectHarness } from "@uketsugi/contracts";
import { CodeBlock, Fold, Said } from "../ui.tsx";

/** What allows the server's tools beforehand, where the harness's add command has no option for it: what it allows, a command for one run, and the setting to write for good. */
export function Approve({ harness }: { harness: ConnectHarness }) {
  const { approve } = harness;
  if (approve === undefined) return null;
  return (
    <Fold title={`Allow the tools beforehand in ${harness.name}`} panel="space-y-3 pt-3">
      <p className="font-medium">For one run with nobody at the terminal, paste this:</p>
      <CodeBlock
        text={approve.once}
        label={`what allows the server's tools for one run of ${harness.name}`}
      />
      <p>
        <Said text={approve.once_says} />
      </p>
      <p className="font-medium">To keep it for every run:</p>
      <p>
        <Said text={approve.file} /> <Said text={approve.says} />
      </p>
      <CodeBlock
        text={approve.setting}
        label={`what to write to allow the server's tools in ${harness.name}`}
      />
    </Fold>
  );
}
