import type { Run } from "../api";
import { LaunchWizard } from "./wizard/LaunchWizard";

/** The launch wizard with its own step, for a host without a router (the tests): the old props of the
 * one-page form, `initialLocation` and `copyFrom`, as the wizard's `start`. The app's routes use
 * `LaunchWizard` with the step of `/launch/<step>`. */
export function LaunchPage({
  initialLocation,
  copyFrom,
  ...rest
}: {
  onLaunched: (id: string) => void;
  recent?: Run[] | null;
  initialLocation?: string;
  copyFrom?: string;
  onClear?: () => void;
}) {
  return <LaunchWizard {...rest} start={{ location: initialLocation, from: copyFrom }} />;
}
