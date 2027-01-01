/**
 * The person's own switch for the model that reads their sessions, on a server whose edition has
 * one: what is sent, to what, what is kept and what is deleted, said before the button.
 */
import { useQuery } from "@tanstack/react-query";
import { capabilitiesQuery, readingQuery, setReading } from "../api.ts";
import { useChange } from "../shell.tsx";
import { Button, Card } from "../ui.tsx";

export function ReadingSwitch() {
  const offered = useQuery(capabilitiesQuery).data?.features.reading === true;
  const reading = useQuery({ ...readingQuery, enabled: offered }).data;
  const change = useChange(
    (csrf, on: boolean) => setReading(on, csrf),
    (client) => client.invalidateQueries({ queryKey: ["reading"] }),
  );
  if (!offered || reading === undefined) return null;
  const { on, model } = reading;
  return (
    <Card label="Reading your sessions">
      <div className="space-y-2 p-4">
        <h2 className="font-semibold">Reading your sessions: {on ? "on" : "off"}</h2>
        <p>
          {on
            ? `At the end of each session, the model ${model} reads what you typed and what your agent answered in each turn, and writes down facts from it. `
            : `Nothing you type or your agent answers is kept or read by the model ${model}, whatever your plugin sends. `}
          {on
            ? "The facts are kept; the words are deleted once read. A password you type into a prompt is sent to the model too."
            : "Turning it off deleted the words that were waiting to be read; facts already written stay."}
        </p>
        <Button
          tone={on ? "danger" : "primary"}
          size="sm"
          disabled={change.isPending}
          onClick={() => change.mutate(!on)}
        >
          {on ? "Turn off" : "Turn on"}
        </Button>
      </div>
    </Card>
  );
}
