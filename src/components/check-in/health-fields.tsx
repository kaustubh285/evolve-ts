import { Group, NumberInput, Textarea } from "@mantine/core";
import { useCheckInFormContext } from "./form-context";

/**
 * Steps, body weight and notes. `children` renders between them — the check-in form puts the
 * day's workouts and health events there.
 */
export function HealthFields({ children }: { children?: React.ReactNode }) {
  const form = useCheckInFormContext();

  return (
    <>
      <Group grow align="flex-start">
        <NumberInput
          label="Steps"
          min={0}
          max={200_000}
          allowDecimal={false}
          allowNegative={false}
          thousandSeparator=","
          {...form.getInputProps("steps")}
        />
        <NumberInput
          label="Body weight"
          suffix=" kg"
          min={20}
          max={400}
          decimalScale={1}
          allowNegative={false}
          {...form.getInputProps("bodyWeightKg")}
        />
      </Group>
      {children}
      <Textarea
        label="Notes"
        autosize
        minRows={3}
        {...form.getInputProps("notes")}
      />
    </>
  );
}
