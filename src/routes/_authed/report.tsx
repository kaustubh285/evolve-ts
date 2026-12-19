import { Alert, Button, Checkbox, Group, Stack } from "@mantine/core";
import { DatePickerInput } from "@mantine/dates";
import { createFileRoute } from "@tanstack/react-router";
import { Check, Copy, Download } from "lucide-react";
import { useState } from "react";
import { PageWrapper } from "#/components/page-wrapper";
import { addDays, todayIso } from "#/lib/dates";
import { reportFileName } from "#/lib/report";
import {
  REPORT_DEFAULT_DAYS,
  REPORT_MAX_DAYS,
  reportInput,
} from "#/lib/zod-schemas/report";
import { getReport } from "#/server/report.functions";

// The report export (R1): pick dates, then download or copy the JSON to share with a
// Claude chat by hand. Built on request, never stored.
export const Route = createFileRoute("/_authed/report")({
  component: RouteComponent,
  loader: ({ context }) => ({ today: todayIso(context.timeZone) }),
});

function RouteComponent() {
  const { today } = Route.useLoaderData();
  const [from, setFrom] = useState<string | null>(
    addDays(today, -(REPORT_DEFAULT_DAYS - 1)),
  );
  const [to, setTo] = useState<string | null>(today);
  const [includeMeals, setIncludeMeals] = useState(false);
  const [includeHealth, setIncludeHealth] = useState(false);
  const [busy, setBusy] = useState<"download" | "copy" | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = reportInput.safeParse({
    from,
    to,
    includeMeals,
    includeHealth,
  });
  const invalid = parsed.success ? null : parsed.error.issues[0]?.message;

  /** The report as pretty JSON text. */
  async function fetchJson() {
    if (!parsed.success) throw new Error(invalid ?? "Check the dates");
    const report = await getReport({ data: parsed.data });
    return JSON.stringify(report, null, 2);
  }

  async function download() {
    if (!parsed.success) return;
    setBusy("download");
    setError(null);
    try {
      const blob = new Blob([await fetchJson()], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = reportFileName(parsed.data.from, parsed.data.to);
      a.click();
      // Not straight away: Safari can cancel the download (or save an empty file) if
      // the link is gone before it starts.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't build the report");
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    setBusy("copy");
    setError(null);
    setCopied(false);
    try {
      // Safari only lets a tap write to the clipboard if the write starts during the tap,
      // so hand it the text as a promise (ClipboardItem) instead of awaiting it first.
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        const text = fetchJson().then(
          (t) => new Blob([t], { type: "text/plain" }),
        );
        await navigator.clipboard.write([
          new ClipboardItem({ "text/plain": text }),
        ]);
      } else await navigator.clipboard.writeText(await fetchJson());
      setCopied(true);
    } catch (e) {
      setError(
        e instanceof Error && e.name !== "NotAllowedError"
          ? e.message
          : "Couldn't copy. Try Download instead.",
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <PageWrapper
      size="sm"
      title="Export a report"
      description={`Sleep, food, steps, weight and workouts for the dates you pick, as JSON to share with Claude. Totals and summaries, at most ${REPORT_MAX_DAYS} days.`}
    >
      <Stack gap="md">
        <Group grow align="flex-start">
          <DatePickerInput
            label="Start date"
            value={from}
            onChange={(v) => {
              setFrom(v);
              setCopied(false);
            }}
            maxDate={to ?? today}
            valueFormat="D MMM YYYY"
          />
          <DatePickerInput
            label="End date"
            value={to}
            onChange={(v) => {
              setTo(v);
              setCopied(false);
            }}
            minDate={from ?? undefined}
            maxDate={today}
            valueFormat="D MMM YYYY"
          />
        </Group>

        <Checkbox
          label="Include what I ate"
          description="Each meal's description, not just counts and protein."
          checked={includeMeals}
          onChange={(e) => {
            setIncludeMeals(e.currentTarget.checked);
            setCopied(false);
          }}
        />
        <Checkbox
          label="Include health events and medication"
          description="Type, severity and duration of events; medication names and doses. Never notes."
          checked={includeHealth}
          onChange={(e) => {
            setIncludeHealth(e.currentTarget.checked);
            setCopied(false);
          }}
        />

        {(error || invalid) && (
          <Alert color="red" variant="light">
            {error ?? invalid}
          </Alert>
        )}

        <Group grow>
          <Button
            size="lg"
            leftSection={<Download size={18} />}
            onClick={download}
            loading={busy === "download"}
            disabled={!parsed.success || busy !== null}
          >
            Download
          </Button>
          <Button
            size="lg"
            variant="light"
            leftSection={copied ? <Check size={18} /> : <Copy size={18} />}
            onClick={copy}
            loading={busy === "copy"}
            disabled={!parsed.success || busy !== null}
          >
            {copied ? "Copied" : "Copy"}
          </Button>
        </Group>
      </Stack>
    </PageWrapper>
  );
}
