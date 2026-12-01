// The UI kit showcase (`?go=kit`): every piece of shell/ui and the Mantine controls the theme styles,
// in light and dark, so a page's look can be judged in one place.
import { ActionIcon, Button, Chip, Group, NumberInput, SegmentedControl, Select, Stack, Switch, Tabs, TextInput, useMantineColorScheme } from "@mantine/core";
import { type ReactNode, useState } from "react";
import { Icon } from "../icons";
import { FormError, IconChip, SectionCard, type SectionName, Tag, type TagTone } from "../shell/ui";
import "../shell/shell.css";

const SECTIONS: SectionName[] = ["home", "runs", "launch", "catalog", "environments", "brand"];
const TONES: TagTone[] = ["neutral", "brand", "info", "ok", "warn", "danger", "paused"];

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="kit-row">
      <span className="kit-label">{label}</span>
      <Group gap="sm" wrap="wrap" align="center">
        {children}
      </Group>
    </div>
  );
}

function SchemeSwitch() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  return (
    <SegmentedControl
      aria-label="Colour scheme"
      value={colorScheme === "dark" ? "dark" : "light"}
      onChange={(v) => setColorScheme(v as "light" | "dark")}
      data={[
        { value: "light", label: "Light" },
        { value: "dark", label: "Dark" },
      ]}
    />
  );
}

export function KitShowcase() {
  const [view, setView] = useState("cards");
  const [on, setOn] = useState(true);
  const [chips, setChips] = useState(["nextflow"]);
  return (
    <div className="kit-page">
      <header className="kit-head">
        <IconChip icon="sliders" size="lg" />
        <div className="kit-head-text">
          <h1 className="kit-title">UI kit</h1>
          <p className="sp-sub">One look for buttons, controls, tags, chips and cards.</p>
        </div>
        <SchemeSwitch />
      </header>

      <SectionCard icon="play" section="launch" title="Buttons" description="Primary is filled; secondary is light or default; red only for danger.">
        <Row label="Variants">
          <Button variant="filled">Primary</Button>
          <Button>Secondary (light)</Button>
          <Button variant="default">Default</Button>
          <Button variant="subtle">Subtle</Button>
          <Button color="failed" variant="filled">Delete run</Button>
          <Button color="failed" variant="light">Cancel run</Button>
          <Button color="failed" variant="default">Remove</Button>
        </Row>
        <Row label="With icon">
          <Button variant="filled" leftSection={<Icon name="play" />}>New launch</Button>
          <Button variant="default" leftSection={<Icon name="download" />}>Export</Button>
          <Button variant="light" rightSection={<Icon name="arrowRight" />}>Next: parameters</Button>
        </Row>
        <Row label="Sizes and states">
          <Button variant="filled" size="md">Medium</Button>
          <Button variant="filled" size="sm">Small (default)</Button>
          <Button variant="filled" disabled>Disabled</Button>
          <Button variant="filled" loading>Loading</Button>
          <Button variant="default" disabled>Disabled</Button>
        </Row>
        <Row label="Icon buttons">
          <ActionIcon aria-label="Copy"><Icon name="copy" /></ActionIcon>
          <ActionIcon variant="default" aria-label="Reload"><Icon name="reload" /></ActionIcon>
          <ActionIcon variant="light" aria-label="Filter"><Icon name="filter" /></ActionIcon>
          <ActionIcon variant="default" color="failed" aria-label="Delete"><Icon name="trash" /></ActionIcon>
          <ActionIcon variant="subtle" aria-label="More"><Icon name="more" /></ActionIcon>
        </Row>
      </SectionCard>

      <SectionCard icon="sliders" section="environments" title="Controls" description="One height (36 px) and one radius family.">
        <Row label="Segmented">
          <SegmentedControl
            aria-label="View"
            value={view}
            onChange={setView}
            data={[
              { value: "cards", label: "Cards" },
              { value: "table", label: "Table" },
            ]}
          />
          <SegmentedControl aria-label="Engine" defaultValue="all" data={["All", "Nextflow", "Snakemake"]} />
        </Row>
        <Row label="Switch">
          <Switch label="Follow the log" checked={on} onChange={(e) => setOn(e.currentTarget.checked)} />
          <Switch label="Off" />
          <Switch label="Disabled" disabled />
        </Row>
        <Row label="Chips">
          <Chip.Group multiple value={chips} onChange={setChips}>
            <Chip value="nextflow">Nextflow</Chip>
            <Chip value="snakemake">Snakemake</Chip>
            <Chip value="mine">Mine</Chip>
          </Chip.Group>
        </Row>
        <Row label="Fields">
          <Select aria-label="Compute" data={["This machine", "EMBL SLURM"]} defaultValue="This machine" w={200} />
          <TextInput aria-label="Run name" placeholder="Run name" w={200} />
          <NumberInput aria-label="CPUs" defaultValue={8} w={100} />
          <TextInput aria-label="Name" label="With a field error" defaultValue="rna seq" error="Use letters, digits and dashes." w={240} />
        </Row>
        <Row label="Tabs">
          <Tabs defaultValue="overview">
            <Tabs.List>
              <Tabs.Tab value="overview">Overview</Tabs.Tab>
              <Tabs.Tab value="logs">Logs</Tabs.Tab>
              <Tabs.Tab value="results">Results</Tabs.Tab>
            </Tabs.List>
          </Tabs>
        </Row>
      </SectionCard>

      <div className="kit-two">
        <SectionCard icon="tag" section="catalog" title="Tags" description="Light, sentence case, one radius.">
          <Row label="Tones">
            {TONES.map((t) => (
              <Tag key={t} tone={t}>
                {t[0].toUpperCase() + t.slice(1)}
              </Tag>
            ))}
          </Row>
          <Row label="With icon">
            <Tag tone="ok" icon="check">Succeeded</Tag>
            <Tag tone="danger" icon="cross">Failed</Tag>
            <Tag tone="warn" icon="alert">Needs review</Tag>
            <Tag tone="brand" icon="shield">Multi-user</Tag>
            <Tag icon="server">SLURM</Tag>
          </Row>
        </SectionCard>
        <SectionCard icon="home" section="home" title="Icon chips" description="One light style, coloured by section.">
          <Row label="Sections">
            {SECTIONS.map((s) => (
              <IconChip key={s} icon="home" section={s} size="lg" />
            ))}
          </Row>
          <Row label="Sizes">
            <IconChip icon="runs" size="sm" />
            <IconChip icon="runs" size="md" />
            <IconChip icon="runs" size="lg" />
            <IconChip icon="runs" size="xl" />
          </Row>
        </SectionCard>
      </div>

      <div className="kit-two">
        <SectionCard
          icon="server"
          section="environments"
          title="Section card with an error"
          description="The form-level error sits under the header."
          error="The server could not save this profile: the account is not allowed on this cluster."
          actions={<Button variant="default">Cancel</Button>}
        >
          <TextInput label="Profile name" defaultValue="standard" />
          <Group mt="md" justify="flex-end">
            <Button variant="filled">Save profile</Button>
          </Group>
        </SectionCard>
        <SectionCard icon="folder" section="runs" title="Collapsible card" description="A chevron folds the body." collapsible actions={<Tag tone="info">3 running</Tag>}>
          <Stack gap="md">
            <p className="sp-sub">The body of the card. A field error stays under its field; a form error is this card's Alert.</p>
            <FormError title="Form error on its own">Used when there is no card around it.</FormError>
          </Stack>
        </SectionCard>
      </div>
    </div>
  );
}
